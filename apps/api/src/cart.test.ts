import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Dish, Restaurant } from "@twiggy/data";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { seedCatalog } from "./catalog.js";
import { CITY_CENTRES } from "./cities.js";
import {
  CART_ITEM_PATH_PREFIX,
  CART_ITEMS_PATH,
  CART_PATH,
  MCP_PATH,
  ORDER_PREVIEW_PATH,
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
    lat: CITY_CENTRES.Pune.lat,
    lng: CITY_CENTRES.Pune.lng,
    rating: 4.5,
    opensAt: "10:00",
    closesAt: "23:00",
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

const dishes: Dish[] = [
  {
    id: "D1",
    restaurantId: "R1",
    name: "Paneer Bowl",
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 2,
    allergens: ["dairy"],
    price: 200,
    prepMinutes: 10,
    rating: 4.4,
    allergenOverride: false,
  },
  {
    id: "D2",
    restaurantId: "R1",
    name: "Garlic Naan",
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 1,
    allergens: ["gluten"],
    price: 150,
    prepMinutes: 5,
    rating: 4.2,
    allergenOverride: false,
  },
  {
    id: "D3",
    restaurantId: "R1",
    name: "Mango Lassi",
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 0,
    allergens: ["dairy"],
    price: 120,
    prepMinutes: 5,
    rating: 4.6,
    allergenOverride: false,
  },
  {
    id: "D4",
    restaurantId: "R2",
    name: "Closed Dish",
    diet: "veg",
    jainFriendly: false,
    spiceLevel: 1,
    allergens: [],
    price: 100,
    prepMinutes: 5,
    rating: 4.0,
    allergenOverride: false,
  },
];

const baseSignup = {
  email: "cart@example.com",
  password: "password123",
  address: "12 MG Road, Pune",
  city: "Pune",
  diet: "veg",
  allergens: ["peanut"],
  budget: 600,
};

describe("cart routes", () => {
  let db: ReturnType<typeof openDb>;
  let app: ReturnType<typeof buildApp>;
  let now: Date;
  let token: string;
  const clients: Client[] = [];

  beforeEach(async () => {
    db = openDb(":memory:");
    seedCatalog(db, restaurants, dishes);
    now = new Date("2026-12-25T07:30:00Z");
    app = buildApp(db, { clock: () => now });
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
    for (const client of clients.splice(0)) {
      try {
        await client.close();
      } catch {
        // The test may already have closed the client.
      }
    }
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

  const addItem = (
    payload: unknown,
    authToken: string | null = token,
  ) =>
    app.inject({
      method: "POST",
      url: CART_ITEMS_PATH,
      headers:
        authToken === null
          ? {}
          : { authorization: `Bearer ${authToken}` },
      payload: payload as Record<string, unknown>,
    });

  const getCart = (authToken: string | null = token) =>
    app.inject({
      method: "GET",
      url: CART_PATH,
      headers:
        authToken === null
          ? {}
          : { authorization: `Bearer ${authToken}` },
    });

  const updateItem = (
    dishId: string,
    payload: unknown,
    authToken: string | null = token,
  ) =>
    app.inject({
      method: "PUT",
      url: `${CART_ITEM_PATH_PREFIX}/${dishId}`,
      headers:
        authToken === null
          ? {}
          : { authorization: `Bearer ${authToken}` },
      payload: payload as Record<string, unknown>,
    });

  const clearCart = (authToken: string | null = token) =>
    app.inject({
      method: "DELETE",
      url: CART_PATH,
      headers:
        authToken === null
          ? {}
          : { authorization: `Bearer ${authToken}` },
    });

  const previewOrder = (authToken: string | null = token) =>
    app.inject({
      method: "POST",
      url: ORDER_PREVIEW_PATH,
      headers:
        authToken === null
          ? {}
          : { authorization: `Bearer ${authToken}` },
    });

  it("returns 401 for unauthenticated cart requests", async () => {
    const getResponse = await getCart(null);
    expect(getResponse.statusCode).toBe(401);
    expect(getResponse.json()).toEqual({ error: "unauthorized" });

    const postResponse = await addItem(
      { dishId: "D1", quantity: 1 },
      null,
    );
    expect(postResponse.statusCode).toBe(401);
    expect(postResponse.json()).toEqual({ error: "unauthorized" });

    const invalidUnauthenticated = await addItem({ quantity: 1 }, null);
    expect(invalidUnauthenticated.statusCode).toBe(401);
    expect(invalidUnauthenticated.json()).toEqual({
      error: "unauthorized",
    });
  });

  it("returns an empty cart before anything is added", async () => {
    const response = await getCart();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      restaurantId: null,
      items: [],
      total: 0,
    });
  });

  it("adds items and returns the full cart", async () => {
    const first = await addItem({ dishId: "D1", quantity: 2 });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({
      restaurantId: "R1",
      items: [
        {
          dishId: "D1",
          name: "Paneer Bowl",
          price: 200,
          quantity: 2,
          lineTotal: 400,
        },
      ],
      total: 400,
    });

    const second = await addItem({ dishId: "D2", quantity: 1 });
    expect(second.statusCode).toBe(200);
    const expected = {
      restaurantId: "R1",
      items: [
        {
          dishId: "D1",
          name: "Paneer Bowl",
          price: 200,
          quantity: 2,
          lineTotal: 400,
        },
        {
          dishId: "D2",
          name: "Garlic Naan",
          price: 150,
          quantity: 1,
          lineTotal: 150,
        },
      ],
      total: 550,
    };
    expect(second.json()).toEqual(expected);

    const getResponse = await getCart();
    expect(getResponse.statusCode).toBe(200);
    expect(getResponse.json()).toEqual(expected);
  });

  it("increments the quantity of an existing dish", async () => {
    await addItem({ dishId: "D1", quantity: 2 });
    const response = await addItem({ dishId: "D1", quantity: 3 });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      restaurantId: "R1",
      items: [
        {
          dishId: "D1",
          name: "Paneer Bowl",
          price: 200,
          quantity: 5,
          lineTotal: 1000,
        },
      ],
      total: 1000,
    });
  });

  it("caps a dish at ten units across additions", async () => {
    const first = await addItem({ dishId: "D1", quantity: 6 });
    expect(first.statusCode).toBe(200);

    const over = await addItem({ dishId: "D1", quantity: 5 });
    expect(over.statusCode).toBe(400);
    expect(over.json()).toEqual({
      error: "quantity: must be at most 10",
    });

    const unchanged = await getCart();
    expect(unchanged.statusCode).toBe(200);
    expect(
      (unchanged.json() as { items: Array<{ quantity: number }> }).items[0]
        .quantity,
    ).toBe(6);

    const reachesMax = await addItem({ dishId: "D1", quantity: 4 });
    expect(reachesMax.statusCode).toBe(200);
    expect(
      (reachesMax.json() as { total: number }).total,
    ).toBe(2000);

    const overAgain = await addItem({ dishId: "D1", quantity: 1 });
    expect(overAgain.statusCode).toBe(400);
    expect(overAgain.json()).toEqual({
      error: "quantity: must be at most 10",
    });
  });

  it.each([
    [{ quantity: 1 }, "dishId: is required"],
    [{ dishId: "D1" }, "quantity: is required"],
    [{ dishId: "D1", quantity: 0 }, "quantity: must be >= 1"],
    [{ dishId: "D1", quantity: 11 }, "quantity: must be <= 10"],
    [
      { dishId: "", quantity: 1 },
      "dishId: must be at least 1 characters",
    ],
    [
      { dishId: "D1", quantity: 1, extra: true },
      "extra: is not allowed",
    ],
  ])("returns 400 for invalid body %j", async (payload, error) => {
    const response = await addItem(payload);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error });
  });

  it("returns 404 for an unknown dish", async () => {
    const response = await addItem({ dishId: "D999", quantity: 1 });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "dish not found" });
  });

  it("rejects adding a dish from a closed restaurant", async () => {
    const response = await addItem({ dishId: "D4", quantity: 1 });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "restaurant closed" });
  });

  it("rejects adding items from another restaurant", async () => {
    const first = await addItem({ dishId: "D1", quantity: 1 });
    expect(first.statusCode).toBe(200);

    const response = await addItem({ dishId: "D4", quantity: 1 });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: "cart already has items from another restaurant",
    });

    const cart = await getCart();
    expect(cart.statusCode).toBe(200);
    expect(cart.json()).toEqual({
      restaurantId: "R1",
      items: [
        {
          dishId: "D1",
          name: "Paneer Bowl",
          price: 200,
          quantity: 1,
          lineTotal: 200,
        },
      ],
      total: 200,
    });
  });

  it("keeps carts separate per user", async () => {
    const otherToken = await createUser("cart-other@example.com");
    await addItem({ dishId: "D1", quantity: 1 });

    const otherEmpty = await getCart(otherToken);
    expect(otherEmpty.statusCode).toBe(200);
    expect(otherEmpty.json()).toEqual({
      restaurantId: null,
      items: [],
      total: 0,
    });

    const otherAdd = await addItem(
      { dishId: "D2", quantity: 2 },
      otherToken,
    );
    expect(otherAdd.statusCode).toBe(200);

    const firstCart = await getCart();
    expect(firstCart.statusCode).toBe(200);
    expect(
      (firstCart.json() as { items: Array<{ dishId: string }> }).items.map(
        (item) => item.dishId,
      ),
    ).toEqual(["D1"]);

    const otherCart = await getCart(otherToken);
    expect(otherCart.statusCode).toBe(200);
    expect(
      (otherCart.json() as { items: Array<{ dishId: string }> }).items.map(
        (item) => item.dishId,
      ),
    ).toEqual(["D2"]);
  });

  it("rejects additions after the restaurant closes", async () => {
    await addItem({ dishId: "D1", quantity: 1 });
    now = new Date("2026-12-25T17:30:00Z");

    const response = await addItem({ dishId: "D2", quantity: 1 });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: "restaurant closed" });

    const cart = await getCart();
    expect(cart.statusCode).toBe(200);
    expect(
      (cart.json() as { items: Array<{ dishId: string }> }).items.map(
        (item) => item.dishId,
      ),
    ).toEqual(["D1"]);
  });

  it("updates a cart item quantity down and returns the cart total", async () => {
    await addItem({ dishId: "D1", quantity: 2 });

    const response = await updateItem("D1", { quantity: 1 });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      restaurantId: "R1",
      items: [
        {
          dishId: "D1",
          name: "Paneer Bowl",
          price: 200,
          quantity: 1,
          lineTotal: 200,
        },
      ],
      total: 200,
    });
  });

  it("removes a cart line when PUT quantity is 0", async () => {
    await addItem({ dishId: "D1", quantity: 2 });

    const response = await updateItem("D1", { quantity: 0 });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      restaurantId: null,
      items: [],
      total: 0,
    });
  });

  it("returns 404 when updating a dish not in the cart", async () => {
    const response = await updateItem("D2", { quantity: 1 });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: "dish not in cart" });
  });

  it("returns 400 for PUT quantity 11", async () => {
    await addItem({ dishId: "D1", quantity: 1 });

    const response = await updateItem("D1", { quantity: 11 });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: "quantity: must be <= 10" });
  });

  it("clears the cart with DELETE /api/cart", async () => {
    await addItem({ dishId: "D1", quantity: 2 });
    await addItem({ dishId: "D2", quantity: 1 });

    const response = await clearCart();
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      restaurantId: null,
      items: [],
      total: 0,
    });
  });

  it("does not allow a removed dish to be placed", async () => {
    await addItem({ dishId: "D1", quantity: 2 });
    const removed = await updateItem("D1", { quantity: 0 });
    expect(removed.statusCode).toBe(200);

    const preview = await previewOrder();
    expect(preview.statusCode).toBe(409);
    expect(preview.json()).toEqual({ error: "cart is empty" });
  });

  it("allows decreasing a cart item after the restaurant closes", async () => {
    await addItem({ dishId: "D1", quantity: 2 });
    now = new Date("2026-12-25T17:30:00Z");

    const decrease = await updateItem("D1", { quantity: 1 });
    expect(decrease.statusCode).toBe(200);
    expect(decrease.json()).toEqual({
      restaurantId: "R1",
      items: [
        {
          dishId: "D1",
          name: "Paneer Bowl",
          price: 200,
          quantity: 1,
          lineTotal: 200,
        },
      ],
      total: 200,
    });

    const increase = await updateItem("D1", { quantity: 2 });
    expect(increase.statusCode).toBe(409);
    expect(increase.json()).toEqual({ error: "restaurant closed" });
  });

  it("returns 401 for unauthenticated cart update and clear", async () => {
    const put = await updateItem("D1", { quantity: 1 }, null);
    expect(put.statusCode).toBe(401);
    expect(put.json()).toEqual({ error: "unauthorized" });

    const clear = await clearCart(null);
    expect(clear.statusCode).toBe(401);
    expect(clear.json()).toEqual({ error: "unauthorized" });
  });

  it("updates and clears the cart through the MCP client", async () => {
    const address = await app.listen({ port: 0, host: "127.0.0.1" });
    const transport = new StreamableHTTPClientTransport(
      new URL(MCP_PATH, address),
      {
        requestInit: {
          headers: { authorization: `Bearer ${token}` },
        },
      },
    );
    const client = new Client({ name: "cart-mcp-test", version: "0.1.0" });
    await client.connect(transport);
    clients.push(client);

    type McpResult = {
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    };

    const added = (await client.callTool({
      name: "add_to_cart",
      arguments: { dishId: "D1", quantity: 2 },
    })) as unknown as McpResult;
    expect(added.isError).not.toBe(true);

    const updated = (await client.callTool({
      name: "update_cart_item",
      arguments: { dishId: "D1", quantity: 1 },
    })) as unknown as McpResult;
    expect(updated.isError).not.toBe(true);
    expect(updated.structuredContent).toEqual({
      restaurantId: "R1",
      items: [
        {
          dishId: "D1",
          name: "Paneer Bowl",
          price: 200,
          quantity: 1,
          lineTotal: 200,
        },
      ],
      total: 200,
    });

    const cleared = (await client.callTool({
      name: "clear_cart",
      arguments: {},
    })) as unknown as McpResult;
    expect(cleared.isError).not.toBe(true);
    expect(cleared.structuredContent).toEqual({
      restaurantId: null,
      items: [],
      total: 0,
    });
  });
});
