import {
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_OLLAMA_MAX_RETRIES,
  DEFAULT_OLLAMA_TIMEOUT_MS,
} from "./config.js";
import { requestOllamaChat } from "./ollama.js";
import type { GenieToolDefinition } from "./toolSchemas.js";

export const GROQ_CHAT_COMPLETIONS_URL =
  "https://api.groq.com/openai/v1/chat/completions";
export const GEMINI_CHAT_COMPLETIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

export type LlmProviderName = "groq" | "gemini" | "ollama";

export type LlmProviderConfig = {
  provider: LlmProviderName;
  apiKey: string;
  model: string;
  baseUrl?: string;
};

export type GenieLlmRound = {
  message: LlmAssistantMessage;
  provider: LlmProviderName;
  model: string;
};

export type LlmToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
  extra_content?: unknown;
};

export type LlmMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: LlmToolCall[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

export type LlmAssistantMessage = Extract<LlmMessage, { role: "assistant" }>;

export type LlmToolChoice =
  | "auto"
  | { type: "function"; function: { name: string } };

export type GenieLlm = {
  complete(
    messages: LlmMessage[],
    tools: GenieToolDefinition[],
    toolChoice?: LlmToolChoice,
    timeoutMs?: number,
  ): Promise<LlmAssistantMessage>;
  completeRound?(
    messages: LlmMessage[],
    tools: GenieToolDefinition[],
    toolChoice?: LlmToolChoice,
    timeoutMs?: number,
  ): Promise<GenieLlmRound>;
};

export type GroqLlmConfig = {
  apiKey?: string;
  model: string;
  provider?: LlmProviderName;
  baseUrl?: string;
  providers?: LlmProviderConfig[];
  timeoutMs?: number;
  maxRetries?: number;
};

export type GroqLlmOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
};

const DEFAULT_RETRY_DELAY_MS = 100;
const MAX_RETRY_DELAY_MS = 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseToolCall(value: unknown): LlmToolCall {
  if (!isRecord(value) || !isRecord(value.function)) {
    throw new Error("LLM response was invalid");
  }
  if (value.type !== undefined && value.type !== "function") {
    throw new Error("LLM response was invalid");
  }
  const { id, function: fn } = value;
  if (
    typeof id !== "string" ||
    typeof fn.name !== "string" ||
    typeof fn.arguments !== "string"
  ) {
    throw new Error("LLM response was invalid");
  }
  return {
    id,
    type: "function",
    function: { name: fn.name, arguments: fn.arguments },
    ...(value.extra_content !== undefined
      ? { extra_content: value.extra_content }
      : {}),
  };
}

function parseAssistantMessage(payload: unknown): LlmAssistantMessage {
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.choices) ||
    payload.choices.length === 0 ||
    !isRecord(payload.choices[0]) ||
    !isRecord(payload.choices[0].message)
  ) {
    throw new Error("LLM response was invalid");
  }

  const message = payload.choices[0].message;
  let content: string | null;
  if (typeof message.content === "string") {
    content = message.content;
  } else if (message.content === null || message.content === undefined) {
    content = null;
  } else {
    throw new Error("LLM response was invalid");
  }

  let toolCalls: LlmToolCall[] | undefined;
  if (message.tool_calls !== undefined) {
    if (!Array.isArray(message.tool_calls)) {
      throw new Error("LLM response was invalid");
    }
    if (message.tool_calls.length > 0) {
      toolCalls = message.tool_calls.map(parseToolCall);
    }
  }

  if (toolCalls === undefined && (content === null || content.trim().length === 0)) {
    throw new Error("LLM response was invalid");
  }

  return {
    role: "assistant",
    content,
    ...(toolCalls === undefined ? {} : { tool_calls: toolCalls }),
  };
}

