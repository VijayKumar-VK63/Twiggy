import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../../../apps/api/src/app.js";
import {
  EVAL_TOKEN_PATH,
  GENIE_CHAT_PATH,
} from "../../../apps/api/src/contract.js";
import { openDb, type Db } from "../../../apps/api/src/db.js";
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GENIE_MODEL,
  readGenieConfig,
} from "../../../apps/api/src/genie/config.js";
import {
  GEMINI_CHAT_COMPLETIONS_URL,
  GROQ_CHAT_COMPLETIONS_URL,
  createGroqLlm,
  type LlmMessage,
} from "../../../apps/api/src/genie/llm.js";
import { resetPreviewMemory } from "../../../apps/api/src/genie/previewMemory.js";

const PROVIDER_ENV = {
  LLM_PROVIDERS: "groq,gemini",
  GROQ_API_KEY: "groq-secret-key",
  GEMINI_API_KEY: "gemini-secret-key",
  GROQ_MODEL: "groq-test-model",
  GEMINI_MODEL: "gemini-test-model",
};

const SECRETS = [
  PROVIDER_ENV.GROQ_API_KEY,
  PROVIDER_ENV.GEMINI_API_KEY,
];

let app: FastifyInstance | null = null;
let db: Db | null = null;

afterEach(async () => {
  if (app) {
    await app.close();
    app = null;
  }
  if (db) {
    db.close();
    db = null;
  }
  resetPreviewMemory();
});

function jsonResponse(status: number, payload: unknown) {
  return {
    status,
    json: async () => payload,
  };
}

function textPayload(content: string) {
  return {
    choices: [{ message: { role: "assistant", content } }],
  };
}

function toolCallPayload(name: string) {
  return {
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call-1",
              type: "function",
              function: { name, arguments: "{}" },
            },
          ],
        },
      },
    ],
  };
}

type CapturedRequest = {
  url: string;
  authorization: string | undefined;
  body: {
    model: string;
    messages: LlmMessage[];
  };
};

