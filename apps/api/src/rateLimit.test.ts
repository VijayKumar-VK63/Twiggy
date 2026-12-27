import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { EVAL_TOKEN_PATH } from "./contract.js";
import { openDb } from "./db.js";
import { createRateLimiter } from "./rateLimit.js";

const baseProfile = {
  diet: "veg",
  allergens: [],
  city: "Pune",
  budget: 500,
};

describe("rate limiter", () => {
  it("returns 429 with Retry-After on the 21st eval-token call and resets next window", async () => {
    const db = openDb(":memory:");
    let now = new Date("2026-12-26T10:00:00.000Z");
    const app = buildApp(db, { clock: () => now });
    try {
      await app.ready();
      for (let index = 0; index < 20; index += 1) {
        const response = await app.inject({
          method: "POST",
          url: EVAL_TOKEN_PATH,
          payload: baseProfile,
        });
        expect(response.statusCode).toBe(200);
      }
      const blocked = await app.inject({
        method: "POST",
        url: EVAL_TOKEN_PATH,
        payload: baseProfile,
      });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json()).toEqual({ error: "rate limited" });
      const retryAfter = Number(blocked.headers["retry-after"]);
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThan(0);

      now = new Date(now.getTime() + 61_000);
      const reset = await app.inject({
        method: "POST",
        url: EVAL_TOKEN_PATH,
        payload: baseProfile,
      });
      expect(reset.statusCode).toBe(200);
    } finally {
      await app.close();
      db.close();
    }
  });

  it("keeps the window map bounded across many IPs and windows", () => {
    let now = 0;
    const limiter = createRateLimiter({
      clock: () => new Date(now),
      limits: { "/api/eval/token": 20 },
      windowMs: 60_000,
    });
    for (let windowIndex = 0; windowIndex < 50; windowIndex += 1) {
      now = windowIndex * 60_000;
      for (let ipIndex = 0; ipIndex < 5; ipIndex += 1) {
        limiter.check("/api/eval/token", `10.0.${windowIndex}.${ipIndex}`);
      }
      expect(limiter.size()).toBeLessThanOrEqual(10);
    }
  });
});

describe("rate limit middleware", () => {
  let db: ReturnType<typeof openDb>;
  let app: ReturnType<typeof buildApp>;

  beforeEach(async () => {
    db = openDb(":memory:");
    app = buildApp(db);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  it("still allows normal requests", async () => {
    const response = await app.inject({
      method: "POST",
      url: EVAL_TOKEN_PATH,
      payload: baseProfile,
    });
    expect(response.statusCode).toBe(200);
  });

  it("limits order placement to 60 and MCP requests to 120 per minute", async () => {
    for (let index = 0; index < 60; index += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/orders",
        payload: { confirmationId: "missing" },
      });
      expect(response.statusCode).toBe(401);
    }
    const blockedOrder = await app.inject({
      method: "POST",
      url: "/api/orders",
      payload: { confirmationId: "missing" },
    });
    expect(blockedOrder.statusCode).toBe(429);
    expect(blockedOrder.json()).toEqual({ error: "rate limited" });
    expect(Number(blockedOrder.headers["retry-after"])).toBeGreaterThan(0);

    for (let index = 0; index < 120; index += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/mcp",
        headers: { "content-type": "application/json" },
        payload: {},
      });
      expect(response.statusCode).toBe(401);
    }
    const blockedMcp = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: { "content-type": "application/json" },
      payload: {},
    });
    expect(blockedMcp.statusCode).toBe(429);
    expect(blockedMcp.json()).toEqual({ error: "rate limited" });
    expect(Number(blockedMcp.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("limits group creation and joins to 60 requests per path per minute", async () => {
    for (let index = 0; index < 60; index += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/groups",
        payload: { restaurantId: "R1" },
      });
      expect(response.statusCode).toBe(401);
    }
    const blockedCreate = await app.inject({
      method: "POST",
      url: "/api/groups",
      payload: { restaurantId: "R1" },
    });
    expect(blockedCreate.statusCode).toBe(429);
    expect(blockedCreate.json()).toEqual({ error: "rate limited" });
    expect(Number(blockedCreate.headers["retry-after"])).toBeGreaterThan(0);

    for (let index = 0; index < 60; index += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/api/groups/join",
        payload: { token: "x".repeat(43) },
      });
      expect(response.statusCode).toBe(401);
    }
    const blockedJoin = await app.inject({
      method: "POST",
      url: "/api/groups/join",
      payload: { token: "x".repeat(43) },
    });
    expect(blockedJoin.statusCode).toBe(429);
    expect(blockedJoin.json()).toEqual({ error: "rate limited" });
    expect(Number(blockedJoin.headers["retry-after"])).toBeGreaterThan(0);
  });
});