class LlmRequestError extends Error {
  readonly status?: number;
  readonly timedOut: boolean;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    options: {
      status?: number;
      timedOut?: boolean;
      retryable?: boolean;
      retryAfterMs?: number;
    } = {},
  ) {
    super(message);
    this.name = "LlmRequestError";
    this.status = options.status;
    this.timedOut = options.timedOut ?? false;
    this.retryable = options.retryable ?? false;
    this.retryAfterMs = options.retryAfterMs;
  }
}

function parseRetryAfter(response: Response): number | undefined {
  let raw: string | null | undefined;
  try {
    raw = response.headers?.get?.("retry-after");
  } catch {
    return undefined;
  }
  if (!raw?.trim()) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const timestamp = Date.parse(raw);
  if (Number.isFinite(timestamp)) {
    return Math.max(0, timestamp - Date.now());
  }
  return undefined;
}

function normalizedProviders(config: GroqLlmConfig): LlmProviderConfig[] {
  if (config.providers && config.providers.length > 0) {
    return config.providers;
  }
  return [
    {
      provider: config.provider ?? "groq",
      apiKey: config.apiKey ?? "",
      model: config.model,
      ...(config.baseUrl === undefined ? {} : { baseUrl: config.baseUrl }),
    },
  ];
}

function providerUrl(provider: LlmProviderName): string {
  return provider === "gemini"
    ? GEMINI_CHAT_COMPLETIONS_URL
    : GROQ_CHAT_COMPLETIONS_URL;
}

function shouldFailOver(error: unknown): boolean {
  if (error instanceof LlmRequestError) {
    return (
      error.timedOut ||
      error.status === 429 ||
      (error.status !== undefined && error.status >= 500)
    );
  }
  if (error instanceof Error) {
    if (error.message === "LLM request timed out") {
      return true;
    }
    const match = /^LLM request failed with status (\d+)$/.exec(
      error.message,
    );
    if (match) {
      const status = Number(match[1]);
      return status === 429 || status >= 500;
    }
  }
  return false;
}

