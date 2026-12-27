import type { GenieProviderConfig } from "./config.js";
import {
  DEFAULT_OLLAMA_BASE_URL,
  DEFAULT_OLLAMA_MAX_RETRIES,
  DEFAULT_OLLAMA_TIMEOUT_MS,
} from "./config.js";
import {
  requestOpenAiCompatible,
  type LlmAssistantMessage,
  type LlmMessage,
  type LlmProviderConfig,
  type LlmProviderName,
  type LlmToolChoice,
} from "./llm.js";
import {
  checkOllamaHealth,
  normalizeOllamaBaseUrl,
  requestOllamaChat,
  requestOllamaStructured,
  validateJsonSchema,
  type OllamaHealth,
} from "./ollama.js";
import { GENIE_TOOL_DEFINITIONS, type GenieToolDefinition } from "./toolSchemas.js";

export type LlmHealth =
  | OllamaHealth
  | {
      ok: boolean;
      provider: LlmProviderName;
      model: string;
      modelAvailable: boolean;
      error?: string;
      status?: number;
    };

export type LlmProvider = {
  readonly name: LlmProviderName;
  readonly model: string;
  generateResponse(
    messages: LlmMessage[],
    tools?: GenieToolDefinition[],
    toolChoice?: LlmToolChoice,
    timeoutMs?: number,
  ): Promise<LlmAssistantMessage>;
  generateStructuredResponse(
    messages: LlmMessage[],
    schema?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<unknown>;
  healthCheck(timeoutMs?: number): Promise<LlmHealth>;
};

export type ProviderOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStructuredContent(content: string | null): unknown {
  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("LLM response was invalid");
  }
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start < 0 || end <= start) {
      throw new Error("LLM response was invalid");
    }
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      throw new Error("LLM response was invalid");
    }
  }
}

function modelListed(names: string[], model: string): boolean {
  return (
    names.includes(model) ||
    names.includes(`${model}:latest`) ||
    names.some((name) => name.split(":")[0] === model)
  );
}

class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: "groq" | "gemini";
  readonly model: string;
  private readonly config: LlmProviderConfig;
  private readonly options: ProviderOptions;

  constructor(
    config: LlmProviderConfig,
    options: ProviderOptions,
    timeoutMs: number,
  ) {
    this.config = config;
    this.name = config.provider === "gemini" ? "gemini" : "groq";
    this.model = config.model;
    this.options = { ...options, timeoutMs };
  }

  async generateResponse(
    messages: LlmMessage[],
    tools: GenieToolDefinition[] = GENIE_TOOL_DEFINITIONS,
    toolChoice?: LlmToolChoice,
    timeoutMs?: number,
  ): Promise<LlmAssistantMessage> {
    return requestOpenAiCompatible(this.config, messages, tools, toolChoice, {
      ...(this.options.fetchImpl === undefined
        ? {}
        : { fetchImpl: this.options.fetchImpl }),
      timeoutMs: timeoutMs ?? this.options.timeoutMs ?? 20000,
      maxRetries: this.options.maxRetries ?? 0,
      ...(this.options.retryDelayMs === undefined
        ? {}
        : { retryDelayMs: this.options.retryDelayMs }),
    });
  }

  async generateStructuredResponse(
    messages: LlmMessage[],
    schema?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<unknown> {
    const instruction = schema
      ? `Respond with only valid JSON matching this schema: ${JSON.stringify(schema)}`
      : "Respond with only valid JSON.";
    const assistant = await this.generateResponse(
      [{ role: "system", content: instruction }, ...messages],
      [],
      undefined,
      timeoutMs,
    );
    const parsed = parseStructuredContent(assistant.content);
    if (schema) {
      validateJsonSchema(parsed, schema);
    }
    return parsed;
  }

  async healthCheck(timeoutMs?: number): Promise<LlmHealth> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const base =
      this.name === "groq"
        ? "https://api.groq.com/openai/v1"
        : "https://generativelanguage.googleapis.com/v1beta/openai";
    const effectiveTimeoutMs = Math.max(
      1,
      timeoutMs ?? this.options.timeoutMs ?? 5000,
    );
    const controller = new AbortController();
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutError = new Error("LLM request timed out");
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(timeoutError);
      }, effectiveTimeoutMs);
    });
    try {
      const response = await Promise.race([
        fetchImpl(`${base}/models`, {
          method: "GET",
          headers: { authorization: `Bearer ${this.config.apiKey}` },
          signal: controller.signal,
        }),
        timeout,
      ]);
      if (response.status !== 200) {
        return {
          ok: false,
          provider: this.name,
          model: this.model,
          modelAvailable: false,
          status: response.status,
          error: `LLM request failed with status ${response.status}`,
        };
      }
      const payload: unknown = await Promise.race([response.json(), timeout]);
      const list =
        isRecord(payload) && Array.isArray(payload.data) ? payload.data : [];
      const names = list
        .map((entry): string | null =>
          isRecord(entry) && typeof entry.id === "string" ? entry.id : null,
        )
        .filter((entry): entry is string => entry !== null);
      const available = names.length > 0 && modelListed(names, this.model);
      return {
        ok: available,
        provider: this.name,
        model: this.model,
        modelAvailable: available,
        status: 200,
        ...(available ? {} : { error: "model not found" }),
      };
    } catch (error) {
      if (
        timedOut ||
        (error instanceof Error && error.message === timeoutError.message)
      ) {
        return {
          ok: false,
          provider: this.name,
          model: this.model,
          modelAvailable: false,
          error: "LLM request timed out",
        };
      }
      return {
        ok: false,
        provider: this.name,
        model: this.model,
        modelAvailable: false,
        error: "provider unavailable",
      };
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}

