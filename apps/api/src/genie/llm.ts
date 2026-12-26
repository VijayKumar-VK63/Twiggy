import type { GenieToolDefinition } from "./toolSchemas.js";

export const GROQ_CHAT_COMPLETIONS_URL =
  "https://api.groq.com/openai/v1/chat/completions";
export const GEMINI_CHAT_COMPLETIONS_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

export type LlmProviderName = "groq" | "gemini";

export type LlmProviderConfig = {
  provider: LlmProviderName;
  apiKey: string;
  model: string;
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
  apiKey: string;
  model: string;
  provider?: LlmProviderName;
  providers?: LlmProviderConfig[];
};

export type GroqLlmOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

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

  return {
    role: "assistant",
    content,
    ...(toolCalls === undefined ? {} : { tool_calls: toolCalls }),
  };
}

class LlmRequestError extends Error {
  readonly status?: number;
  readonly timedOut: boolean;

  constructor(message: string, options: { status?: number; timedOut?: boolean } = {}) {
    super(message);
    this.name = "LlmRequestError";
    this.status = options.status;
    this.timedOut = options.timedOut ?? false;
  }
}

function normalizedProviders(config: GroqLlmConfig): LlmProviderConfig[] {
  if (config.providers && config.providers.length > 0) {
    return config.providers;
  }
  return [
    {
      provider: config.provider ?? "groq",
      apiKey: config.apiKey,
      model: config.model,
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
  return error instanceof Error && error.message === "LLM request timed out";
}

async function requestProvider(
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
    const response = await Promise.race([
      fetchImpl(providerUrl(provider.provider), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify({
          model: provider.model,
          messages,
          tools: tools.map((tool) => ({
            type: "function",
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            },
          })),
          tool_choice: toolChoice ?? "auto",
        }),
        signal: controller.signal,
      }),
      timeout,
    ]);

    if (response.status !== 200) {
      throw new LlmRequestError(
        `LLM request failed with status ${response.status}`,
        { status: response.status },
      );
    }

    const payload = await Promise.race([response.json(), timeout]);
    return parseAssistantMessage(payload);
  } catch (error) {
    if (
      timedOut ||
      (error instanceof Error && error.message === timeoutError.message)
    ) {
      throw new LlmRequestError("LLM request timed out", { timedOut: true });
    }
    if (
      error instanceof Error &&
      (error.message.startsWith("LLM request failed with status ") ||
        error.message === "LLM response was invalid")
    ) {
      throw error;
    }
    throw new LlmRequestError("LLM request failed");
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function createGroqLlm(
  config: GroqLlmConfig,
  options: GroqLlmOptions = {},
): GenieLlm {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20000;
  const providers = normalizedProviders(config);

  async function completeRound(
    messages: LlmMessage[],
    tools: GenieToolDefinition[],
    toolChoice?: LlmToolChoice,
    timeoutLimitMs?: number,
  ): Promise<GenieLlmRound> {
    const attemptTimeoutMs =
      timeoutLimitMs === undefined
        ? timeoutMs
        : Math.max(1, Math.min(timeoutMs, timeoutLimitMs));
    let lastError: unknown = new LlmRequestError("LLM request failed");
    for (const provider of providers) {
      try {
        const message = await requestProvider(
          provider,
          messages,
          tools,
          toolChoice,
          fetchImpl,
          attemptTimeoutMs,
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
