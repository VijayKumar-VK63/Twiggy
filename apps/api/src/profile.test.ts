import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { CITY_CENTRES } from "./cities.js";
import {
  EVAL_TOKEN_PATH,
  PROFILE_PATH,
  SIGNUP_PATH,
} from "./contract.js";
import { openDb } from "./db.js";

const baseSignup = {
  email: "profile@example.com",
  password: "password123",
  address: "12 MG Road, Pune",
  city: "Pune",
  diet: "veg",
  allergens: ["peanut", "dairy", "peanut"],
  budget: 600,
};

describe("profile routes", () => {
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

  const signup = (overrides: Record<string, unknown> = {}) =>
    app.inject({
      method: "POST",
      url: SIGNUP_PATH,
      payload: { ...baseSignup, ...overrides },
    });

  const getProfile = (token?: string) =>
    app.inject({
      method: "GET",
      url: PROFILE_PATH,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  const putProfile = (token: string | undefined, payload: unknown) =>
    app.inject({
      method: "PUT",
      url: PROFILE_PATH,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload: payload as Record<string, unknown>,
    });

  async function createAccount(overrides: Record<string, unknown> = {}) {
    const response = await signup(overrides);
    expect(response.statusCode).toBe(201);
    return (response.json() as { token: string }).token;
  }

  it("GET /api/profile returns the signup data without password hash or token", async () => {
    const raw = await signup();
    const token = (raw.json() as { token: string }).token;
    const response = await getProfile(token);
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(Object.keys(body)).toEqual([
      "id",
      "email",
      "address",
      "city",
      "diet",
      "allergens",
      "budget",
      "lat",
      "lng",
    ]);
    expect(body).toEqual({
      id: expect.any(String),
      email: "profile@example.com",
      address: "12 MG Road, Pune",
      city: "Pune",
      diet: "veg",
      allergens: ["dairy", "peanut"],
      budget: 600,
      lat: CITY_CENTRES.Pune.lat,
      lng: CITY_CENTRES.Pune.lng,
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("password_hash");
    expect(serialized).not.toContain(token);
  });

  it("PUT /api/profile with city Mumbai changes city and city-centre coordinates", async () => {
    const token = await createAccount();
    const response = await putProfile(token, { city: "Mumbai" });
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(body.city).toBe("Mumbai");
    expect(body.lat).toBe(CITY_CENTRES.Mumbai.lat);
    expect(body.lng).toBe(CITY_CENTRES.Mumbai.lng);
    expect(body.email).toBe("profile@example.com");
    expect(body.address).toBe("12 MG Road, Pune");

    const again = await getProfile(token);
    expect(again.json()).toEqual(body);
  });

  it("PUT /api/profile with an empty body returns 400", async () => {
    const token = await createAccount();
    const response = await putProfile(token, {});
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: "body: must include at least one field",
    });
  });

  it("PUT /api/profile with an extra field returns 400", async () => {
    const token = await createAccount();
    const response = await putProfile(token, {
      city: "Mumbai",
      email: "other@example.com",
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "email: is not allowed" });
  });

  it("PUT /api/profile without a token returns 401", async () => {
    const response = await putProfile(undefined, { city: "Mumbai" });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "unauthorized" });
  });

  it("GET /api/profile without a token returns 401", async () => {
    const response = await getProfile();
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: "unauthorized" });
  });

  it("returns only each user's own profile", async () => {
    const firstToken = await createAccount({
      email: "first@example.com",
      address: "1 First Street, Pune",
      city: "Pune",
    });
    const secondToken = await createAccount({
      email: "second@example.com",
      address: "2 Second Street, Mumbai",
      city: "Mumbai",
      diet: "nonveg",
      budget: 900,
    });

    const first = (await getProfile(firstToken)).json() as Record<
      string,
      unknown
    >;
    const second = (await getProfile(secondToken)).json() as Record<
      string,
      unknown
    >;
    expect(first.id).not.toBe(second.id);
    expect(first.email).toBe("first@example.com");
    expect(second.email).toBe("second@example.com");
    expect(first.city).toBe("Pune");
    expect(second.city).toBe("Mumbai");

    const updated = await putProfile(firstToken, { address: "99 Updated Road" });
    expect(updated.statusCode).toBe(200);
    const secondAfter = (await getProfile(secondToken)).json() as Record<
      string,
      unknown
    >;
    expect(secondAfter.address).toBe("2 Second Street, Mumbai");
  });

  it("lets eval-token and signup users coexist without interfering", async () => {
    const evalResponse = await app.inject({
      method: "POST",
      url: EVAL_TOKEN_PATH,
      payload: {
        diet: "jain",
        allergens: [],
        city: "Hyderabad",
        budget: 800,
      },
    });
    expect(evalResponse.statusCode).toBe(200);
    const evalToken = (evalResponse.json() as { token: string }).token;
    const signupToken = await createAccount({
      email: "coexist@example.com",
    });

    const evalProfile = await getProfile(evalToken);
    expect(evalProfile.statusCode).toBe(200);
    const evalBody = evalProfile.json() as Record<string, unknown>;
    expect(evalBody.email).toBeNull();
    expect(evalBody.address).toBeNull();
    expect(evalBody.diet).toBe("jain");
    expect(evalBody.city).toBe("Hyderabad");

    const signupProfile = await getProfile(signupToken);
    expect(signupProfile.statusCode).toBe(200);
    expect((signupProfile.json() as { email: string }).email).toBe(
      "coexist@example.com",
    );

    const me = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { authorization: `Bearer ${evalToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      diet: "jain",
      city: "Hyderabad",
      budget: 800,
    });
  });
});
