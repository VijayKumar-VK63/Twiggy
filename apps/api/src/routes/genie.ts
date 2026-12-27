import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply } from "fastify";
import { authenticate } from "../auth.js";
import { CITY_CENTRES, type City } from "../cities.js";
import { listCartLines, toCartResponse } from "../cart.js";
import {
  appendConversationMessage,
  conversationHistory,
  getConversation,
} from "../conversations.js";
import {
  GENIE_CHAT_PATH,
  GENIE_CHAT_STREAM_PATH,
  GENIE_CONTEXT_PATH,
  GENIE_PATH,
} from "../contract.js";
import {
  greetingFor,
  MEAL_LABELS,
  mealPeriodFor,
} from "../genie/context.js";
import type { Db } from "../db.js";
import {
  GENIE_TIMEOUT_REPLY,
  runTurn,
  type GenieHistoryMessage,
  type GenieLlmCallable,
  type GeniePreferences,
  type GenieToolTrace,
} from "../genie/agent.js";
import { listRecentOrders } from "../orderHistory.js";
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
  conversationId?: string;
  history?: Array<{ role: string; content: string }>;
};

const genieChatSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["message"],
    properties: {
      message: { type: "string", minLength: 1, maxLength: 2000 },
        conversationId: { type: "string", minLength: 1, maxLength: 64 },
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
  deterministicFallback?: boolean;
};

const GENIE_CHAT_BODY_LIMIT_BYTES = 64 * 1024;

function parseAllergens(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((value): value is string => typeof value === "string");
    }
  } catch {
    return [];
  }
  return [];
}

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

function writeSse(stream: PassThrough, event: Record<string, unknown>): void {
  if (stream.destroyed || stream.writableEnded) {
    return;
  }
  stream.write(`data: ${JSON.stringify(event)}\n\n`);
}

