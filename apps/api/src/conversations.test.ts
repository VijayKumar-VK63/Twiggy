import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { EVAL_TOKEN_PATH, GENIE_CHAT_PATH } from "./contract.js";
import { openDb } from "./db.js";
import type { LlmAssistantMessage, LlmMessage } from "./genie/llm.js";

const COLLECTION = "/api/genie/conversations";
const profile = { diet: "veg", allergens: [], city: "Pune", budget: 600 };

function response(content: string): LlmAssistantMessage {
  return { role: "assistant", content };
}

describe("persistent Genie conversations", () => {
  let db: ReturnType<typeof openDb>;
  let app: ReturnType<typeof buildApp>;
  let tokenA = "";
  let tokenB = "";

  beforeEach(async () => {
    db = openDb(":memory:");
    app = buildApp(db, {
      genie: {
        env: { LLM_PROVIDER: "groq", LLM_API_KEY: "test-key" },
        llm: async () => response("I can help you choose a dish."),
      },
    });
    await app.ready();
    const issue = async () => {
      const result = await app.inject({
        method: "POST",
        url: EVAL_TOKEN_PATH,
        payload: profile,
      });
      return (result.json() as { token: string }).token;
    };
    tokenA = await issue();
    tokenB = await issue();
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  const auth = (token: string) => ({ authorization: `Bearer ${token}` });

  it("requires authentication and isolates list, read, update, and delete by owner", async () => {
    expect((await app.inject({ method: "GET", url: COLLECTION })).statusCode).toBe(401);
    const created = await app.inject({
      method: "POST",
      url: COLLECTION,
      headers: auth(tokenA),
    });
    expect(created.statusCode).toBe(201);
    const id = (created.json() as { conversation: { id: string } }).conversation.id;

    expect((await app.inject({ method: "GET", url: `${COLLECTION}/${id}`, headers: auth(tokenB) })).statusCode).toBe(404);
    expect((await app.inject({ method: "PATCH", url: `${COLLECTION}/${id}`, headers: auth(tokenB), payload: { title: "Stolen" } })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `${COLLECTION}/${id}`, headers: auth(tokenB) })).statusCode).toBe(404);

    const renamed = await app.inject({
      method: "PATCH",
      url: `${COLLECTION}/${id}`,
      headers: auth(tokenA),
      payload: { title: "Friday dinner" },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ conversation: { id, title: "Friday dinner" } });
    expect((await app.inject({ method: "GET", url: COLLECTION, headers: auth(tokenA) })).json()).toMatchObject({
      conversations: [{ id, title: "Friday dinner", messageCount: 0 }],
    });
    expect((await app.inject({ method: "DELETE", url: `${COLLECTION}/${id}`, headers: auth(tokenA) })).statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: `${COLLECTION}/${id}`, headers: auth(tokenA) })).statusCode).toBe(404);
  });

  it("persists messages, tool metadata, auto-title, and loads server-owned history on continuation", async () => {
    const created = await app.inject({ method: "POST", url: COLLECTION, headers: auth(tokenA) });
    const id = (created.json() as { conversation: { id: string } }).conversation.id;
    const modelMessages: LlmMessage[][] = [];
    await app.close();
    app = buildApp(db, {
      genie: {
        env: { LLM_PROVIDER: "groq", LLM_API_KEY: "test-key" },
        llm: async (messages) => {
          modelMessages.push(messages);
          return response("A safe recommendation is ready.");
        },
      },
    });
    await app.ready();

    const first = await app.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: auth(tokenA),
      payload: { conversationId: id, message: "Find a veg dinner" },
    });
    expect(first.statusCode).toBe(200);

    const second = await app.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: auth(tokenA),
      payload: { conversationId: id, message: "Show cheaper options" },
    });
    expect(second.statusCode).toBe(200);
    expect(modelMessages[1]?.some((message) => message.content === "Find a veg dinner")).toBe(true);
    const stored = await app.inject({ method: "GET", url: `${COLLECTION}/${id}`, headers: auth(tokenA) });
    expect(stored.json()).toMatchObject({
      conversation: { title: "Find a veg dinner", messageCount: 4 },
      messages: [
        { role: "user", content: "Find a veg dinner" },
        { role: "assistant", content: "A safe recommendation is ready." },
        { role: "user", content: "Show cheaper options" },
        { role: "assistant", content: "A safe recommendation is ready." },
      ],
    });
  });

  it("does not allow chat to write into another user's conversation", async () => {
    const created = await app.inject({ method: "POST", url: COLLECTION, headers: auth(tokenA) });
    const id = (created.json() as { conversation: { id: string } }).conversation.id;
    const result = await app.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: auth(tokenB),
      payload: { conversationId: id, message: "Hello" },
    });
    expect(result.statusCode).toBe(404);
  });

  it("saves a clear assistant failure when no model provider is configured", async () => {
    const created = await app.inject({ method: "POST", url: COLLECTION, headers: auth(tokenA) });
    const id = (created.json() as { conversation: { id: string } }).conversation.id;
    await app.close();
    app = buildApp(db, { genie: { env: {} } });
    await app.ready();

    const result = await app.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: auth(tokenA),
      payload: { conversationId: id, message: "Find dinner" },
    });
    expect(result.statusCode).toBe(503);
    const saved = await app.inject({ method: "GET", url: `${COLLECTION}/${id}`, headers: auth(tokenA) });
    expect(saved.json()).toMatchObject({
      messages: [
        { role: "user", content: "Find dinner" },
        { role: "assistant", metadata: { error: true, reason: "provider_unconfigured" } },
      ],
    });
  });
});
