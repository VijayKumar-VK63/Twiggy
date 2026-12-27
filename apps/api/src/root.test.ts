import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { openDb } from "./db.js";

describe("root and health routes", () => {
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

  it("redirects GET / to /genie", async () => {
    const response = await app.inject({ method: "GET", url: "/" });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe("/genie");
  });

  it("keeps GET /health healthy", async () => {
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });

  it("serves the Genie page at GET /genie", async () => {
    const response = await app.inject({ method: "GET", url: "/genie" });

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
  });

  it("serves direct application routes for browser refresh and deep links", async () => {
    for (const path of [
      "/login",
      "/signup",
      "/guest",
      "/app/discover",
      "/app/genie/conversation-123",
      "/app/restaurants/restaurant-123",
      "/app/cart",
      "/app/orders/order-123",
      "/app/profile",
    ]) {
      const response = await app.inject({ method: "GET", url: path });
      expect(response.statusCode, path).toBe(200);
      expect(response.headers["content-type"], path).toContain("text/html");
    }
  });
});
