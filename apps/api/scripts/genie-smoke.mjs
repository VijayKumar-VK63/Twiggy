import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const envPath = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const provider = (process.argv[2] ?? "groq").trim().toLowerCase();
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

function resolveProvider(name) {
  if (name === "groq") {
    const legacy = process.env.LLM_PROVIDER?.trim() === "groq";
    return {
      url: GROQ_URL,
      apiKey:
        process.env.GROQ_API_KEY?.trim() ||
        (legacy ? process.env.LLM_API_KEY?.trim() : undefined),
      model:
        process.env.GROQ_MODEL?.trim() ||
        (legacy ? process.env.LLM_MODEL?.trim() : undefined) ||
        "openai/gpt-oss-120b",
    };
  }
  if (name === "gemini") {
    return {
      url: GEMINI_URL,
      apiKey: process.env.GEMINI_API_KEY?.trim(),
      model: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
    };
  }
  return null;
}

const resolved = resolveProvider(provider);
if (!resolved) {
  console.error("unsupported provider; use groq or gemini");
  process.exit(1);
}
if (!resolved.apiKey || !resolved.model) {
  console.error(`missing key or model for ${provider}`);
  process.exit(1);
}

let response;
try {
  response = await fetch(resolved.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${resolved.apiKey}`,
    },
    body: JSON.stringify({
      model: resolved.model,
      messages: [
        {
          role: "user",
          content: "What time is it? Use the get_time tool to find out.",
        },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "get_time",
            description: "Return the current time.",
            parameters: {
              type: "object",
              properties: {},
              additionalProperties: false,
            },
          },
        },
      ],
      tool_choice: "auto",
    }),
    signal: AbortSignal.timeout(30000),
  });
} catch {
  console.error(`request failed for ${provider}`);
  process.exit(1);
}

let body = null;
if (response.status === 200) {
  try {
    body = await response.json();
  } catch {
    body = null;
  }
}

const toolCalls = body?.choices?.[0]?.message?.tool_calls;
const hasToolCalls = Array.isArray(toolCalls) && toolCalls.length > 0;
const functionName = hasToolCalls ? toolCalls[0]?.function?.name : undefined;

console.log(`provider: ${provider}`);
console.log(`HTTP status: ${response.status}`);
console.log(`tool_calls: ${hasToolCalls ? "yes" : "no"}`);
if (functionName) {
  console.log(`function: ${functionName}`);
}
