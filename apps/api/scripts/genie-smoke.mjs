const apiKey = process.env.LLM_API_KEY;
const model = process.env.LLM_MODEL;

if (!apiKey || !model) {
  console.error("missing LLM_API_KEY or LLM_MODEL");
  process.exit(1);
}

const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    authorization: `Bearer ${apiKey}`,
  },
  body: JSON.stringify({
    model,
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
});

let body = null;
try {
  body = await response.json();
} catch {
  body = null;
}

const toolCalls = body?.choices?.[0]?.message?.tool_calls;
const hasToolCalls = Array.isArray(toolCalls) && toolCalls.length > 0;
const functionName = hasToolCalls ? toolCalls[0]?.function?.name : undefined;

console.log(`HTTP status: ${response.status}`);
console.log(`tool_calls: ${hasToolCalls ? "yes" : "no"}`);
if (functionName) {
  console.log(`function: ${functionName}`);
}
