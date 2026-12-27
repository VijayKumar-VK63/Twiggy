export const DEFAULT_GENIE_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_OLLAMA_MODEL = "qwen3.5:0.8b";
export const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434";
export const DEFAULT_OLLAMA_TIMEOUT_MS = 30000;
export const DEFAULT_OLLAMA_MAX_RETRIES = 1;
export const GENIE_TURN_DEADLINE_MS = 45000;

export type GenieProviderName = "groq" | "gemini" | "ollama";

export type GenieProviderConfig = {
  provider: GenieProviderName;
  apiKey: string;
  model: string;
  baseUrl?: string;
};

export type GenieConfig = {
  provider: GenieProviderName;
  apiKey: string;
  model: string;
  providers?: GenieProviderConfig[];
  timeoutMs?: number;
  maxRetries?: number;
};

type ConfigEnv = Record<string, string | undefined>;

function isProviderName(value: string): value is GenieProviderName {
  return value === "groq" || value === "gemini" || value === "ollama";
}

function positiveInt(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function nonNegativeInt(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function hasNewProviderEnv(env: ConfigEnv): boolean {
  return [
    "LLM_PROVIDERS",
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "GROQ_MODEL",
    "GEMINI_MODEL",
    "OLLAMA_BASE_URL",
    "OLLAMA_MODEL",
    "OLLAMA_TIMEOUT_MS",
    "OLLAMA_MAX_RETRIES",
    "LLM_TIMEOUT_MS",
    "LLM_MAX_RETRIES",
  ].some((name) => Object.prototype.hasOwnProperty.call(env, name));
}

function providerConfig(
  provider: GenieProviderName,
  env: ConfigEnv,
): GenieProviderConfig | null {
  if (provider === "groq") {
    const legacyGroq =
      env.LLM_PROVIDER?.trim() === "groq" && env.LLM_API_KEY?.trim();
    const apiKey = env.GROQ_API_KEY?.trim() || legacyGroq;
    if (!apiKey) return null;
    const model =
      env.GROQ_MODEL?.trim() ||
      (legacyGroq ? env.LLM_MODEL?.trim() : undefined) ||
      DEFAULT_GENIE_MODEL;
    return { provider: "groq", apiKey, model };
  }

  if (provider === "ollama") {
    return {
      provider: "ollama",
      apiKey: "",
      model: env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL,
      baseUrl: env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL,
    };
  }

  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    provider: "gemini",
    apiKey,
    model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
  };
}

export function readGenieConfig(env: ConfigEnv = process.env): GenieConfig | null {
  const rawList =
    env.LLM_PROVIDERS?.trim() ||
    env.LLM_PROVIDER?.trim() ||
    "groq";
  const providers: GenieProviderConfig[] = [];
  const seen = new Set<GenieProviderName>();
  for (const raw of rawList.split(",")) {
    const name = raw.trim().toLowerCase();
    if (!isProviderName(name) || seen.has(name)) continue;
    const resolved = providerConfig(name, env);
    if (!resolved) continue;
    seen.add(name);
    providers.push(resolved);
  }

  if (providers.length === 0) return null;
  const first = providers[0] as GenieProviderConfig;
  const timeoutMs = positiveInt(env.LLM_TIMEOUT_MS);
  const maxRetries =
    nonNegativeInt(env.LLM_MAX_RETRIES) ??
    nonNegativeInt(env.OLLAMA_MAX_RETRIES);
  const runtime =
    first.provider === "ollama"
      ? {
          timeoutMs: positiveInt(env.OLLAMA_TIMEOUT_MS) ?? timeoutMs,
          maxRetries:
            nonNegativeInt(env.OLLAMA_MAX_RETRIES) ?? maxRetries,
        }
      : { timeoutMs, maxRetries };
  const optional = {
    ...(runtime.timeoutMs === undefined
      ? {}
      : { timeoutMs: runtime.timeoutMs }),
    ...(runtime.maxRetries === undefined
      ? {}
      : { maxRetries: runtime.maxRetries }),
  };
  if (
    !hasNewProviderEnv(env) &&
    providers.length === 1 &&
    first.provider === "groq"
  ) {
    return {
      provider: first.provider,
      apiKey: first.apiKey,
      model: first.model,
    };
  }
  return {
    provider: first.provider,
    apiKey: first.apiKey,
    model: first.model,
    providers,
    ...optional,
  };
}