function splitReplyChunks(reply: string): string[] {
  const chunks: string[] = [];
  const limit = 140;
  let start = 0;
  while (start < reply.length) {
    let end = Math.min(start + limit, reply.length);
    if (end < reply.length) {
      const boundary = reply.lastIndexOf(" ", end);
      if (boundary > start) {
        end = boundary + 1;
      }
    }
    chunks.push(reply.slice(start, end));
    start = end;
  }
  return chunks.length > 0 ? chunks : [""];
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
  app.get("/app", async (_request, reply) =>
    reply.code(302).header("Location", "/app/discover").send(),
  );
  app.get("/app/*", async (_request, reply) =>
    sendGenieFile(reply, "index.html", "text/html; charset=utf-8"),
  );
  for (const path of ["/login", "/signup", "/guest", "/about"]) {
    app.get(path, async (_request, reply) =>
      sendGenieFile(reply, "index.html", "text/html; charset=utf-8"),
    );
  }

  for (const streamMode of [false, true] as const) {
    const chatPath = streamMode ? GENIE_CHAT_STREAM_PATH : GENIE_CHAT_PATH;
    app.post(
      chatPath,
      {
        schema: genieChatSchema,
        attachValidation: true,
        bodyLimit: GENIE_CHAT_BODY_LIMIT_BYTES,
      },
      async (request, reply) => {
      const authorization = request.headers.authorization;
      const user = authenticate(db, authorization);
      if (!user || !authorization) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const turnStartedAt = clock().getTime();
      const config = readGenieConfig(options.env);
      if (!config) {
        if (request.validationError) {
          return reply
            .code(400)
            .send({ error: formatValidationError(request.validationError) });
        }
        if (!request.validationError) {
          const body = request.body as GenieChatBody;
          if (body.conversationId && typeof body.message === "string") {
            const conversation = getConversation(db, user.id, body.conversationId);
            if (!conversation) {
              return reply.code(404).send({ error: "conversation not found" });
            }
            appendConversationMessage(
              db,
              user.id,
              body.conversationId,
              "user",
              body.message,
              {},
              clock(),
            );
            appendConversationMessage(
              db,
              user.id,
              body.conversationId,
              "assistant",
              "Genie is temporarily unavailable because no language model is configured. Your message is saved; please try again later.",
              { error: true, reason: "provider_unconfigured" },
              clock(),
            );
          }
        }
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
          fallback?: boolean;
        } = {},
      ) => {
        const usedFallback = details.fallback === true;
        app.log.info(
          {
            event: "genie_turn",
            userId: user.id,
            outcome,
            rounds: details.rounds ?? 0,
            tools: details.tools ?? [],
            provider: usedFallback ? "deterministic" : activeProvider,
            model: usedFallback ? "rules-v1" : activeModel,
            ...(usedFallback ? { fallback: true } : {}),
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
      const conversation = body.conversationId
        ? getConversation(db, user.id, body.conversationId)
        : null;
      if (body.conversationId && !conversation) {
        return reply.code(404).send({ error: "conversation not found" });
      }
      const historySource = body.conversationId
        ? conversationHistory(db, user.id, body.conversationId)
        : body.history ?? [];
      const history: GenieHistoryMessage[] = historySource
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

      if (body.conversationId) {
        try {
          appendConversationMessage(
            db,
            user.id,
            body.conversationId,
            "user",
            body.message,
            {},
            clock(),
          );
        } catch (error) {
          releaseTurn();
          throw error;
        }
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

      const executeTurn = async (
        onTool?: (trace: GenieToolTrace) => void,
      ): Promise<{
        reply: string;
        toolCalls: GenieToolTrace[];
        fallback?: boolean;
      }> => {
        try {
          const currentPreferences: GeniePreferences = {
            city: user.city,
            diet: user.diet as
              | "veg"
              | "jain"
              | "eggetarian"
              | "nonveg",
            allergens: parseAllergens(user.allergens),
            budget: user.budget,
          };
          const recentOrders = listRecentOrders(db, user.id);
          const result = await runTurn({
            app,
            token: authorization,
            userId: user.id,
            history,
            message: body.message,
            llm,
            clock,
            deterministicFallback:
              options.deterministicFallback ?? config.provider === "ollama",
            preferences: currentPreferences,
            recentOrders,
            onPreferences: (updates) => {
              const updated: GeniePreferences = {
                city: updates.city ?? currentPreferences.city,
                diet: updates.diet ?? currentPreferences.diet,
                allergens: updates.allergens ?? currentPreferences.allergens,
                budget: updates.budget ?? currentPreferences.budget,
              };
              const centre = CITY_CENTRES[updated.city as City];
              db.prepare(
                `UPDATE users
                 SET city = ?, diet = ?, allergens = ?, budget = ?,
                     lat = ?, lng = ?
                 WHERE id = ?`,
              ).run(
                updated.city,
                updated.diet,
                JSON.stringify(updated.allergens),
                updated.budget,
                centre?.lat ?? user.lat,
                centre?.lng ?? user.lng,
                user.id,
              );
              return updated;
            },
            ...(onTool ? { onTool } : {}),
          });
          const cart = toCartResponse(listCartLines(db, user.id));
          const historyAmounts = recentOrders.flatMap((order) => [
            order.total,
            ...order.items.flatMap((item) => [item.price, item.lineTotal]),
          ]);
          const catalogNames = (
            db
              .prepare("SELECT name FROM restaurants UNION SELECT name FROM dishes")
              .all() as Array<{ name: string }>
          ).map((row) => row.name);
          const reply = checkReply(
            result.reply,
            cart,
            user.budget,
            (details, message) => app.log.warn(details, message),
            historyAmounts,
            result.fallback ? undefined : result.grounding,
            catalogNames,
          );
          if (body.conversationId) {
            appendConversationMessage(
              db,
              user.id,
              body.conversationId,
              "assistant",
              reply,
              {
                toolCalls: result.toolCalls.map((trace) => ({
                  name: trace.name,
                  status: trace.status,
                })),
                ...(result.fallback ? { fallback: true } : {}),
              },
              clock(),
            );
          }
          logTurn(result.reply === GENIE_TIMEOUT_REPLY ? "timeout" : "ok", {
            rounds: llmRounds,
            tools: result.toolCalls.map((trace) => ({
              name: trace.name,
              status: trace.status,
            })),
            ...(result.fallback ? { fallback: true } : {}),
          });
          return {
            reply,
            toolCalls: result.toolCalls,
            ...(result.fallback ? { fallback: true } : {}),
          };
        } catch (error) {
          logTurn("model_error", { rounds: llmRounds });
          app.log.warn(
            {
              reason:
                error instanceof Error ? error.message : "unknown genie error",
            },
            "Genie model request failed",
          );
          throw error;
        } finally {
          releaseTurn();
        }
      };

      if (!streamMode) {
        try {
          return await executeTurn();
        } catch {
          if (body.conversationId) {
            appendConversationMessage(
              db,
              user.id,
              body.conversationId,
              "assistant",
              "I couldn't complete that request. Your cart has not been confirmed; please try again.",
              { error: true },
              clock(),
            );
          }
          return reply.code(502).send({ error: "genie model unavailable" });
        }
      }

      const stream = new PassThrough();
      writeSse(stream, { type: "start" });
      void (async () => {
        try {
          const payload = await executeTurn((trace) =>
            writeSse(stream, { type: "tool", tool: trace }),
          );
          for (const chunk of splitReplyChunks(payload.reply)) {
            writeSse(stream, { type: "delta", text: chunk });
          }
          writeSse(stream, { type: "done", ...payload });
          if (!stream.destroyed && !stream.writableEnded) {
            stream.write("data: [DONE]\n\n");
            stream.end();
          }
        } catch {
          if (body.conversationId) {
            appendConversationMessage(
              db,
              user.id,
              body.conversationId,
              "assistant",
              "I couldn't complete that request. Your cart has not been confirmed; please try again.",
              { error: true },
              clock(),
            );
          }
          writeSse(stream, {
            type: "error",
            error: "genie model unavailable",
          });
          if (!stream.destroyed && !stream.writableEnded) {
            stream.end();
          }
        }
      })();
      return reply
        .code(200)
        .header("Content-Type", "text/event-stream; charset=utf-8")
        .header("Cache-Control", "no-cache, no-transform")
        .header("Connection", "keep-alive")
        .header("X-Accel-Buffering", "no")
        .send(stream);
      },
    );
  }

  app.get(GENIE_CONTEXT_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const now = clock();
    const mealPeriod = mealPeriodFor(now);
    const mealLabel = MEAL_LABELS[mealPeriod];
    const greeting = greetingFor(now);
    const dietLabel = user.diet === "nonveg" ? "non-veg" : user.diet;
    return reply.header("Cache-Control", "no-store").send({
      city: user.city,
      diet: user.diet,
      budget: user.budget,
      mealPeriod,
      mealLabel,
      greeting,
      prompt: `Find a ${dietLabel} ${mealLabel} under ₹${user.budget} in ${user.city}.`,
      generatedAt: now.toISOString(),
    });
  });
}
