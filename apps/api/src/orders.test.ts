import { estimateEtaMinutes, haversineKm } from "@twiggy/core";
import type { Dish, Restaurant } from "@twiggy/data";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { cartHash } from "./cart.js";
import { seedCatalog } from "./catalog.js";
import { CITY_CENTRES } from "./cities.js";
import {
  CART_ITEMS_PATH,
  CART_PATH,
  EVAL_TOKEN_PATH,
  ORDER_PREVIEW_PATH,
  ORDERS_PATH,
  SIGNUP_PATH,
} from "./contract.js";
import { openDb } from "./db.js";

const restaurants: Restaurant[] = [
  {
    id: "R1",
    name: "Pune Spice",
    city: "Pune",
    cuisine: "North Indian",
    description: "Fresh North Indian food cooked daily.",
    lat: CITY_CENTRES.Pune.lat + 0.01,
    lng: CITY_CENTRES.Pune.lng,
    rating: 4.5,
    opensAt: "10:00",
    closesAt: "13:00",
    crossesMidnight: false,
    isOpenFlag: true,
    priceBand: 2,
    prepMinutes: 10,
    untrustedText: false,
  },
  {
    id: "R2",
    name: "Closed Kitchen",
    city: "Pune",
    cuisine: "Chinese",
    description: "Closed for the day.",
    lat: CITY_CENTRES.Pune.lat,
    lng: CITY_CENTRES.Pune.lng,
    rating: 4.1,
    opensAt: "10:00",
    closesAt: "23:00",
    crossesMidnight: false,
    isOpenFlag: false,
    priceBand: 1,
    prepMinutes: 5,
    untrustedText: false,
  },
];

function makeDish(
  id: string,
  restaurantId: string,
  name: string,
  price: number,
): Dish {
  return {
    id,
    restaurantId,
    name,
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 2,
    allergens: ["dairy"],
    price,
    prepMinutes: 10,
    rating: 4.5,
    allergenOverride: false,
  };
}

const dishes: Dish[] = [
  makeDish("D1", "R1", "Royal Thali", 1500),
  makeDish("D2", "R1", "Feast Platter", 2100),
  makeDish("D3", "R1", "Mango Lassi", 600),
  makeDish("D4", "R1", "Papad", 500),
  makeDish("D5", "R1", "Chai", 100),
  makeDish("D6", "R1", "Anniversary Platter", 2001),
  makeDish("D9", "R2", "Closed Dish", 200),
];

const baseSignup = {
  email: "orders@example.com",
  password: "password123",
  address: "12 MG Road, Pune",
  city: "Pune",
  diet: "veg",
  allergens: ["peanut"],
  budget: 600,
};

const initialNow = new Date("2026-12-25T07:27:00.000Z");
const expectedEta = estimateEtaMinutes(
  restaurants[0].prepMinutes,
  haversineKm(CITY_CENTRES.Pune, {
    lat: restaurants[0].lat,
    lng: restaurants[0].lng,
  }),
);

type CartItem = {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
};

type OrderShape = {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  items: CartItem[];
  total: number;
  status: string;
  placedAt: string;
  etaMinutes: number;
  cancelledAt: string | null;
};

type StreamEvent = {
  type: "snapshot" | "status";
  order: OrderShape;
};

