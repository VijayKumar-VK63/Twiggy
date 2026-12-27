import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp, SECURITY_HEADERS } from "./app.js";
import { GENIE_CHAT_PATH, MCP_PATH, SIGNUP_PATH } from "./contract.js";
import { openDb } from "./db.js";

const signupBody = {
  email: "security@example.com",
  password: "password123",
  address: "12 MG Road, Pune",
  city: "Pune",
  diet: "veg",
  allergens: [],
  budget: 600,
};

describe("security hardening", () => {
  let db: ReturnType<typeof openDb>;
  let app: ReturnType<typeof buildApp>;
  let token: string;

  beforeEach(async () => {
    db = openDb(":memory:");
    app = buildApp(db);
    await app.ready();
    const signup = await app.inject({
      method: "POST",
      url: SIGNUP_PATH,
      payload: signupBody,
    });
    expect(signup.statusCode).toBe(201);
    token = (signup.json() as { token: string }).token;
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  function expectSecurityHeaders(
    headers: Record<string, string | string[] | number | undefined>,
  ): void {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      expect(headers[name.toLowerCase()]).toBe(value);
    }
    expect(headers["x-request-id"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  }

  it("adds security headers and unique request ids to frontend and API responses", async () => {
    const page = await app.inject({ method: "GET", url: "/genie" });
    expect(page.statusCode).toBe(200);
    expectSecurityHeaders(page.headers);

    const api = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(api.statusCode).toBe(200);
    expectSecurityHeaders(api.headers);
    expect(api.headers["cache-control"]).toBe("no-store");
    expect(api.headers["x-request-id"]).not.toBe(page.headers["x-request-id"]);
  });

  it("adds no-store and security headers to hijacked MCP responses", async () => {
    const response = await app.inject({
      method: "POST",
      url: MCP_PATH,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "security-test", version: "0.1.0" },
        },
      },
    });
    expect(response.statusCode).toBe(200);
    expectSecurityHeaders(response.headers);
    expect(response.headers["cache-control"]).toBe(
      "no-store, no-transform",
    );
  });

  it("rejects oversized bodies on the default and MCP routes", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({
        email: "x".repeat(20_000),
        password: "password123",
      }),
    });
    expect(login.statusCode).toBe(413);
    expect(login.json()).toEqual({ error: "request body too large" });
    expectSecurityHeaders(login.headers);
    expect(login.headers["cache-control"]).toBe("no-store");

    const mcp = await app.inject({
      method: "POST",
      url: MCP_PATH,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      payload: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "ping",
        huge: "x".repeat(20_000),
      }),
    });
    expect(mcp.statusCode).toBe(413);
    expect(mcp.json()).toEqual({ error: "request body too large" });
  });

  it("allows a valid Genie chat history above the default limit but below its own cap", async () => {
    const body = JSON.stringify({
      message: "hello",
      history: Array.from({ length: 10 }, () => ({
        role: "user",
        content: "x".repeat(2000),
      })),
    });
    expect(Buffer.byteLength(body)).toBeGreaterThan(16 * 1024);
    expect(Buffer.byteLength(body)).toBeLessThan(64 * 1024);

    const response = await app.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      payload: body,
    });
    expect(response.statusCode).toBe(503);
    expectSecurityHeaders(response.headers);
    expect(response.headers["cache-control"]).toBe("no-store");

    const oversized = await app.inject({
      method: "POST",
      url: GENIE_CHAT_PATH,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      payload: JSON.stringify({ message: "x".repeat(70_000) }),
    });
    expect(oversized.statusCode).toBe(413);
    expect(oversized.json()).toEqual({ error: "request body too large" });
  });
});
