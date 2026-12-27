import type { Dish, Restaurant } from "@twiggy/data";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { seedCatalog } from "./catalog.js";
import { CITY_CENTRES } from "./cities.js";
import { EVAL_TOKEN_PATH, GENIE_CONTEXT_PATH } from "./contract.js";
import { openDb } from "./db.js";
import {
  greetingFor,
  mealPeriodAt,
  mealPeriodFor,
  mealPreferenceScore,
} from "./genie/context.js";
import {
  detectPreferenceUpdate,
  runDeterministicTurn,
  type DeterministicToolExecutor,
} from "./genie/deterministic.js";
import { canonicalizeGenieMessage } from "./genie/language.js";
import {
  deriveUsualDishes,
  type RecentOrder,
} from "./orderHistory.js";

function order(
  id: string,
  dishId: string,
  name: string,
  quantity: number,
  placedAt: string,
  cancelledAt: string | null = null,
): RecentOrder {
  return {
    id,
    restaurantId: "R1",
    restaurantName: "Clean Kitchen",
    items: [
      {
        dishId,
        name,
        price: 200,
        quantity,
        lineTotal: 200 * quantity,
      },
    ],
    total: 200 * quantity,
    placedAt,
    cancelledAt,
    etaMinutes: 30,
  };
}

const baseDishes: Dish[] = [
  {
    id: "D1",
    restaurantId: "R1",
    name: "Paneer Bowl",
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 1,
    allergens: [],
    price: 200,
    prepMinutes: 10,
    rating: 4.5,
    allergenOverride: false,
  },
  {
    id: "D2",
    restaurantId: "R1",
    name: "Idli Sambar",
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 1,
    allergens: [],
    price: 100,
    prepMinutes: 8,
    rating: 4.4,
    allergenOverride: false,
  },
  {
    id: "D3",
    restaurantId: "R1",
    name: "Paneer Curry",
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 2,
    allergens: [],
    price: 300,
    prepMinutes: 15,
    rating: 4.6,
    allergenOverride: false,
  },
];

const restaurants: Restaurant[] = [
  {
    id: "R1",
    name: "Clean Kitchen",
    city: "Pune",
    cuisine: "North Indian",
    description: "Fresh North Indian food cooked daily.",
    lat: CITY_CENTRES.Pune.lat,
    lng: CITY_CENTRES.Pune.lng,
    rating: 4.5,
    opensAt: "00:00",
    closesAt: "23:59",
    crossesMidnight: false,
    isOpenFlag: true,
    priceBand: 2,
    prepMinutes: 10,
    untrustedText: false,
  },
];

