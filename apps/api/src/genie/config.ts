export const DEFAULT_GENIE_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const GENIE_TURN_DEADLINE_MS = 45000;

export type GenieProviderName = "groq" | "gemini";

export type GenieProviderConfig = {
  provider: GenieProviderName;
  apiKey: string;
  model: string;
};

export type GenieConfig = {
  provider: GenieProviderName;
  apiKey: string;
  model: string;
  providers?: GenieProviderConfig[];
};

type ConfigEnv = Record<string, string | undefined>;

function isProviderName(value: string): value is GenieProviderName {
  return value === "groq" || value === "gemini";
}

function hasNewProviderEnv(env: ConfigEnv): boolean {
  return [
    "LLM_PROVIDERS",
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "GROQ_MODEL",
    "GEMINI_MODEL",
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

  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    provider: "gemini",
    apiKey,
    model: env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
  };
}

export function readGenieConfig(env: ConfigEnv = process.env): GenieConfig | null {
  const rawList = env.LLM_PROVIDERS?.trim() || "groq";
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
  if (!hasNewProviderEnv(env) && providers.length === 1 && first.provider === "groq") {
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
  };
}
