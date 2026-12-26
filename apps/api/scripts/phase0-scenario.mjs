const baseUrl = (process.argv[2] ?? "http://localhost:3000").replace(/\/+$/, "");

const messages = [
  "order something under 300",
  "reduce each item quantity by 1",
  "show my cart",
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestJson(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

function rupeeAmounts(reply) {
  if (typeof reply !== "string") return [];
  return [...reply.matchAll(/₹([\d,]+)/g)].map((match) =>
    Number(match[1].replace(/,/g, "")),
  );
}

async function main() {
  const tokenResponse = await requestJson("/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 600,
    }),
  });
  const token = tokenResponse.body?.token;
  if (tokenResponse.status !== 200 || typeof token !== "string") {
    console.log(`eval_token_status=${tokenResponse.status} FAIL`);
    process.exitCode = 1;
    return;
  }

  const authHeaders = { Authorization: `Bearer ${token}` };
  const history = [];
  let previousTotal = 0;
  let allPassed = true;

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const turn = index + 1;
    const chat = await requestJson("/api/genie/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ message, history }),
    });
    const reply = typeof chat.body?.reply === "string" ? chat.body.reply : "";
    const toolCalls = Array.isArray(chat.body?.toolCalls)
      ? chat.body.toolCalls
      : [];

    if (typeof reply === "string") {
      history.push({ role: "user", content: message });
      history.push({ role: "assistant", content: reply });
    }

    const cart = await requestJson("/api/cart", {
      method: "GET",
      headers: authHeaders,
    });
    const total =
      cart.status === 200 && typeof cart.body?.total === "number"
        ? cart.body.total
        : null;
    const amounts = rupeeAmounts(reply);
    const matchesTotal = total !== null && amounts.includes(total);
    const unchangedWithoutAmount =
      amounts.length === 0 && total !== null && total === previousTotal;
    const passed =
      chat.status === 200 &&
      cart.status === 200 &&
      (matchesTotal || unchangedWithoutAmount);

    allPassed &&= passed;
    const toolText =
      toolCalls.length > 0
        ? toolCalls.map((call) => `${call.name}:${call.status}`).join(",")
        : "none";
    console.log(
      `turn=${turn} status=${chat.status} toolCalls=${toolText} cartTotal=${
        total ?? "error"
      } rupeeAmounts=${amounts.length > 0 ? amounts.join(",") : "none"} ${
        passed ? "PASS" : "FAIL"
      }`,
    );

    if (typeof total === "number") {
      previousTotal = total;
    }
    if (index < messages.length - 1) {
      await sleep(2000);
    }
  }

  process.exitCode = allPassed ? 0 : 1;
}

main().catch((error) => {
  console.log(
    `scenario_error=${error instanceof Error ? error.name : "unknown"} FAIL`,
  );
  process.exitCode = 1;
});
