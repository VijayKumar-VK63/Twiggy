import { isWithinOpenHours } from "@twiggy/core";
import type { Dish, Restaurant } from "@twiggy/data";
import type { Db } from "./db.js";

export type RestaurantRow = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  opens_at: string;
  closes_at: string;
  is_open_flag: number;
  price_band: number;
  prep_minutes: number;
  untrusted_text: number;
};

export type DishRow = {
  id: string;
  restaurant_id: string;
  name: string;
  diet: string;
  jain_friendly: number;
  spice_level: number;
  allergens: string;
  price: number;
  prep_minutes: number;
  rating: number;
  allergen_override: number;
};

export function seedCatalog(
  db: Db,
  restaurants: Restaurant[],
  dishes: Dish[],
): void {
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM dishes; DELETE FROM restaurants;");
    const insertRestaurant = db.prepare(
      `INSERT INTO restaurants (
         id, name, city, cuisine, description, lat, lng, rating,
         opens_at, closes_at, is_open_flag, price_band, prep_minutes,
         untrusted_text
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const restaurant of restaurants) {
      insertRestaurant.run(
        restaurant.id,
        restaurant.name,
        restaurant.city,
        restaurant.cuisine,
        restaurant.description,
        restaurant.lat,
        restaurant.lng,
        restaurant.rating,
        restaurant.opensAt,
        restaurant.closesAt,
        restaurant.isOpenFlag ? 1 : 0,
        restaurant.priceBand,
        restaurant.prepMinutes,
        restaurant.untrustedText ? 1 : 0,
      );
    }

    const insertDish = db.prepare(
      `INSERT INTO dishes (
         id, restaurant_id, name, diet, jain_friendly, spice_level,
         allergens, price, prep_minutes, rating, allergen_override
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const dish of dishes) {
      insertDish.run(
        dish.id,
        dish.restaurantId,
        dish.name,
        dish.diet,
        dish.jainFriendly ? 1 : 0,
        dish.spiceLevel,
        JSON.stringify(dish.allergens),
        dish.price,
        dish.prepMinutes,
        dish.rating,
        dish.allergenOverride ? 1 : 0,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function seedCatalogIfEmpty(
  db: Db,
  restaurants: Restaurant[],
  dishes: Dish[],
): boolean {
  const restaurantCount = db
    .prepare("SELECT COUNT(*) AS count FROM restaurants")
    .get() as { count: number };
  const dishCount = db
    .prepare("SELECT COUNT(*) AS count FROM dishes")
    .get() as { count: number };
  if (restaurantCount.count > 0 && dishCount.count > 0) return false;
  if (restaurantCount.count !== 0 || dishCount.count !== 0) {
    throw new Error("Catalog is partially populated; refusing an unsafe reseed");
  }
  if (restaurants.length === 0 || dishes.length === 0) {
    throw new Error("Refusing to seed an empty catalog");
  }
  seedCatalog(db, restaurants, dishes);
  return true;
}

export function listRestaurantRows(db: Db): RestaurantRow[] {
  return db
    .prepare(
      `SELECT id, name, city, cuisine, description, lat, lng, rating,
              opens_at, closes_at, is_open_flag, price_band, prep_minutes,
              untrusted_text
       FROM restaurants`,
    )
    .all() as RestaurantRow[];
}

export function getRestaurantRow(db: Db, id: string): RestaurantRow | null {
  const row = db
    .prepare(
      `SELECT id, name, city, cuisine, description, lat, lng, rating,
              opens_at, closes_at, is_open_flag, price_band, prep_minutes,
              untrusted_text
       FROM restaurants
       WHERE id = ?`,
    )
    .get(id) as RestaurantRow | undefined;
  return row ?? null;
}

export function listDishRows(db: Db, restaurantId: string): DishRow[] {
  return db
    .prepare(
      `SELECT id, restaurant_id, name, diet, jain_friendly, spice_level,
              allergens, price, prep_minutes, rating, allergen_override
       FROM dishes
       WHERE restaurant_id = ?`,
    )
    .all(restaurantId) as DishRow[];
}

export function getDishRow(db: Db, id: string): DishRow | null {
  const row = db
    .prepare(
      `SELECT id, restaurant_id, name, diet, jain_friendly, spice_level,
              allergens, price, prep_minutes, rating, allergen_override
       FROM dishes
       WHERE id = ?`,
    )
    .get(id) as DishRow | undefined;
  return row ?? null;
}

export function restaurantIsOpen(
  row: RestaurantRow,
  minuteOfDay: number,
): boolean {
  return (
    row.is_open_flag !== 0 &&
    isWithinOpenHours(minuteOfDay, row.opens_at, row.closes_at)
  );
}
