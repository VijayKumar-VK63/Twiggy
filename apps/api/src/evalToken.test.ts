import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { hashToken } from "./auth.js";
import { EVAL_TOKEN_PATH } from "./contract.js";
import { openDb } from "./db.js";

const baseProfile = {
  diet: "veg",
  allergens: ["peanut"],
  city: "Pune",
  budget: 500,
};

describe("eval token endpoint and bearer auth", () => {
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

  const createToken = (body: Record<string, unknown> = baseProfile) =>
    app.inject({
      method: "POST",
      url: EVAL_TOKEN_PATH,
      payload: body,
    });

  const me = (token?: string) =>
    app.inject({
      method: "GET",
      url: "/api/me",
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  it.each(["veg", "jain", "eggetarian", "nonveg"])(
    "returns 200 with a token for diet %s",
    async (diet) => {
      const response = await createToken({ ...baseProfile, diet });
      expect(response.statusCode).toBe(200);
      const body = response.json() as Record<string, unknown>;
      expect(Object.keys(body)).toEqual(["token"]);
      expect(typeof body.token).toBe("string");
      expect((body.token as string).length).toBeGreaterThanOrEqual(40);
    },
  );

  it("creates a new user and token on each call", async () => {
    const first = await createToken();
    const second = await createToken();
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    const firstToken = (first.json() as { token: string }).token;
    const secondToken = (second.json() as { token: string }).token;
    expect(firstToken).not.toBe(secondToken);

    const firstMe = await me(firstToken);
    const secondMe = await me(secondToken);
    expect(firstMe.statusCode).toBe(200);
    expect(secondMe.statusCode).toBe(200);
    expect((firstMe.json() as { id: string }).id).not.toBe(
      (secondMe.json() as { id: string }).id,
    );
  });

  it("returns the sent profile from /api/me with sorted unique allergens", async () => {
    const profile = {
      diet: "eggetarian",
      allergens: ["soy", "peanut", "dairy", "peanut"],
      city: "Mumbai",
      budget: 1200,
    };
    const created = await createToken(profile);
    expect(created.statusCode).toBe(200);
    const token = (created.json() as { token: string }).token;

    const response = await me(token);
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(body).toEqual({
      id: expect.any(String),
      diet: "eggetarian",
      allergens: ["dairy", "peanut", "soy"],
      city: "Mumbai",
      budget: 1200,
    });
    expect(body).not.toHaveProperty("token");
    expect(body).not.toHaveProperty("token_hash");
  });

  it.each([
    ["unknown diet", { ...baseProfile, diet: "vegan" }],
    ["unknown allergen", { ...baseProfile, allergens: ["mustard"] }],
    ["unknown city", { ...baseProfile, city: "Kolkata" }],
    ["budget 0", { ...baseProfile, budget: 0 }],
    ["budget 100001", { ...baseProfile, budget: 100001 }],
    ["budget as string", { ...baseProfile, budget: "500" }],
    ["missing field", { diet: "veg", allergens: [], city: "Pune" }],
    ["extra field", { ...baseProfile, extra: "nope" }],
  ])("rejects invalid request: %s", async (_name, payload) => {
    const response = await createToken(payload as Record<string, unknown>);
    expect(response.statusCode).toBe(400);
    const body = response.json() as { error?: unknown };
    expect(body).toHaveProperty("error");
    expect(typeof body.error).toBe("string");
    expect((body.error as string).includes(":")).toBe(true);
  });

  it("returns 401 for missing or bogus bearer tokens", async () => {
    const missing = await me();
    expect(missing.statusCode).toBe(401);
    expect(missing.json()).toEqual({ error: "unauthorized" });

    const bogus = await me("this-token-does-not-exist");
    expect(bogus.statusCode).toBe(401);
    expect(bogus.json()).toEqual({ error: "unauthorized" });
  });

  it("stores only the token hash, never the raw token", async () => {
    const created = await createToken();
    const token = (created.json() as { token: string }).token;
    const rows = db.prepare("SELECT token_hash FROM tokens").all() as {
      token_hash: string;
    }[];
    expect(rows.length).toBe(1);
    expect(rows.some((row) => row.token_hash === token)).toBe(false);
    expect(rows.some((row) => row.token_hash === hashToken(token))).toBe(true);
  });

  it("keeps the health check returning ok", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });
});
