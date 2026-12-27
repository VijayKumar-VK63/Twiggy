import type { Dish, Restaurant } from "@twiggy/data";
import { describe, expect, it } from "vitest";
import { seedCatalogIfEmpty } from "./catalog.js";
import { CITY_CENTRES } from "./cities.js";
import { openDb } from "./db.js";

const restaurants: Restaurant[] = [
  {
    id: "seed-r1",
    name: "Seed Kitchen",
    city: "Pune",
    cuisine: "Indian",
    description: "A test restaurant.",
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

const dishes: Dish[] = [
  {
    id: "seed-d1",
    restaurantId: "seed-r1",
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
];

describe("safe catalog startup seeding", () => {
  it("seeds an empty database once and preserves a populated user's cart", () => {
    const db = openDb(":memory:");
    try {
      expect(seedCatalogIfEmpty(db, restaurants, dishes)).toBe(true);
      db.prepare(
        `INSERT INTO users (id, created_at, diet, allergens, city, budget)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run("seed-user", new Date().toISOString(), "veg", "[]", "Pune", 600);
      db.prepare(
        "INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity) VALUES (?, ?, ?, ?)",
      ).run("seed-user", "seed-d1", "seed-r1", 2);

      expect(seedCatalogIfEmpty(db, restaurants, dishes)).toBe(false);
      expect(
        (
          db
            .prepare("SELECT quantity FROM cart_items WHERE user_id = ?")
            .get("seed-user") as { quantity: number }
        ).quantity,
      ).toBe(2);
    } finally {
      db.close();
    }
  });

  it("rejects partial or empty catalog inputs instead of hiding a broken seed", () => {
    const db = openDb(":memory:");
    try {
      expect(() => seedCatalogIfEmpty(db, [], [])).toThrow(
        "Refusing to seed an empty catalog",
      );
      db.prepare(
        "INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, opens_at, closes_at, is_open_flag, price_band, prep_minutes, untrusted_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(
        "partial-r1",
        "Partial",
        "Pune",
        "Indian",
        "test",
        18.5,
        73.8,
        4.2,
        "00:00",
        "23:59",
        1,
        2,
        10,
        0,
      );
      expect(() => seedCatalogIfEmpty(db, restaurants, dishes)).toThrow(
        "Catalog is partially populated",
      );
    } finally {
      db.close();
    }
  });
});
