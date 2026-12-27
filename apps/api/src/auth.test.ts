import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { CITY_CENTRES } from "./cities.js";
import { LOGIN_PATH, LOGOUT_PATH, PROFILE_PATH, SIGNUP_PATH } from "./contract.js";
import { openDb } from "./db.js";
import { verifyPassword } from "./password.js";

const baseSignup = {
  email: "user@example.com",
  password: "password123",
  address: "12 MG Road, Pune",
  city: "Pune",
  diet: "veg",
  allergens: ["peanut"],
  budget: 600,
};

describe("auth routes", () => {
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

  const signup = (body: Record<string, unknown> = baseSignup) =>
    app.inject({ method: "POST", url: SIGNUP_PATH, payload: body });

  const login = (body: Record<string, unknown>) =>
    app.inject({ method: "POST", url: LOGIN_PATH, payload: body });

  const getProfile = (token: string) =>
    app.inject({
      method: "GET",
      url: PROFILE_PATH,
      headers: { authorization: `Bearer ${token}` },
    });

  it("signs up with 201, returns only a token, and the token works on GET /api/profile", async () => {
    const response = await signup();
    expect(response.statusCode).toBe(201);
    const body = response.json() as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["token"]);
    expect(typeof body.token).toBe("string");
    expect((body.token as string).length).toBeGreaterThanOrEqual(40);

    const profile = await getProfile(body.token as string);
    expect(profile.statusCode).toBe(200);
    expect((profile.json() as { email: string }).email).toBe(
      "user@example.com",
    );
  });

  it("stores lat and lng matching CITY_CENTRES for the chosen city", async () => {
    const response = await signup({ ...baseSignup, city: "Mumbai" });
    expect(response.statusCode).toBe(201);
    const row = db
      .prepare("SELECT city, lat, lng FROM users WHERE email = ?")
      .get("user@example.com") as { city: string; lat: number; lng: number };
    expect(row.city).toBe("Mumbai");
    expect(row.lat).toBe(CITY_CENTRES.Mumbai.lat);
    expect(row.lng).toBe(CITY_CENTRES.Mumbai.lng);
  });

  it("rejects duplicate email in different case with 409", async () => {
    const first = await signup();
    expect(first.statusCode).toBe(201);
    const second = await signup({
      ...baseSignup,
      email: "USER@EXAMPLE.COM",
    });
    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual({ error: "email already registered" });
  });

  it("rejects a 7-character password with 400", async () => {
    const response = await signup({ ...baseSignup, password: "1234567" });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: "password: must be at least 8 characters",
    });
  });

  it("rejects a missing field with 400", async () => {
    const { address: _address, ...withoutAddress } = baseSignup;
    const response = await signup(withoutAddress);
    expect(response.statusCode).toBe(400);
    expect((response.json() as { error: string }).error).toContain("address:");
  });

  it("rejects an extra field with 400", async () => {
    const response = await signup({ ...baseSignup, extra: "nope" });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "extra: is not allowed" });
  });

  it("logs in with the right password and returns only a token", async () => {
    await signup();
    const response = await login({
      email: "user@example.com",
      password: "password123",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["token"]);
    expect((body.token as string).length).toBeGreaterThanOrEqual(40);

    const profile = await getProfile(body.token as string);
    expect(profile.statusCode).toBe(200);
    expect((profile.json() as { email: string }).email).toBe(
      "user@example.com",
    );
  });

  it("returns the identical 401 body for wrong password and unknown email", async () => {
    await signup();
    const wrongPassword = await login({
      email: "user@example.com",
      password: "wrong-password",
    });
    const unknownEmail = await login({
      email: "nobody@example.com",
      password: "password123",
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual({ error: "invalid credentials" });
    expect(unknownEmail.json()).toEqual(wrongPassword.json());
  });

  it("does not allow an eval-token user to log in, even with an empty password", async () => {
    const evalResponse = await app.inject({
      method: "POST",
      url: "/api/eval/token",
      payload: {
        diet: "veg",
        allergens: [],
        city: "Pune",
        budget: 500,
      },
    });
    expect(evalResponse.statusCode).toBe(200);
    const evalRow = db
      .prepare("SELECT id, email, password_hash FROM users")
      .get() as { id: string; email: string | null; password_hash: string | null };
    expect(evalRow.email).toBeNull();
    expect(evalRow.password_hash).toBeNull();

    db.prepare("UPDATE users SET email = ? WHERE id = ?").run(
      "eval@example.com",
      evalRow.id,
    );

    const emptyPassword = await login({
      email: "eval@example.com",
      password: "",
    });
    const nonEmptyPassword = await login({
      email: "eval@example.com",
      password: "anything-123",
    });
    expect(emptyPassword.statusCode).toBe(401);
    expect(nonEmptyPassword.statusCode).toBe(401);
    expect(emptyPassword.json()).toEqual({ error: "invalid credentials" });
    expect(nonEmptyPassword.json()).toEqual(emptyPassword.json());
  });

  it("revokes only the current token on logout", async () => {
    const first = await signup();
    const firstToken = (first.json() as { token: string }).token;
    const secondLogin = await login({
      email: baseSignup.email,
      password: baseSignup.password,
    });
    const secondToken = (secondLogin.json() as { token: string }).token;

    const unauthorized = await app.inject({ method: "POST", url: LOGOUT_PATH });
    expect(unauthorized.statusCode).toBe(401);

    const logout = await app.inject({
      method: "POST",
      url: LOGOUT_PATH,
      headers: { authorization: `Bearer ${firstToken}` },
    });
    expect(logout.statusCode).toBe(204);
    expect((await getProfile(firstToken)).statusCode).toBe(401);
    expect((await getProfile(secondToken)).statusCode).toBe(200);

    const replay = await app.inject({
      method: "POST",
      url: LOGOUT_PATH,
      headers: { authorization: `Bearer ${firstToken}` },
    });
    expect(replay.statusCode).toBe(401);
  });

  it("never stores the plain password and stores a verifiable scrypt hash", async () => {
    const password = "password123";
    await signup({ ...baseSignup, password });
    const row = db.prepare("SELECT * FROM users").get() as Record<
      string,
      unknown
    >;
    expect(Object.values(row)).not.toContain(password);
    expect(String(row.password_hash).startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword(password, row.password_hash as string)).toBe(
      true,
    );
    expect(
      await verifyPassword("wrong-password", row.password_hash as string),
    ).toBe(false);
    expect(await verifyPassword(password, null)).toBe(false);
    expect(await verifyPassword(password, "not-a-hash")).toBe(false);
  });
});