async function requestHostedOnce(
  provider: LlmProviderConfig,
  messages: LlmMessage[],
  tools: GenieToolDefinition[],
  toolChoice: LlmToolChoice | undefined,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<LlmAssistantMessage> {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutError = new Error("LLM request timed out");
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(timeoutError);
    }, timeoutMs);
  });

  try {
    let response: Response;
    try {
      const requestBody: Record<string, unknown> = {
        model: provider.model,
        messages,
      };
      if (tools.length > 0) {
        requestBody.tools = tools.map((tool) => ({
          type: "function",
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          },
        }));
        requestBody.tool_choice = toolChoice ?? "auto";
      }
      response = await Promise.race([
        fetchImpl(providerUrl(provider.provider), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${provider.apiKey ?? ""}`,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        }),
        timeout,
      ]);
    } catch (error) {
      if (
        timedOut ||
        (error instanceof Error && error.message === timeoutError.message)
      ) {
        throw new LlmRequestError("LLM request timed out", {
          timedOut: true,
          retryable: true,
        });
      }
      throw new LlmRequestError("LLM request failed", { retryable: true });
    }

    if (response.status !== 200) {
      const retryAfterMs = parseRetryAfter(response);
      throw new LlmRequestError(
        `LLM request failed with status ${response.status}`,
        {
          status: response.status,
          retryable: response.status === 429 || response.status >= 500,
          ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
        },
      );
    }

    let payload: unknown;
    try {
      payload = await Promise.race([response.json(), timeout]);
    } catch (error) {
      if (
        timedOut ||
        (error instanceof Error && error.message === timeoutError.message)
      ) {
        throw new LlmRequestError("LLM request timed out", {
          timedOut: true,
          retryable: true,
        });
      }
      throw new LlmRequestError("LLM response was invalid");
    }

    try {
      return parseAssistantMessage(payload);
    } catch {
      throw new LlmRequestError("LLM response was invalid");
    }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function requestProvider(
  provider: LlmProviderConfig,
  messages: LlmMessage[],
  tools: GenieToolDefinition[],
  toolChoice: LlmToolChoice | undefined,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  maxRetries = 0,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
): Promise<LlmAssistantMessage> {
  if (provider.provider === "ollama") {
    return requestOllamaChat(
      {
        baseUrl: provider.baseUrl ?? DEFAULT_OLLAMA_BASE_URL,
        model: provider.model,
      },
      messages,
      tools,
      toolChoice,
      { fetchImpl, timeoutMs, maxRetries },
    );
  }

  const attempts = 1 + Math.max(0, Math.floor(maxRetries));
  const deadline = Date.now() + Math.max(1, timeoutMs);
  let lastError: LlmRequestError = new LlmRequestError("LLM request failed");
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new LlmRequestError("LLM request timed out", {
        timedOut: true,
      });
    }
    try {
      return await requestHostedOnce(
        provider,
        messages,
        tools,
        toolChoice,
        fetchImpl,
        Math.max(1, Math.min(timeoutMs, remainingMs)),
      );
    } catch (error) {
      lastError =
        error instanceof LlmRequestError
          ? error
          : new LlmRequestError("LLM request failed", { retryable: true });
      if (!lastError.retryable || attempt >= attempts - 1) {
        throw lastError;
      }
      const delayMs = Math.min(
        Math.max(0, lastError.retryAfterMs ?? retryDelayMs),
        MAX_RETRY_DELAY_MS,
      );
      if (delayMs >= deadline - Date.now()) {
        throw lastError;
      }
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }
  throw lastError;
}

export function createGroqLlm(
  config: GroqLlmConfig,
  options: GroqLlmOptions = {},
): GenieLlm {
  const fetchImpl = options.fetchImpl ?? fetch;
  const providers = normalizedProviders(config);

  async function completeRound(
    messages: LlmMessage[],
    tools: GenieToolDefinition[],
    toolChoice?: LlmToolChoice,
    timeoutLimitMs?: number,
  ): Promise<GenieLlmRound> {
    let lastError: unknown = new LlmRequestError("LLM request failed");
    for (const provider of providers) {
      const providerTimeoutMs =
        options.timeoutMs ??
        config.timeoutMs ??
        (provider.provider === "ollama"
          ? DEFAULT_OLLAMA_TIMEOUT_MS
          : 20000);
      const attemptTimeoutMs =
        timeoutLimitMs === undefined
          ? providerTimeoutMs
          : Math.max(1, Math.min(providerTimeoutMs, timeoutLimitMs));
      const maxRetries =
        options.maxRetries ??
        config.maxRetries ??
        (provider.provider === "ollama" ? DEFAULT_OLLAMA_MAX_RETRIES : 0);
      try {
        const message = await requestProvider(
          provider,
          messages,
          tools,
          toolChoice,
          fetchImpl,
          attemptTimeoutMs,
          maxRetries,
          options.retryDelayMs,
        );
        return { message, provider: provider.provider, model: provider.model };
      } catch (error) {
        lastError = error;
        if (shouldFailOver(error)) continue;
        throw error;
      }
    }
    throw lastError;
  }

  return {
    completeRound,
    async complete(messages, tools, toolChoice, timeoutLimitMs) {
      const round = await completeRound(
        messages,
        tools,
        toolChoice,
        timeoutLimitMs,
      );
      return round.message;
    },
  };
}

export async function requestOpenAiCompatible(
  provider: LlmProviderConfig,
  messages: LlmMessage[],
  tools: GenieToolDefinition[],
  toolChoice: LlmToolChoice | undefined,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    maxRetries?: number;
    retryDelayMs?: number;
  } = {},
): Promise<LlmAssistantMessage> {
  return requestProvider(
    provider,
    messages,
    tools,
    toolChoice,
    options.fetchImpl ?? fetch,
    options.timeoutMs ?? 20000,
    options.maxRetries ?? 0,
    options.retryDelayMs,
  );
}