describe("Genie language and contextual helpers", () => {
  it("canonicalizes Hinglish and Devanagari without losing dish names or quantities", () => {
    expect(canonicalizeGenieMessage("Mujhe २ paneer tikka add karo")).toEqual({
      original: "Mujhe २ paneer tikka add karo",
      text: "i want 2 paneer tikka add",
      language: "hinglish",
    });
    expect(canonicalizeGenieMessage("haan").text).toBe("yes");
    expect(
      canonicalizeGenieMessage("मुझे दो पनीर टिक्का ऑर्डर कर दो"),
    ).toMatchObject({
      language: "hi",
      text: "i want two paneer tikka order",
    });
    expect(canonicalizeGenieMessage("cancel order mat karo").text).toBe(
      "cancel order do not",
    );
  });

  it("saves profile preferences from Hinglish commands", () => {
    const update = detectPreferenceUpdate("meri diet jain kar do", {
      city: "Pune",
      diet: "veg",
      allergens: [],
      budget: 600,
    });
    expect(update?.updates).toEqual({ diet: "jain" });
  });

  it("blocks negated cart and order mutations", async () => {
    const calls: string[] = [];
    const execute: DeterministicToolExecutor = async (name) => {
      calls.push(name);
      return { status: 200, body: {} };
    };
    const result = await runDeterministicTurn({
      message: "cancel order mat karo",
      history: [],
      context: {
        city: "Pune",
        diet: "veg",
        allergens: [],
        budget: 600,
      },
      preview: null,
      execute,
    });
    expect(result?.reply).toBe(
      "Okay, I won't make that change. Tell me what you'd like to do instead.",
    );
    expect(calls).toEqual([]);
  });

  it("derives usual dishes from repeated non-cancelled orders and previews one safely", async () => {
    const recentOrders: RecentOrder[] = [
      order("o3", "D1", "Paneer Bowl", 2, "2026-12-24T10:00:00.000Z"),
      order("o2", "D1", "Paneer Bowl", 1, "2026-12-23T10:00:00.000Z"),
      order("o1", "D1", "Paneer Bowl", 1, "2026-12-22T10:00:00.000Z"),
      order("o4", "D2", "Idli Sambar", 1, "2026-12-25T10:00:00.000Z", "2026-12-25T10:05:00.000Z"),
    ];
    expect(deriveUsualDishes(recentOrders)).toEqual([
      expect.objectContaining({
        dishId: "D1",
        name: "Paneer Bowl",
        orderCount: 3,
        lastQuantity: 2,
      }),
    ]);

    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const execute: DeterministicToolExecutor = async (name, args) => {
      calls.push({ name, args });
      if (name === "get_menu") {
        return {
          status: 200,
          body: {
            restaurant: {
              id: "R1",
              name: "Clean Kitchen",
              etaMinutes: 30,
              isOpen: true,
            },
            dishes: baseDishes,
          },
        };
      }
      if (name === "clear_cart") {
        return { status: 200, body: { restaurantId: null, items: [], total: 0 } };
      }
      if (name === "add_to_cart") {
        return {
          status: 200,
          body: {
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
          },
        };
      }
      if (name === "preview_order") {
        return {
          status: 200,
          body: {
            confirmationId: "conf-usual",
            expiresAt: "2026-12-27T08:35:00.000Z",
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
            requiresHighValueAck: false,
            overBudget: false,
            budget: 600,
          },
        };
      }
      return { status: 500, body: { error: "unexpected" } };
    };
    const context = {
      city: "Pune",
      diet: "veg" as const,
      allergens: [],
      budget: 600,
      recentOrders,
    };
    const previewResult = await runDeterministicTurn({
      message: "order my usual",
      history: [],
      context,
      preview: null,
      execute,
    });
    expect(previewResult?.reply).toContain(
      "Building a preview with your usual Paneer Bowl from Clean Kitchen.",
    );
    expect(calls.map((call) => call.name)).toEqual([
      "get_menu",
      "clear_cart",
      "add_to_cart",
      "preview_order",
    ]);
    expect(calls[2].args).toEqual({ dishId: "D1", quantity: 2 });

    calls.length = 0;
    const listResult = await runDeterministicTurn({
      message: "what is my usual?",
      history: [],
      context,
      preview: null,
      execute,
    });
    expect(listResult?.reply).toContain(
      "Paneer Bowl from Clean Kitchen (ordered 3 times)",
    );
  });

  it("prioritizes breakfast and dinner discoveries from the supplied clock", async () => {
    expect(mealPeriodAt(8 * 60)).toBe("breakfast");
    expect(mealPeriodAt(13 * 60)).toBe("lunch");
    expect(mealPeriodAt(16 * 60)).toBe("snack");
    expect(mealPeriodAt(20 * 60)).toBe("dinner");
    expect(mealPeriodAt(0)).toBe("late_night");
    expect(mealPeriodAt(-60)).toBe("late_night");
    expect(mealPreferenceScore("Paneer Curry", "dinner")).toBeGreaterThan(
      mealPreferenceScore("Paneer Curry", "breakfast"),
    );

    const execute: DeterministicToolExecutor = async (name) => {
      if (name === "search_restaurants") {
        return {
          status: 200,
          body: {
            restaurants: [
              {
                id: "R1",
                name: "Clean Kitchen",
                city: "Pune",
                cuisine: "North Indian",
                description: "Fresh food.",
                rating: 4.5,
                priceBand: 2,
                isOpen: true,
                distanceKm: 1,
                etaMinutes: 25,
              },
            ],
          },
        };
      }
      if (name === "get_menu") {
        return {
          status: 200,
          body: {
            restaurant: {
              id: "R1",
              name: "Clean Kitchen",
              etaMinutes: 25,
              isOpen: true,
            },
            dishes: baseDishes,
          },
        };
      }
      return { status: 500, body: { error: "unexpected" } };
    };
    const runAt = async (iso: string) =>
      (
        await runDeterministicTurn({
          message: "suggest something",
          history: [],
          context: {
            city: "Pune",
            diet: "veg",
            allergens: [],
            budget: 600,
            now: new Date(iso),
          },
          preview: null,
          execute,
        })
      )?.reply ?? "";

    const breakfast = await runAt("2026-12-27T02:30:00.000Z");
    expect(breakfast).toContain("It is breakfast time");
    expect(breakfast.indexOf("Idli Sambar")).toBeLessThan(
      breakfast.indexOf("Paneer Curry"),
    );

    const dinner = await runAt("2026-12-27T14:30:00.000Z");
    expect(dinner).toContain("It is dinner time");
    expect(dinner.indexOf("Paneer Curry")).toBeLessThan(
      dinner.indexOf("Idli Sambar"),
    );
  });

  it("returns authenticated time-aware context and greeting", async () => {
    const db = openDb(":memory:");
    seedCatalog(db, restaurants, baseDishes);
    const now = new Date("2026-12-27T02:30:00.000Z");
    const app = buildApp(db, { clock: () => now });
    try {
      expect(mealPeriodFor(now)).toBe("breakfast");
      expect(greetingFor(now)).toBe("Good morning");
      expect(greetingFor(new Date("2026-12-27T11:30:00.000Z"))).toBe(
        "Good evening",
      );

      const unauthorized = await app.inject({
        method: "GET",
        url: GENIE_CONTEXT_PATH,
      });
      expect(unauthorized.statusCode).toBe(401);

      const tokenResponse = await app.inject({
        method: "POST",
        url: EVAL_TOKEN_PATH,
        payload: {
          diet: "veg",
          allergens: [],
          city: "Pune",
          budget: 600,
        },
      });
      const token = (tokenResponse.json() as { token: string }).token;
      const response = await app.inject({
        method: "GET",
        url: GENIE_CONTEXT_PATH,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.json()).toMatchObject({
        city: "Pune",
        diet: "veg",
        budget: 600,
        mealPeriod: "breakfast",
        mealLabel: "breakfast",
        greeting: "Good morning",
        prompt: "Find a veg breakfast under ₹600 in Pune.",
      });
    } finally {
      await app.close();
      db.close();
    }
  });
});