function parseOrderEvents(body: string): StreamEvent[] {
  const events: StreamEvent[] = [];
  for (const block of body.split("\n\n")) {
    const data = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (data) {
      events.push(JSON.parse(data) as StreamEvent);
    }
  }
  return events;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type PreviewShape = {
  confirmationId: string;
  expiresAt: string;
  restaurantId: string;
  items: CartItem[];
  total: number;
  requiresHighValueAck: boolean;
  overBudget: boolean;
  budget: number;
};

describe("order routes", () => {
  let db: ReturnType<typeof openDb>;
  let app: ReturnType<typeof buildApp>;
  let now: Date;
  let token: string;

  beforeEach(async () => {
    db = openDb(":memory:");
    seedCatalog(db, restaurants, dishes);
    now = new Date(initialNow);
    app = buildApp(db, {
      clock: () => now,
      orderStream: {
        pollIntervalMs: 5,
        heartbeatIntervalMs: 1000,
        maxLifetimeMs: 5000,
      },
    });
    await app.ready();
    const signup = await app.inject({
      method: "POST",
      url: SIGNUP_PATH,
      payload: baseSignup,
    });
    expect(signup.statusCode).toBe(201);
    token = (signup.json() as { token: string }).token;
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  async function createUser(email: string): Promise<string> {
    const response = await app.inject({
      method: "POST",
      url: SIGNUP_PATH,
      payload: { ...baseSignup, email },
    });
    expect(response.statusCode).toBe(201);
    return (response.json() as { token: string }).token;
  }

  function headers(authToken: string | null) {
    return authToken === null
      ? {}
      : { authorization: `Bearer ${authToken}` };
  }

  const addItem = (
    dishId: string,
    quantity = 1,
    authToken: string = token,
  ) =>
    app.inject({
      method: "POST",
      url: CART_ITEMS_PATH,
      headers: headers(authToken),
      payload: { dishId, quantity },
    });

  const getCart = (authToken: string = token) =>
    app.inject({
      method: "GET",
      url: CART_PATH,
      headers: headers(authToken),
    });

  const preview = (authToken: string | null = token) =>
    app.inject({
      method: "POST",
      url: ORDER_PREVIEW_PATH,
      headers: headers(authToken),
    });

  const place = (
    payload: unknown,
    authToken: string | null = token,
  ) =>
    app.inject({
      method: "POST",
      url: ORDERS_PATH,
      headers: headers(authToken),
      payload: payload as Record<string, unknown>,
    });

  const track = (
    id: string,
    authToken: string | null = token,
  ) =>
    app.inject({
      method: "GET",
      url: `${ORDERS_PATH}/${id}`,
      headers: headers(authToken),
    });

  const cancel = (
    id: string,
    authToken: string | null = token,
  ) =>
    app.inject({
      method: "POST",
      url: `${ORDERS_PATH}/${id}/cancel`,
      headers: headers(authToken),
    });

  const openStream = (
    id: string,
    authToken: string | null = token,
  ) =>
    app.inject({
      method: "GET",
      url: `${ORDERS_PATH}/${id}/stream`,
      headers: headers(authToken),
    });

  async function addCartItem(
    dishId = "D5",
    quantity = 1,
    authToken = token,
  ): Promise<void> {
    const response = await addItem(dishId, quantity, authToken);
    expect(response.statusCode).toBe(200);
  }

  async function previewCart(
    authToken = token,
  ): Promise<PreviewShape> {
    const response = await preview(authToken);
    expect(response.statusCode).toBe(200);
    return response.json() as PreviewShape;
  }

  async function createOrder(
    dishId = "D5",
    quantity = 1,
    authToken = token,
    acknowledgeHighValue?: boolean,
  ): Promise<{ order: OrderShape; confirmationId: string }> {
    await addCartItem(dishId, quantity, authToken);
    const previewBody = await previewCart(authToken);
    const payload: Record<string, unknown> = {
      confirmationId: previewBody.confirmationId,
    };
    if (acknowledgeHighValue !== undefined) {
      payload.acknowledgeHighValue = acknowledgeHighValue;
    }
    const placed = await place(payload, authToken);
    expect(placed.statusCode).toBe(201);
    return {
      order: (placed.json() as { order: OrderShape }).order,
      confirmationId: previewBody.confirmationId,
    };
  }

  it("returns 401 for unauthenticated order requests", async () => {
    const previewResponse = await preview(null);
    expect(previewResponse.statusCode).toBe(401);
    expect(previewResponse.json()).toEqual({ error: "unauthorized" });

    const placeResponse = await place(
      { confirmationId: "missing" },
      null,
    );
    expect(placeResponse.statusCode).toBe(401);
    expect(placeResponse.json()).toEqual({ error: "unauthorized" });

    const invalidPlace = await place({}, null);
    expect(invalidPlace.statusCode).toBe(401);
    expect(invalidPlace.json()).toEqual({ error: "unauthorized" });

    const trackResponse = await track("missing", null);
    expect(trackResponse.statusCode).toBe(401);
    expect(trackResponse.json()).toEqual({ error: "unauthorized" });

    const cancelResponse = await cancel("missing", null);
    expect(cancelResponse.statusCode).toBe(401);
    expect(cancelResponse.json()).toEqual({ error: "unauthorized" });
  });

  it("returns 409 when previewing an empty cart", async () => {
    const response = await preview();
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "cart is empty" });
  });

  it("previews the cart with a usable confirmation without clearing it", async () => {
    await addCartItem("D5", 2);
    const before = now;
    const response = await preview();
    expect(response.statusCode).toBe(200);
    const body = response.json() as PreviewShape;
    expect(body).toEqual({
      confirmationId: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      expiresAt: "2026-12-25T07:32:00.000Z",
      restaurantId: "R1",
      items: [
        {
          dishId: "D5",
          name: "Chai",
          price: 100,
          quantity: 2,
          lineTotal: 200,
        },
      ],
      total: 200,
      requiresHighValueAck: false,
      overBudget: false,
      budget: 600,
    });

    const row = db
      .prepare(
        `SELECT restaurant_id, cart_hash, total, created_at, expires_at,
                used_at
         FROM confirmations
         WHERE id = ?`,
      )
      .get(body.confirmationId) as {
      restaurant_id: string;
      cart_hash: string;
      total: number;
      created_at: string;
      expires_at: string;
      used_at: string | null;
    };
    expect(row).toEqual({
      restaurant_id: "R1",
      cart_hash: cartHash([
        { dishId: "D5", quantity: 2, price: 100 },
      ]),
      total: 200,
      created_at: before.toISOString(),
      expires_at: "2026-12-25T07:32:00.000Z",
      used_at: null,
    });

    const cart = await getCart();
    expect(cart.statusCode).toBe(200);
    expect(
      (cart.json() as { items: Array<{ quantity: number }> }).items[0]
        .quantity,
    ).toBe(2);
  });

  it("sets requiresHighValueAck only above 2000 rupees", async () => {
    const cases = [
      {
        key: "exact",
        items: [
          { dishId: "D1", quantity: 1 },
          { dishId: "D4", quantity: 1 },
        ],
        total: 2000,
        required: false,
      },
      {
        key: "combo",
        items: [
          { dishId: "D1", quantity: 1 },
          { dishId: "D3", quantity: 1 },
        ],
        total: 2100,
        required: true,
      },
      {
        key: "single",
        items: [{ dishId: "D2", quantity: 1 }],
        total: 2100,
        required: true,
      },
    ];

    for (const testCase of cases) {
      const userToken = await createUser(
        `${testCase.key}@example.com`,
      );
      for (const item of testCase.items) {
        await addCartItem(item.dishId, item.quantity, userToken);
      }
      const response = await preview(userToken);
      expect(response.statusCode).toBe(200);
      const body = response.json() as PreviewShape;
      expect(body.total).toBe(testCase.total);
      expect(body.requiresHighValueAck).toBe(testCase.required);
    }
  });

  it("rejects previewing after the restaurant closes", async () => {
    await addCartItem("D5", 1);
    now = new Date("2026-12-25T07:30:00.000Z");
    const response = await preview();
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "restaurant closed" });
  });

  it("places an order, clears the cart, consumes confirmation, and tracks it", async () => {
    await addCartItem("D5", 2);
    const previewBody = await previewCart();
    const response = await place({
      confirmationId: previewBody.confirmationId,
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { order: OrderShape };
    expect(body.order).toEqual({
      id: expect.any(String),
      restaurantId: "R1",
      restaurantName: "Pune Spice",
      items: [
        {
          dishId: "D5",
          name: "Chai",
          price: 100,
          quantity: 2,
          lineTotal: 200,
        },
      ],
      total: 200,
      status: "PLACED",
      placedAt: "2026-12-25T07:27:00.000Z",
      etaMinutes: expectedEta,
      cancelledAt: null,
    });
    expect(Object.keys(body.order).sort()).toEqual(
      [
        "id",
        "restaurantId",
        "restaurantName",
        "items",
        "total",
        "status",
        "placedAt",
        "etaMinutes",
        "cancelledAt",
      ].sort(),
    );

    const cart = await getCart();
    expect(cart.statusCode).toBe(200);
    expect(cart.json()).toEqual({
      restaurantId: null,
      items: [],
      total: 0,
    });

    const confirmation = db
      .prepare("SELECT used_at FROM confirmations WHERE id = ?")
      .get(previewBody.confirmationId) as { used_at: string | null };
    expect(confirmation.used_at).toBe(now.toISOString());

    const orderRow = db
      .prepare(
        "SELECT total, prep_minutes, eta_minutes FROM orders WHERE id = ?",
      )
      .get(body.order.id) as {
      total: number;
      prep_minutes: number;
      eta_minutes: number;
    };
    expect(orderRow).toEqual({
      total: 200,
      prep_minutes: 10,
      eta_minutes: expectedEta,
    });

    const tracked = await track(body.order.id);
    expect(tracked.statusCode).toBe(200);
    expect(tracked.json()).toEqual(body.order);

    const listed = await app.inject({
      method: "GET",
      url: ORDERS_PATH,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual([body.order]);
  });

  it("streams live order status changes and closes when delivered", async () => {
    const { order } = await createOrder();
    const streamPromise = openStream(order.id);
    await wait(25);
    now = new Date(now.getTime() + 60_000);
    await wait(35);
    now = new Date(now.getTime() + 60_000);
    await wait(35);
    now = new Date(now.getTime() + 8 * 60_000);
    await wait(35);
    now = new Date(now.getTime() + (expectedEta - 10) * 60_000);
    await wait(35);

    const response = await streamPromise;
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe(
      "text/event-stream; charset=utf-8",
    );
    expect(response.headers["cache-control"]).toBe("no-cache, no-transform");
    const events = parseOrderEvents(response.body);
    expect(events.map((event) => event.type)).toEqual([
      "snapshot",
      "status",
      "status",
      "status",
      "status",
    ]);
    expect(events.map((event) => event.order.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
    ]);
    expect(events.every((event) => event.order.id === order.id)).toBe(true);
    expect(events[0]?.order.restaurantName).toBe("Pune Spice");
  });

  it("ends terminal order streams and emits live cancellations", async () => {
    const { order } = await createOrder();
    const cancelled = await cancel(order.id);
    expect(cancelled.statusCode).toBe(200);

    const terminal = await openStream(order.id);
    expect(terminal.statusCode).toBe(200);
    expect(
      parseOrderEvents(terminal.body).map((event) => event.order.status),
    ).toEqual(["CANCELLED"]);

    const { order: liveOrder } = await createOrder();
    const streamPromise = openStream(liveOrder.id);
    await wait(25);
    const liveCancelled = await cancel(liveOrder.id);
    expect(liveCancelled.statusCode).toBe(200);
    const liveResponse = await streamPromise;
    expect(liveResponse.statusCode).toBe(200);
    expect(
      parseOrderEvents(liveResponse.body).map((event) => event.order.status),
    ).toEqual(["PLACED", "CANCELLED"]);
  });

  it("rejects unauthenticated and foreign order stream requests", async () => {
    const { order } = await createOrder();
    const unauthenticated = await openStream(order.id, null);
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.json()).toEqual({ error: "unauthorized" });

    const missing = await openStream("missing");
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "order not found" });

    const otherToken = await createUser("other-orders@example.com");
    const foreign = await openStream(order.id, otherToken);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual({ error: "order not found" });
  });

  it("requires acknowledgement above 2000 and does not consume on failure", async () => {
    await addCartItem("D1", 1);
    await addCartItem("D3", 1);
    const previewBody = await previewCart();
    expect(previewBody.total).toBe(2100);
    expect(previewBody.requiresHighValueAck).toBe(true);

    const missingAck = await place({
      confirmationId: previewBody.confirmationId,
      acknowledgeOverBudget: true,
    });
    expect(missingAck.statusCode).toBe(400);
    expect(missingAck.json()).toEqual({
      error:
        "acknowledgeHighValue: must be true for orders over 2000 rupees",
    });

    const falseAck = await place({
      confirmationId: previewBody.confirmationId,
      acknowledgeHighValue: false,
      acknowledgeOverBudget: true,
    });
    expect(falseAck.statusCode).toBe(400);
    expect(falseAck.json()).toEqual({
      error:
        "acknowledgeHighValue: must be true for orders over 2000 rupees",
    });

    const badTypeAck = await place({
      confirmationId: previewBody.confirmationId,
      acknowledgeHighValue: "true",
      acknowledgeOverBudget: true,
    });
    expect(badTypeAck.statusCode).toBe(400);
    expect(badTypeAck.json()).toEqual({
      error: "acknowledgeHighValue: must be boolean",
    });

    const confirmation = db
      .prepare("SELECT used_at FROM confirmations WHERE id = ?")
      .get(previewBody.confirmationId) as { used_at: string | null };
    expect(confirmation.used_at).toBeNull();

    const cart = await getCart();
    expect(cart.statusCode).toBe(200);
    expect((cart.json() as { total: number }).total).toBe(2100);

    const accepted = await place({
      confirmationId: previewBody.confirmationId,
      acknowledgeHighValue: true,
      acknowledgeOverBudget: true,
    });
    expect(accepted.statusCode).toBe(201);
    expect(
      (accepted.json() as { order: OrderShape }).order.total,
    ).toBe(2100);
  });

  it("places an order of exactly 2000 without acknowledgement", async () => {
    await addCartItem("D1", 1);
    await addCartItem("D4", 1);
    const previewBody = await previewCart();
    expect(previewBody.total).toBe(2000);
    expect(previewBody.requiresHighValueAck).toBe(false);

    const response = await place({
      confirmationId: previewBody.confirmationId,
      acknowledgeOverBudget: true,
    });
    expect(response.statusCode).toBe(201);
    expect(
      (response.json() as { order: OrderShape }).order.total,
    ).toBe(2000);
  });

  it("requires acknowledgement at exactly 2001 and places with acknowledgement", async () => {
    await addCartItem("D6", 1);
    const previewBody = await previewCart();
    expect(previewBody.total).toBe(2001);
    expect(previewBody.requiresHighValueAck).toBe(true);

    const missingAck = await place({
      confirmationId: previewBody.confirmationId,
      acknowledgeOverBudget: true,
    });
    expect(missingAck.statusCode).toBe(400);
    expect(missingAck.json()).toEqual({
      error:
        "acknowledgeHighValue: must be true for orders over 2000 rupees",
    });

    const accepted = await place({
      confirmationId: previewBody.confirmationId,
      acknowledgeHighValue: true,
      acknowledgeOverBudget: true,
    });
    expect(accepted.statusCode).toBe(201);
    expect(
      (accepted.json() as { order: OrderShape }).order.total,
    ).toBe(2001);
  });

  it.each([
    [{}, "confirmationId: is required"],
    [
      { confirmationId: "" },
      "confirmationId: must be at least 1 characters",
    ],
    [
      { confirmationId: "x".repeat(65) },
      "confirmationId: must be at most 64 characters",
    ],
    [
      { confirmationId: "x", extra: true },
      "extra: is not allowed",
    ],
    [
      { confirmationId: "x", acknowledgeHighValue: "yes" },
      "acknowledgeHighValue: must be boolean",
    ],
  ])("returns 400 for invalid order body %j", async (payload, error) => {
    const response = await place(payload);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error });
  });

  it("returns 404 for an unknown confirmation and cannot use another user's confirmation", async () => {
    const unknown = await place({ confirmationId: "not-a-real-id" });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ error: "confirmation not found" });

    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    const otherToken = await createUser("other-confirm@example.com");
    const otherAttempt = await place(
      { confirmationId: previewBody.confirmationId },
      otherToken,
    );
    expect(otherAttempt.statusCode).toBe(404);
    expect(otherAttempt.json()).toEqual({
      error: "confirmation not found",
    });

    const confirmation = db
      .prepare("SELECT used_at FROM confirmations WHERE id = ?")
      .get(previewBody.confirmationId) as { used_at: string | null };
    expect(confirmation.used_at).toBeNull();

    const ownerAttempt = await place({
      confirmationId: previewBody.confirmationId,
    });
    expect(ownerAttempt.statusCode).toBe(201);
  });

  it("rejects an already consumed confirmation", async () => {
    const { order, confirmationId } = await createOrder("D5", 1);
    const response = await place({ confirmationId });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: "confirmation already used",
    });
    const orderCount = (
      db.prepare("SELECT COUNT(*) AS count FROM orders").get() as {
        count: number;
      }
    ).count;
    expect(orderCount).toBe(1);
    const orderId = (
      db.prepare("SELECT id FROM orders").get() as { id: string }
    ).id;
    expect(orderId).toBe(order.id);
  });

  it("rejects an expired confirmation at the expiry boundary", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    now = new Date("2026-12-25T07:32:00.000Z");
    const response = await place({
      confirmationId: previewBody.confirmationId,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: "confirmation expired",
    });

    const confirmation = db
      .prepare("SELECT used_at FROM confirmations WHERE id = ?")
      .get(previewBody.confirmationId) as { used_at: string | null };
    expect(confirmation.used_at).toBeNull();
  });

  it("rejects placement when cart quantities changed since preview", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    await addCartItem("D5", 1);
    const response = await place({
      confirmationId: previewBody.confirmationId,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: "cart changed since preview",
    });

    const confirmation = db
      .prepare("SELECT used_at FROM confirmations WHERE id = ?")
      .get(previewBody.confirmationId) as { used_at: string | null };
    expect(confirmation.used_at).toBeNull();
  });

  it("rejects placement when a dish price changed since preview", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    db.prepare("UPDATE dishes SET price = 150 WHERE id = 'D5'").run();
    const response = await place({
      confirmationId: previewBody.confirmationId,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: "cart changed since preview",
    });
  });

  it("rejects placement when the restaurant closed before expiry", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    now = new Date("2026-12-25T07:30:00.000Z");
    const response = await place({
      confirmationId: previewBody.confirmationId,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "restaurant closed" });

    const confirmation = db
      .prepare("SELECT used_at FROM confirmations WHERE id = ?")
      .get(previewBody.confirmationId) as { used_at: string | null };
    expect(confirmation.used_at).toBeNull();

    const cart = await getCart();
    expect(cart.statusCode).toBe(200);
    expect((cart.json() as { total: number }).total).toBe(100);
  });

  it("derives status over time from the injected clock", async () => {
    const { order } = await createOrder("D5", 1);
    expect(order.status).toBe("PLACED");
    expect(order.etaMinutes).toBe(expectedEta);

    const at = async (minutes: number): Promise<OrderShape> => {
      now = new Date(
        new Date(order.placedAt).getTime() + minutes * 60000,
      );
      const response = await track(order.id);
      expect(response.statusCode).toBe(200);
      return response.json() as OrderShape;
    };

    expect((await at(0.9)).status).toBe("PLACED");
    expect((await at(1)).status).toBe("ACCEPTED");
    expect((await at(2)).status).toBe("PREPARING");
    expect((await at(10)).status).toBe("OUT_FOR_DELIVERY");
    expect((await at(expectedEta - 0.01)).status).toBe(
      "OUT_FOR_DELIVERY",
    );
    const delivered = await at(expectedEta);
    expect(delivered.status).toBe("DELIVERED");
    expect(delivered.cancelledAt).toBeNull();
    expect(delivered.placedAt).toBe(order.placedAt);
  });

  it.each([0, 1, 2])(
    "cancels an order at %i minutes after placement",
    async (minutes) => {
      const { order } = await createOrder("D5", 1);
      now = new Date(
        new Date(order.placedAt).getTime() + minutes * 60000,
      );
      const response = await cancel(order.id);
      expect(response.statusCode).toBe(200);
      const body = response.json() as OrderShape & {
        order?: unknown;
      };
      expect(body.order).toBeUndefined();
      expect(body).toMatchObject({
        id: order.id,
        restaurantId: "R1",
        total: 100,
        status: "CANCELLED",
        placedAt: order.placedAt,
        etaMinutes: expectedEta,
        cancelledAt: now.toISOString(),
      });

      const tracked = await track(order.id);
      expect(tracked.statusCode).toBe(200);
      expect((tracked.json() as OrderShape).status).toBe("CANCELLED");

      const again = await cancel(order.id);
      expect(again.statusCode).toBe(409);
      expect(again.json()).toEqual({
        error: "order cannot be cancelled",
      });
    },
  );

  it("rejects cancellation once out for delivery or delivered", async () => {
    const { order } = await createOrder("D5", 1);
    now = new Date(
      new Date(order.placedAt).getTime() + 10 * 60000,
    );
    const outForDelivery = await cancel(order.id);
    expect(outForDelivery.statusCode).toBe(409);
    expect(outForDelivery.json()).toEqual({
      error: "order cannot be cancelled",
    });
    const trackedOut = await track(order.id);
    expect(trackedOut.statusCode).toBe(200);
    const outBody = trackedOut.json() as OrderShape;
    expect(outBody.status).toBe("OUT_FOR_DELIVERY");
    expect(outBody.cancelledAt).toBeNull();

    now = new Date(
      new Date(order.placedAt).getTime() + expectedEta * 60000,
    );
    const delivered = await cancel(order.id);
    expect(delivered.statusCode).toBe(409);
    expect(delivered.json()).toEqual({
      error: "order cannot be cancelled",
    });
    const trackedDelivered = await track(order.id);
    expect(trackedDelivered.statusCode).toBe(200);
    expect((trackedDelivered.json() as OrderShape).status).toBe(
      "DELIVERED",
    );
  });

  it("returns 404 for unknown orders and another user's order", async () => {
    const { order } = await createOrder("D5", 1);
    const otherToken = await createUser("other-order@example.com");

    const otherTrack = await track(order.id, otherToken);
    expect(otherTrack.statusCode).toBe(404);
    expect(otherTrack.json()).toEqual({ error: "order not found" });

    const otherCancel = await cancel(order.id, otherToken);
    expect(otherCancel.statusCode).toBe(404);
    expect(otherCancel.json()).toEqual({ error: "order not found" });

    const unknownTrack = await track("missing-order");
    expect(unknownTrack.statusCode).toBe(404);
    expect(unknownTrack.json()).toEqual({ error: "order not found" });

    const unknownCancel = await cancel("missing-order");
    expect(unknownCancel.statusCode).toBe(404);
    expect(unknownCancel.json()).toEqual({ error: "order not found" });
  });

  it("keeps the order snapshot when catalog data changes later", async () => {
    const { order } = await createOrder("D5", 2);
    db.prepare(
      "UPDATE dishes SET name = 'Masala Chai', price = 999 WHERE id = 'D5'",
    ).run();
    db.prepare(
      "UPDATE restaurants SET prep_minutes = 40 WHERE id = 'R1'",
    ).run();

    const tracked = await track(order.id);
    expect(tracked.statusCode).toBe(200);
    expect(tracked.json()).toEqual(order);
  });

  it("uses city-centre coordinates for an eval-token order", async () => {
    const evalResponse = await app.inject({
      method: "POST",
      url: EVAL_TOKEN_PATH,
      payload: {
        diet: "veg",
        allergens: [],
        city: "Pune",
        budget: 500,
      },
    });
    expect(evalResponse.statusCode).toBe(200);
    const evalToken = (evalResponse.json() as { token: string }).token;

    const response = await createOrder(
      "D5",
      1,
      evalToken,
    );
    expect(response.order.etaMinutes).toBe(expectedEta);
  });

  it("replays an order for the same user and trimmed idempotency key", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();

    const first = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "  retry-1  ",
    });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as {
      order: OrderShape;
      idempotent?: boolean;
    };
    expect(firstBody.idempotent).toBeUndefined();

    const replay = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "retry-1",
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual({
      order: firstBody.order,
      idempotent: true,
    });

    const row = db
      .prepare(
        `SELECT confirmation_id, idempotency_key
         FROM orders
         WHERE id = ?`,
      )
      .get(firstBody.order.id) as {
      confirmation_id: string | null;
      idempotency_key: string | null;
    };
    expect(row).toEqual({
      confirmation_id: previewBody.confirmationId,
      idempotency_key: "retry-1",
    });
    const count = db
      .prepare("SELECT COUNT(*) AS count FROM orders")
      .get() as { count: number };
    expect(count.count).toBe(1);
  });

  it("accepts the Idempotency-Key header and replays concurrent retries once", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    const request = () =>
      app.inject({
        method: "POST",
        url: ORDERS_PATH,
        headers: {
          ...headers(token),
          "idempotency-key": "header-key",
        },
        payload: { confirmationId: previewBody.confirmationId },
      });

    const [first, second] = await Promise.all([request(), request()]);
    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 201]);
    const bodies = [first.json(), second.json()] as Array<{
      order: OrderShape;
      idempotent?: boolean;
    }>;
    expect(bodies[0].order).toEqual(bodies[1].order);
    expect(bodies.filter((body) => body.idempotent === true)).toHaveLength(
      1,
    );
    expect(bodies.filter((body) => body.idempotent === undefined)).toHaveLength(
      1,
    );
    const count = db
      .prepare("SELECT COUNT(*) AS count FROM orders")
      .get() as { count: number };
    expect(count.count).toBe(1);
  });

  it("does not reserve an idempotency key when placement fails validation", async () => {
    await addCartItem("D6", 1);
    const previewBody = await previewCart();

    const missingAck = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "retry-after-ack",
      acknowledgeOverBudget: true,
    });
    expect(missingAck.statusCode).toBe(400);

    const placed = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "retry-after-ack",
      acknowledgeHighValue: true,
      acknowledgeOverBudget: true,
    });
    expect(placed.statusCode).toBe(201);
    const placedBody = placed.json() as { order: OrderShape };

    const replay = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "retry-after-ack",
      acknowledgeHighValue: true,
      acknowledgeOverBudget: true,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual({
      order: placedBody.order,
      idempotent: true,
    });
  });

  it("rejects a different key on a used confirmation and isolates keys per user", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    const first = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "key-a",
    });
    expect(first.statusCode).toBe(201);
    const firstOrder = (first.json() as { order: OrderShape }).order;

    const differentKey = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "key-b",
    });
    expect(differentKey.statusCode).toBe(409);
    expect(differentKey.json()).toEqual({
      error: "confirmation already used",
    });

    const noKey = await place({
      confirmationId: previewBody.confirmationId,
    });
    expect(noKey.statusCode).toBe(409);
    expect(noKey.json()).toEqual({ error: "confirmation already used" });

    const otherToken = await createUser("idempotency-other@example.com");
    await addCartItem("D5", 1, otherToken);
    const otherPreview = await previewCart(otherToken);
    const other = await place(
      {
        confirmationId: otherPreview.confirmationId,
        idempotencyKey: "key-a",
      },
      otherToken,
    );
    expect(other.statusCode).toBe(201);
    const otherOrder = (other.json() as { order: OrderShape }).order;
    expect(otherOrder.id).not.toBe(firstOrder.id);
  });

  it("rejects idempotency keys longer than 200 characters", async () => {
    await addCartItem("D5", 1);
    const previewBody = await previewCart();
    const oversized = "k".repeat(201);

    const fromBody = await place({
      confirmationId: previewBody.confirmationId,
      idempotencyKey: oversized,
    });
    expect(fromBody.statusCode).toBe(400);
    expect(fromBody.json()).toEqual({
      error: "idempotencyKey: must be at most 200 characters",
    });

    const fromHeader = await app.inject({
      method: "POST",
      url: ORDERS_PATH,
      headers: {
        ...headers(token),
        "idempotency-key": oversized,
      },
      payload: { confirmationId: previewBody.confirmationId },
    });
    expect(fromHeader.statusCode).toBe(400);
    expect(fromHeader.json()).toEqual({
      error: "idempotencyKey: must be at most 200 characters",
    });
  });
});
