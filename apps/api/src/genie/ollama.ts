import type {
  LlmAssistantMessage,
  LlmMessage,
  LlmToolCall,
  LlmToolChoice,
} from "./llm.js";
import type { GenieToolDefinition } from "./toolSchemas.js";

export type OllamaConfig = {
  baseUrl: string;
  model: string;
};

export type OllamaRequestOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
};

export type OllamaHealth = {
  ok: boolean;
  provider: "ollama";
  model: string;
  baseUrl: string;
  modelAvailable: boolean;
  error?: string;
  status?: number;
};

export type OllamaRawMessage = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function normalizeOllamaBaseUrl(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error("Ollama base URL is invalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Ollama base URL is invalid");
  }
  return normalized;
}

function toOllamaMessage(
  message: LlmMessage,
  toolNames: Map<string, string>,
): OllamaRawMessage {
  if (message.role === "assistant") {
    const mapped: OllamaRawMessage = {
      role: "assistant",
      content: message.content ?? "",
    };
    if (message.tool_calls && message.tool_calls.length > 0) {
      mapped.tool_calls = message.tool_calls.map((call) => {
        let args: unknown = {};
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch {
          args = {};
        }
        toolNames.set(call.id, call.function.name);
        return {
          function: {
            name: call.function.name,
            arguments: isRecord(args) ? args : {},
          },
        };
      });
    }
    return mapped;
  }
  if (message.role === "tool") {
    const name = toolNames.get(message.tool_call_id);
    return {
      role: "tool",
      content: message.content,
      ...(name ? { tool_name: name } : {}),
    };
  }
  return { role: message.role, content: message.content };
}

function toOllamaMessages(messages: LlmMessage[]): OllamaRawMessage[] {
  const toolNames = new Map<string, string>();
  return messages.map((message) => toOllamaMessage(message, toolNames));
}

function parseToolCall(value: unknown, index: number): LlmToolCall {
  if (!isRecord(value) || !isRecord(value.function)) {
    throw new Error("LLM response was invalid");
  }
  const fn = value.function;
  if (typeof fn.name !== "string" || fn.name.length === 0) {
    throw new Error("LLM response was invalid");
  }
  let args: string;
  if (typeof fn.arguments === "string") {
    args = fn.arguments;
  } else if (isRecord(fn.arguments)) {
    args = JSON.stringify(fn.arguments);
  } else if (fn.arguments === undefined || fn.arguments === null) {
    args = "{}";
  } else {
    throw new Error("LLM response was invalid");
  }
  return {
    id:
      typeof value.id === "string" && value.id.length > 0
        ? value.id
        : `ollama-call-${index + 1}`,
    type: "function",
    function: { name: fn.name, arguments: args },
  };
}

export function parseOllamaAssistantMessage(
  payload: unknown,
): LlmAssistantMessage {
  if (!isRecord(payload) || !isRecord(payload.message)) {
    throw new Error("LLM response was invalid");
  }
  const message = payload.message;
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
  if (
    (content === null || content.trim().length === 0) &&
    (toolCalls === undefined || toolCalls.length === 0)
  ) {
    throw new Error("LLM response was invalid");
  }
  return {
    role: "assistant",
    content: content === null || content.length === 0 ? null : content,
    ...(toolCalls === undefined ? {} : { tool_calls: toolCalls }),
  };
}

async function ollamaFetchJson(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ status: number; payload: unknown }> {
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
      fetchImpl(url, { ...init, signal: controller.signal }),
      timeout,
    ]);
    if (response.status !== 200) {
      throw Object.assign(
        new Error(`LLM request failed with status ${response.status}`),
        { status: response.status },
      );
    }
    const payload = await Promise.race([response.json(), timeout]);
    return { status: response.status, payload };
  } catch (error) {
    if (
      timedOut ||
      (error instanceof Error && error.message === timeoutError.message)
    ) {
      throw new Error("LLM request timed out");
    }
    throw error;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function withRetries<T>(
  maxRetries: number,
  work: () => Promise<T>,
): Promise<T> {
  const attempts = 1 + Math.max(0, Math.floor(maxRetries));
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : "";
      const status =
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        typeof (error as { status?: unknown }).status === "number"
          ? (error as { status: number }).status
          : undefined;
      const retryable =
        message === "LLM request timed out" ||
        message === "LLM request failed" ||
        status === 429 ||
        (status !== undefined && status >= 500);
      if (!retryable || attempt === attempts - 1) {
        throw error;
      }
    }
  }
  throw lastError;
}

