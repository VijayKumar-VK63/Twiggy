export const DEFAULT_GENIE_MODEL = "openai/gpt-oss-120b";

export type GenieConfig = {
  provider: "groq";
  apiKey: string;
  model: string;
};

type ConfigEnv = Record<string, string | undefined>;

export function readGenieConfig(env: ConfigEnv = process.env): GenieConfig | null {
  const apiKey = env.LLM_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const provider = env.LLM_PROVIDER?.trim();
  if (provider !== "groq") {
    return null;
  }

  const model = env.LLM_MODEL?.trim() || DEFAULT_GENIE_MODEL;
  return { provider, apiKey, model };
}