function fakeFetch(
  handler: (
    request: CapturedRequest,
    index: number,
  ) => ReturnType<typeof jsonResponse>,
) {
  const calls: CapturedRequest[] = [];
  const fetchImpl = (async (url: string, init: { headers?: Record<string, string>; body?: string }) => {
    const request: CapturedRequest = {
      url,
      authorization: init.headers?.authorization,
      body: JSON.parse(init.body ?? "{}") as CapturedRequest["body"],
    };
    calls.push(request);
    return handler(request, calls.length - 1);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

async function makeApp(fetchImpl: typeof fetch): Promise<string> {
  db = openDb(":memory:");
  const now = new Date("2026-12-25T07:27:00.000Z");
  app = buildApp(db, {
    clock: () => now,
    genie: { env: PROVIDER_ENV, fetchImpl },
  });
  const tokenResponse = await app.inject({
    method: "POST",
    url: EVAL_TOKEN_PATH,
    payload: {
      diet: "veg",
      allergens: [],
      city: "Pune",
      budget: 600,
    },
  });
  expect(tokenResponse.statusCode).toBe(200);
  return (tokenResponse.json() as { token: string }).token;
}

describe("provider configuration", () => {
  it("respects provider order and skips providers with no key", () => {
    const config = readGenieConfig({
      LLM_PROVIDERS: " gemini , groq ",
      GEMINI_API_KEY: "gemini-secret",
      GROQ_API_KEY: "groq-secret",
    });
    expect(config?.providers?.map((provider) => provider.provider)).toEqual([
      "gemini",
      "groq",
    ]);
    expect(config?.provider).toBe("gemini");
    expect(config?.providers?.[0]?.model).toBe(DEFAULT_GEMINI_MODEL);

    const skipped = readGenieConfig({
      LLM_PROVIDERS: "gemini,groq",
      GROQ_API_KEY: "groq-secret",
    });
    expect(skipped?.providers?.map((provider) => provider.provider)).toEqual([
      "groq",
    ]);
    expect(skipped?.provider).toBe("groq");
    expect(skipped?.model).toBe(DEFAULT_GENIE_MODEL);
  });

  it("defaults to Groq and supports the legacy LLM_API_KEY path", () => {
    const legacy = readGenieConfig({
      LLM_PROVIDER: "groq",
      LLM_API_KEY: "legacy-secret",
      LLM_MODEL: "legacy-model",
    });
    expect(legacy).toEqual({
      provider: "groq",
      apiKey: "legacy-secret",
      model: "legacy-model",
    });

    expect(readGenieConfig({ GEMINI_API_KEY: "gemini-secret" })).toBeNull();
    expect(
      readGenieConfig({ LLM_PROVIDERS: "gemini", GEMINI_API_KEY: "  " }),
    ).toBeNull();
  });

  it("does not place key values in provider or model fields", () => {
    const config = readGenieConfig(PROVIDER_ENV);
    expect(config).not.toBeNull();
    const visible = JSON.stringify({
      provider: config?.provider,
      model: config?.model,
      providers: config?.providers?.map((provider) => ({
        provider: provider.provider,
        model: provider.model,
      })),
    });
    for (const secret of SECRETS) {
      expect(visible).not.toContain(secret);
    }
  });
});

describe("provider failover", () => {
  it("fails over on 429 and reports the second provider and model", async () => {
    const fake = fakeFetch((request) =>
      request.url === GROQ_CHAT_COMPLETIONS_URL
        ? jsonResponse(429, {})
        : jsonResponse(200, textPayload("from gemini")),
    );
    const config = readGenieConfig(PROVIDER_ENV);
    if (!config) throw new Error("expected provider config");
    const llm = createGroqLlm(config, { fetchImpl: fake.fetchImpl });

    const round = await llm.completeRound?.([], []);
    expect(round?.message.content).toBe("from gemini");
    expect(round?.provider).toBe("gemini");
    expect(round?.model).toBe("gemini-test-model");
    expect(fake.calls.map((call) => call.url)).toEqual([
      GROQ_CHAT_COMPLETIONS_URL,
      GEMINI_CHAT_COMPLETIONS_URL,
    ]);
  });

  it("preserves provider tool-call metadata for later rounds", async () => {
    const extraContent = { google: { thought_signature: "signature-value" } };
    const fake = fakeFetch((request) => {
      if (request.body.messages.some((message) => message.role === "tool")) {
        return jsonResponse(200, textPayload("done"));
      }
      return jsonResponse(200, {
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call-1",
                  type: "function",
                  function: { name: "get_time", arguments: "{}" },
                  extra_content: extraContent,
                },
              ],
            },
          },
        ],
      });
    });
    const llm = createGroqLlm(
      { apiKey: "key", model: "model" },
      { fetchImpl: fake.fetchImpl },
    );

    const first = await llm.completeRound?.(
      [{ role: "user", content: "time?" }],
      [],
    );
    expect(first?.message.tool_calls?.[0]?.extra_content).toEqual(extraContent);

    const second = await llm.completeRound?.(
      [
        { role: "user", content: "time?" },
        {
          role: "assistant",
          content: first?.message.content ?? null,
          ...(first?.message.tool_calls
            ? { tool_calls: first.message.tool_calls }
            : {}),
        },
        { role: "tool", tool_call_id: "call-1", content: "{}" },
      ],
      [],
    );
    expect(second?.message.content).toBe("done");
    const sentAssistant = fake.calls[1]?.body.messages.find(
      (message) => message.role === "assistant",
    );
    expect(sentAssistant?.role).toBe("assistant");
    if (sentAssistant?.role === "assistant") {
      expect(sentAssistant.tool_calls?.[0]?.extra_content).toEqual(extraContent);
    }
  });

  it("does not fail over on a 400 response", async () => {
    const fake = fakeFetch(() => jsonResponse(400, {}));
    const config = readGenieConfig(PROVIDER_ENV);
    if (!config) throw new Error("expected provider config");
    const llm = createGroqLlm(config, { fetchImpl: fake.fetchImpl });

    let message = "";
    try {
      await llm.complete([], []);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toBe("LLM request failed with status 400");
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]?.url).toBe(GROQ_CHAT_COMPLETIONS_URL);
  });

  it("returns the last error without leaking keys when all providers fail", async () => {
    const fake = fakeFetch(() => jsonResponse(429, {}));
    const config = readGenieConfig(PROVIDER_ENV);
    if (!config) throw new Error("expected provider config");
    const llm = createGroqLlm(config, { fetchImpl: fake.fetchImpl });

    let message = "";
    try {
      await llm.complete([], []);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toBe("LLM request failed with status 429");
    expect(fake.calls).toHaveLength(2);
    for (const secret of SECRETS) {
      expect(message).not.toContain(secret);
    }
  });

  it("does not run a tool again when a later provider round fails over", async () => {
    let groqCalls = 0;
    const fake = fakeFetch((request) => {
      if (request.url === GEMINI_CHAT_COMPLETIONS_URL) {
        return jsonResponse(200, textPayload("Your cart is empty."));
      }
      groqCalls += 1;
      return groqCalls === 1
        ? jsonResponse(200, toolCallPayload("view_cart"))
        : jsonResponse(429, {});
    });
    const token = await makeApp(fake.fetchImpl);
    const response = await app!.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: { authorization: `Bearer ${token}` },
      payload: { message: "What is in my cart?" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      reply: string;
      toolCalls: Array<{
        name: string;
        provider?: string;
        model?: string;
        round?: number;
        summary: string;
      }>;
    };
    expect(body.reply).toBe("Your cart is empty.");
    expect(body.toolCalls).toHaveLength(1);
    expect(body.toolCalls[0]).toEqual(
      expect.objectContaining({
        name: "view_cart",
        provider: "groq",
        model: "groq-test-model",
        round: 0,
      }),
    );
    expect(body.toolCalls[0]?.summary).toContain("[groq/groq-test-model]");
    expect(fake.calls.map((call) => call.url)).toEqual([
      GROQ_CHAT_COMPLETIONS_URL,
      GROQ_CHAT_COMPLETIONS_URL,
      GEMINI_CHAT_COMPLETIONS_URL,
    ]);
  });

  it("returns route 502 without key material when every provider fails", async () => {
    const fake = fakeFetch(() => jsonResponse(429, {}));
    const token = await makeApp(fake.fetchImpl);
    const response = await app!.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: { authorization: `Bearer ${token}` },
      payload: { message: "hello" },
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ error: "genie model unavailable" });
    for (const secret of SECRETS) {
      expect(response.body).not.toContain(secret);
    }
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls.every((call) => call.url === GROQ_CHAT_COMPLETIONS_URL || call.url === GEMINI_CHAT_COMPLETIONS_URL)).toBe(true);
  });
});