export async function requestOllamaChat(
  config: OllamaConfig,
  messages: LlmMessage[],
  tools: GenieToolDefinition[],
  toolChoice: LlmToolChoice | undefined,
  options: OllamaRequestOptions = {},
): Promise<LlmAssistantMessage> {
  const baseUrl = normalizeOllamaBaseUrl(config.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30000;
  const maxRetries = options.maxRetries ?? 1;
  const body: Record<string, unknown> = {
    model: config.model,
    messages: toOllamaMessages(messages),
    stream: false,
  };
  if (tools.length > 0) {
    body.tools = tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }
  if (toolChoice !== undefined) {
    body.tool_choice = toolChoice;
  } else if (tools.length > 0) {
    body.tool_choice = "auto";
  }

  return withRetries(maxRetries, async () => {
    let response: { status: number; payload: unknown };
    try {
      response = await ollamaFetchJson(
        `${baseUrl}/api/chat`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        fetchImpl,
        timeoutMs,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "LLM request failed with status 404") {
        throw new Error("Ollama model not found");
      }
      if (
        message === "LLM request failed with status 400" ||
        message === "LLM request failed with status 404" ||
        message === "LLM request timed out" ||
        message.startsWith("LLM request failed with status ")
      ) {
        throw error;
      }
      throw new Error("LLM request failed");
    }
    return parseOllamaAssistantMessage(response.payload);
  });
}

export async function requestOllamaStructured(
  config: OllamaConfig,
  messages: LlmMessage[],
  schema: Record<string, unknown> | undefined,
  options: OllamaRequestOptions = {},
): Promise<unknown> {
  const baseUrl = normalizeOllamaBaseUrl(config.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30000;
  const maxRetries = options.maxRetries ?? 1;
  const body = {
    model: config.model,
    messages: toOllamaMessages(messages),
    stream: false,
    format: schema ?? "json",
  };

  return withRetries(maxRetries, async () => {
    let response: { status: number; payload: unknown };
    try {
      response = await ollamaFetchJson(
        `${baseUrl}/api/chat`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
        fetchImpl,
        timeoutMs,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "LLM request failed with status 404") {
        throw new Error("Ollama model not found");
      }
      if (message.startsWith("LLM request failed with status ")) {
        throw error;
      }
      if (message === "LLM request timed out") {
        throw error;
      }
      throw new Error("LLM request failed");
    }
    const assistant = parseOllamaAssistantMessage(response.payload);
    if (typeof assistant.content !== "string") {
      throw new Error("LLM response was invalid");
    }
    return parseJsonObject(assistant.content);
  });
}

function parseJsonObject(content: string): unknown {
  const trimmed = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.search(/[{[]/);
    if (start < 0) {
      throw new Error("LLM response was invalid");
    }
    const closer = trimmed[start] === "{" ? "}" : "]";
    const end = trimmed.lastIndexOf(closer);
    if (end <= start) {
      throw new Error("LLM response was invalid");
    }
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      throw new Error("LLM response was invalid");
    }
  }
}

export function validateJsonSchema(
  value: unknown,
  schema: Record<string, unknown>,
  path = "response",
): void {
  const type = schema.type;
  if (type !== undefined) {
    const matches =
      (type === "object" && isRecord(value)) ||
      (type === "array" && Array.isArray(value)) ||
      (type === "string" && typeof value === "string") ||
      (type === "number" &&
        typeof value === "number" &&
        Number.isFinite(value)) ||
      (type === "integer" &&
        typeof value === "number" &&
        Number.isInteger(value)) ||
      (type === "boolean" && typeof value === "boolean") ||
      (type === "null" && value === null);
    if (!matches) {
      throw new Error(`structured response invalid at ${path}`);
    }
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    throw new Error(`structured response invalid at ${path}`);
  }
  if (isRecord(value)) {
    const required = Array.isArray(schema.required)
      ? schema.required.filter(
          (entry): entry is string => typeof entry === "string",
        )
      : [];
    for (const key of required) {
      if (!(key in value)) {
        throw new Error(`structured response invalid at ${path}.${key}`);
      }
    }
    const properties = isRecord(schema.properties) ? schema.properties : {};
    for (const [key, childSchema] of Object.entries(properties)) {
      if (key in value && isRecord(childSchema)) {
        validateJsonSchema(value[key], childSchema, `${path}.${key}`);
      }
    }
  }
  if (Array.isArray(value) && isRecord(schema.items)) {
    value.forEach((entry, index) =>
      validateJsonSchema(entry, schema.items as Record<string, unknown>, `${path}[${index}]`),
    );
  }
}

export async function checkOllamaHealth(
  config: OllamaConfig,
  options: OllamaRequestOptions = {},
): Promise<OllamaHealth> {
  const baseUrl = normalizeOllamaBaseUrl(config.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5000;
  try {
    const response = await ollamaFetchJson(
      `${baseUrl}/api/tags`,
      { method: "GET" },
      fetchImpl,
      timeoutMs,
    );
    const payload = response.payload;
    const models =
      isRecord(payload) && Array.isArray(payload.models) ? payload.models : [];
    const names = models
      .map((entry) =>
        isRecord(entry) && typeof entry.name === "string"
          ? entry.name
          : isRecord(entry) && typeof entry.model === "string"
            ? entry.model
            : null,
      )
      .filter((entry): entry is string => entry !== null);
    const modelAvailable =
      names.includes(config.model) ||
      names.includes(`${config.model}:latest`) ||
      names.some((name) => name.split(":")[0] === config.model);
    return {
      ok: modelAvailable,
      provider: "ollama",
      model: config.model,
      baseUrl,
      modelAvailable,
      status: response.status,
      ...(modelAvailable ? {} : { error: "Ollama model not found" }),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ollama unavailable";
    return {
      ok: false,
      provider: "ollama",
      model: config.model,
      baseUrl,
      modelAvailable: false,
      error: message.startsWith("LLM request failed with status ")
        ? message
        : message === "LLM request timed out"
          ? message
          : "Ollama unavailable",
    };
  }
}
