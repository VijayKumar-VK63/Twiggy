import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply } from "fastify";
import { authenticate } from "../auth.js";
import { listCartLines, toCartResponse } from "../cart.js";
import { GENIE_CHAT_PATH, GENIE_PATH } from "../contract.js";
import type { Db } from "../db.js";
import {
  GENIE_TIMEOUT_REPLY,
  runTurn,
  type GenieHistoryMessage,
  type GenieLlmCallable,
} from "../genie/agent.js";
import { readGenieConfig } from "../genie/config.js";
import {
  createGroqLlm,
  type LlmAssistantMessage,
  type LlmMessage,
  type LlmToolChoice,
} from "../genie/llm.js";
import { checkReply } from "../genie/replyGuard.js";
import type { GenieToolDefinition } from "../genie/toolSchemas.js";
import { tryAcquireTurn } from "../genie/turnLock.js";
import { createRateLimiter, type RateLimiter } from "../rateLimit.js";
import { formatValidationError } from "../validation.js";

type GenieChatBody = {
  message: string;
  history?: Array<{ role: string; content: string }>;
};

const genieChatSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["message"],
    properties: {
      message: { type: "string", minLength: 1, maxLength: 2000 },
      history: {
        type: "array",
        maxItems: 20,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["role", "content"],
          properties: {
            role: { type: "string" },
            content: { type: "string", maxLength: 2000 },
          },
        },
      },
    },
  },
};

export type GenieRouteOptions = {
  env?: Record<string, string | undefined>;
  llm?: GenieLlmCallable;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  clock?: () => Date;
  rateLimiter?: RateLimiter;
};

const publicDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../public/genie",
);

function sendGenieFile(
  reply: FastifyReply,
  fileName: string,
  contentType: string,
): unknown {
  const content = readFileSync(resolve(publicDir, fileName), "utf8");
  return reply.type(contentType).send(content);
}

export function registerGenieRoutes(
  app: FastifyInstance,
  db: Db,
  options: GenieRouteOptions = {},
): void {
  const clock = options.clock ?? (() => new Date());
  const rateLimiter =
    options.rateLimiter ?? createRateLimiter({ clock });

  app.get(GENIE_PATH, async (_request, reply) =>
    sendGenieFile(reply, "index.html", "text/html; charset=utf-8"),
  );
  app.get(`${GENIE_PATH}/`, async (_request, reply) =>
    sendGenieFile(reply, "index.html", "text/html; charset=utf-8"),
  );
  app.get(`${GENIE_PATH}/app.js`, async (_request, reply) =>
    sendGenieFile(reply, "app.js", "text/javascript; charset=utf-8"),
  );
  app.get(`${GENIE_PATH}/style.css`, async (_request, reply) =>
    sendGenieFile(reply, "style.css", "text/css; charset=utf-8"),
  );

  app.post(
    GENIE_CHAT_PATH,
    { schema: genieChatSchema, attachValidation: true },
    async (request, reply) => {
      const authorization = request.headers.authorization;
      const user = authenticate(db, authorization);
      if (!user || !authorization) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const turnStartedAt = clock().getTime();
      const config = readGenieConfig(options.env);
      if (!config) {
        return reply
          .code(503)
          .send({ error: "genie unavailable: LLM_API_KEY is not set" });
      }

      let llmRounds = 0;
      let activeProvider: string = config.provider;
      let activeModel: string = config.model;
      const logTurn = (
        outcome:
          | "ok"
          | "timeout"
          | "rate_limited"
          | "model_error"
          | "turn_busy"
          | "invalid",
        details: {
          rounds?: number;
          tools?: Array<{ name: string; status: number }>;
        } = {},
      ) => {
        app.log.info(
          {
            event: "genie_turn",
            userId: user.id,
            outcome,
            rounds: details.rounds ?? 0,
            tools: details.tools ?? [],
            provider: activeProvider,
            model: activeModel,
            elapsedMs: Math.max(0, clock().getTime() - turnStartedAt),
          },
          "genie turn completed",
        );
      };

      if (request.validationError) {
        logTurn("invalid");
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }

      const rateLimit = rateLimiter.check(GENIE_CHAT_PATH, request.ip);
      if (!rateLimit.allowed) {
        logTurn("rate_limited");
        return reply
          .code(429)
          .header("Retry-After", String(rateLimit.retryAfterSeconds))
          .send({ error: "rate limited" });
      }

      const body = request.body as GenieChatBody;
      const history: GenieHistoryMessage[] = (body.history ?? [])
        .filter(
          (entry): entry is GenieHistoryMessage =>
            entry.role === "user" || entry.role === "assistant",
        )
        .map((entry) => ({ role: entry.role, content: entry.content }));

      const releaseTurn = tryAcquireTurn(user.id);
      if (!releaseTurn) {
        logTurn("turn_busy");
        return reply
          .code(409)
          .send({ error: "a turn is already running; wait for the reply" });
      }

      const baseLlm =
        options.llm ??
        createGroqLlm(config, {
          ...(options.fetchImpl === undefined
            ? {}
            : { fetchImpl: options.fetchImpl }),
          ...(options.timeoutMs === undefined
            ? {}
            : { timeoutMs: options.timeoutMs }),
        });
      let llm: GenieLlmCallable;
      if (typeof baseLlm === "function") {
        llm = async (
          messages: LlmMessage[],
          tools: GenieToolDefinition[],
          toolChoice?: LlmToolChoice,
          timeoutMs?: number,
        ): Promise<LlmAssistantMessage> => {
          llmRounds += 1;
          return baseLlm(messages, tools, toolChoice, timeoutMs);
        };
      } else {
        const complete = baseLlm.complete.bind(baseLlm);
        const completeRound = baseLlm.completeRound?.bind(baseLlm);
        llm = {
          async complete(
            messages: LlmMessage[],
            tools: GenieToolDefinition[],
            toolChoice?: LlmToolChoice,
            timeoutMs?: number,
          ): Promise<LlmAssistantMessage> {
            llmRounds += 1;
            return complete(messages, tools, toolChoice, timeoutMs);
          },
          ...(completeRound
            ? {
                async completeRound(
                  messages: LlmMessage[],
                  tools: GenieToolDefinition[],
                  toolChoice?: LlmToolChoice,
                  timeoutMs?: number,
                ) {
                  llmRounds += 1;
                  const round = await completeRound(
                    messages,
                    tools,
                    toolChoice,
                    timeoutMs,
                  );
                  activeProvider = round.provider;
                  activeModel = round.model;
                  return round;
                },
              }
            : {}),
        };
      }

      try {
        const result = await runTurn({
          app,
          token: authorization,
          userId: user.id,
          history,
          message: body.message,
          llm,
          clock,
        });
        const cart = toCartResponse(listCartLines(db, user.id));
        const reply = checkReply(
          result.reply,
          cart,
          user.budget,
          (details, message) => app.log.warn(details, message),
        );
        logTurn(result.reply === GENIE_TIMEOUT_REPLY ? "timeout" : "ok", {
          rounds: llmRounds,
          tools: result.toolCalls.map((trace) => ({
            name: trace.name,
            status: trace.status,
          })),
        });
        return { reply, toolCalls: result.toolCalls };
      } catch (error) {
        logTurn("model_error", { rounds: llmRounds });
        app.log.warn(
          {
            reason:
              error instanceof Error ? error.message : "unknown genie error",
          },
          "Genie model request failed",
        );
        return reply.code(502).send({ error: "genie model unavailable" });
      } finally {
        releaseTurn();
      }
    },
  );
}