export class OllamaProvider implements LlmProvider {
  readonly name = "ollama" as const;
  readonly model: string;
  private readonly baseUrl: string;
  private readonly options: ProviderOptions;

  constructor(config: { model: string; baseUrl?: string }, options: ProviderOptions = {}) {
    this.model = config.model;
    this.baseUrl = normalizeOllamaBaseUrl(
      config.baseUrl ?? DEFAULT_OLLAMA_BASE_URL,
    );
    this.options = options;
  }

  async generateResponse(
    messages: LlmMessage[],
    tools: GenieToolDefinition[] = GENIE_TOOL_DEFINITIONS,
    toolChoice?: LlmToolChoice,
    timeoutMs?: number,
  ): Promise<LlmAssistantMessage> {
    return requestOllamaChat(
      { baseUrl: this.baseUrl, model: this.model },
      messages,
      tools,
      toolChoice,
      {
        ...(this.options.fetchImpl === undefined
          ? {}
          : { fetchImpl: this.options.fetchImpl }),
        timeoutMs: timeoutMs ?? this.options.timeoutMs ?? DEFAULT_OLLAMA_TIMEOUT_MS,
        maxRetries:
          this.options.maxRetries ?? DEFAULT_OLLAMA_MAX_RETRIES,
      },
    );
  }

  async generateStructuredResponse(
    messages: LlmMessage[],
    schema?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<unknown> {
    const parsed = await requestOllamaStructured(
      { baseUrl: this.baseUrl, model: this.model },
      messages,
      schema,
      {
        ...(this.options.fetchImpl === undefined
          ? {}
          : { fetchImpl: this.options.fetchImpl }),
        timeoutMs: timeoutMs ?? this.options.timeoutMs ?? DEFAULT_OLLAMA_TIMEOUT_MS,
        maxRetries:
          this.options.maxRetries ?? DEFAULT_OLLAMA_MAX_RETRIES,
      },
    );
    if (schema) {
      validateJsonSchema(parsed, schema);
    }
    return parsed;
  }

  async healthCheck(timeoutMs?: number): Promise<LlmHealth> {
    return checkOllamaHealth(
      { baseUrl: this.baseUrl, model: this.model },
      {
        ...(this.options.fetchImpl === undefined
          ? {}
          : { fetchImpl: this.options.fetchImpl }),
        timeoutMs: timeoutMs ?? 5000,
      },
    );
  }
}

export function createLlmProvider(
  config: GenieProviderConfig | LlmProviderConfig,
  options: ProviderOptions = {},
): LlmProvider {
  if (config.provider === "ollama") {
    return new OllamaProvider(
      {
        model: config.model,
        ...(config.baseUrl === undefined ? {} : { baseUrl: config.baseUrl }),
      },
      options,
    );
  }
  const providerConfig: LlmProviderConfig = {
    provider: config.provider,
    apiKey: config.apiKey,
    model: config.model,
    ...(config.baseUrl === undefined ? {} : { baseUrl: config.baseUrl }),
  };
  return new OpenAiCompatibleProvider(
    providerConfig,
    options,
    options.timeoutMs ?? 20000,
  );
}
