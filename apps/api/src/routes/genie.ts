import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply } from "fastify";
import { authenticate } from "../auth.js";
import { GENIE_CHAT_PATH, GENIE_PATH } from "../contract.js";
import type { Db } from "../db.js";
import {
  runTurn,
  type GenieHistoryMessage,
  type GenieLlmCallable,
} from "../genie/agent.js";
import { readGenieConfig } from "../genie/config.js";
import { createGroqLlm } from "../genie/llm.js";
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

      const config = readGenieConfig(options.env);
      if (!config) {
        return reply
          .code(503)
          .send({ error: "genie unavailable: LLM_API_KEY is not set" });
      }

      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }

      const body = request.body as GenieChatBody;
      const history: GenieHistoryMessage[] = (body.history ?? [])
        .filter(
          (entry): entry is GenieHistoryMessage =>
            entry.role === "user" || entry.role === "assistant",
        )
        .map((entry) => ({ role: entry.role, content: entry.content }));

      const llm =
        options.llm ??
        createGroqLlm(config, {
          ...(options.fetchImpl === undefined
            ? {}
            : { fetchImpl: options.fetchImpl }),
          ...(options.timeoutMs === undefined
            ? {}
            : { timeoutMs: options.timeoutMs }),
        });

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
        return { reply: result.reply, toolCalls: result.toolCalls };
      } catch (error) {
        app.log.warn(
          {
            reason:
              error instanceof Error ? error.message : "unknown genie error",
          },
          "Genie model request failed",
        );
        return reply.code(502).send({ error: "genie model unavailable" });
      }
    },
  );
}
