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
});
