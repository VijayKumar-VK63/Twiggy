import {
  estimateEtaMinutes,
  haversineKm,
  isWithinOpenHours,
  localMinuteOfDay,
} from "@twiggy/core";
import { withSafeDescription, type Restaurant } from "@twiggy/data";
import type { FastifyInstance } from "fastify";
import { authenticate, type UserRow } from "../auth.js";
import {
  getRestaurantRow,
  listDishRows,
  listRestaurantRows,
  type DishRow,
  type RestaurantRow,
} from "../catalog.js";
import { CITY_CENTRES, type City } from "../cities.js";
import {
  RESTAURANT_MENU_PATH_SUFFIX,
  RESTAURANTS_PATH,
} from "../contract.js";
import type { Db } from "../db.js";
import { CITIES, formatValidationError } from "../validation.js";

const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

type Cuisine = (typeof CUISINES)[number];

type RestaurantSearchQuery = {
  q?: string;
  cuisine?: Cuisine;
  city?: City;
  priceBand?: 1 | 2 | 3;
  minRating?: number;
  maxEta?: number;
  openOnly?: "true" | "false";
  limit?: number;
};

const restaurantSearchSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      q: { type: "string", maxLength: 100 },
      cuisine: { type: "string", enum: [...CUISINES] },
      city: { type: "string", enum: [...CITIES] },
      priceBand: { type: "integer", enum: [1, 2, 3] },
      minRating: { type: "number", minimum: 0, maximum: 5 },
      maxEta: { type: "integer", minimum: 1, maximum: 240 },
      openOnly: { type: "string", enum: ["true", "false"], default: "false" },
      limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
    },
  },
};

function coerceQueryNumbers(query: unknown): void {
  if (typeof query !== "object" || query === null || Array.isArray(query)) {
    return;
  }
  const record = query as Record<string, unknown>;
  for (const key of ["priceBand", "maxEta", "limit"]) {
    const value = record[key];
    if (typeof value === "string" && /^-?\d+$/.test(value)) {
      record[key] = Number(value);
    }
  }
  const minRating = record.minRating;
  if (
    typeof minRating === "string" &&
    /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(minRating)
  ) {
    record.minRating = Number(minRating);
  }
}

function rowToRestaurant(row: RestaurantRow): Restaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    opensAt: row.opens_at,
    closesAt: row.closes_at,
    crossesMidnight: row.closes_at < row.opens_at,
    isOpenFlag: row.is_open_flag !== 0,
    priceBand: row.price_band as 1 | 2 | 3,
    prepMinutes: row.prep_minutes,
    untrustedText: row.untrusted_text !== 0,
  };
}

function userLocation(user: UserRow): { lat: number; lng: number } {
  if (user.lat !== null && user.lng !== null) {
    return { lat: user.lat, lng: user.lng };
  }
  return CITY_CENTRES[user.city as City];
}

function parseAllergens(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((value): value is string => typeof value === "string");
    }
  } catch {
    return [];
  }
  return [];
}

function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function toMenuDish(row: DishRow) {
  return {
    id: row.id,
    name: row.name,
    diet: row.diet,
    jainFriendly: row.jain_friendly !== 0,
    spiceLevel: row.spice_level,
    allergens: parseAllergens(row.allergens),
    price: row.price,
    prepMinutes: row.prep_minutes,
    rating: row.rating,
  };
}

function restaurantIsOpen(
  row: RestaurantRow,
  minuteOfDay: number,
): boolean {
  return (
    row.is_open_flag !== 0 &&
    isWithinOpenHours(minuteOfDay, row.opens_at, row.closes_at)
  );
}

export function registerRestaurantRoutes(
  app: FastifyInstance,
  db: Db,
  clock: () => Date,
): void {
  app.get(
    RESTAURANTS_PATH,
    {
      schema: restaurantSearchSchema,
      attachValidation: true,
      preValidation: async (request) => {
        coerceQueryNumbers(request.query);
      },
    },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "unauthorized" });
      }
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }

      const query = request.query as RestaurantSearchQuery;
      const location = userLocation(user);
      const minuteOfDay = localMinuteOfDay(clock(), "Asia/Kolkata");
      const openOnly = query.openOnly === "true";
      const limit = query.limit ?? 20;
      const q = query.q?.toLowerCase();

      const matches = listRestaurantRows(db)
        .map((row) => {
          const restaurant = withSafeDescription(rowToRestaurant(row));
          const distanceKm = haversineKm(location, {
            lat: row.lat,
            lng: row.lng,
          });
          const etaMinutes = estimateEtaMinutes(
            row.prep_minutes,
            distanceKm,
          );
          const isOpen = restaurantIsOpen(row, minuteOfDay);
          return { row, restaurant, distanceKm, etaMinutes, isOpen };
        })
        .filter(({ row, restaurant, etaMinutes, isOpen }) => {
          if (
            q !== undefined &&
            !restaurant.name.toLowerCase().includes(q) &&
            !restaurant.cuisine.toLowerCase().includes(q)
          ) {
            return false;
          }
          if (query.cuisine !== undefined && row.cuisine !== query.cuisine) {
            return false;
          }
          if (query.city !== undefined && row.city !== query.city) {
            return false;
          }
          if (
            query.priceBand !== undefined &&
            row.price_band !== query.priceBand
          ) {
            return false;
          }
          if (
            query.minRating !== undefined &&
            row.rating < query.minRating
          ) {
            return false;
          }
          if (query.maxEta !== undefined && etaMinutes > query.maxEta) {
            return false;
          }
          if (openOnly && !isOpen) {
            return false;
          }
          return true;
        })
        .sort(
          (a, b) =>
            a.etaMinutes - b.etaMinutes ||
            b.row.rating - a.row.rating ||
            compareText(a.row.id, b.row.id),
        )
        .slice(0, limit)
        .map(({ row, restaurant, distanceKm, etaMinutes, isOpen }) => ({
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          description: restaurant.description,
          rating: row.rating,
          priceBand: row.price_band,
          isOpen,
          distanceKm: Math.round(distanceKm * 10) / 10,
          etaMinutes,
        }));

      return { restaurants: matches };
    },
  );

  app.get(
    `${RESTAURANTS_PATH}/:id${RESTAURANT_MENU_PATH_SUFFIX}`,
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "unauthorized" });
      }

      const { id } = request.params as { id: string };
      const row = getRestaurantRow(db, id);
      if (!row) {
        return reply.code(404).send({ error: "restaurant not found" });
      }

      const restaurant = withSafeDescription(rowToRestaurant(row));
      const location = userLocation(user);
      const distanceKm = haversineKm(location, {
        lat: row.lat,
        lng: row.lng,
      });
      const etaMinutes = estimateEtaMinutes(row.prep_minutes, distanceKm);
      const minuteOfDay = localMinuteOfDay(clock(), "Asia/Kolkata");
      const isOpen = restaurantIsOpen(row, minuteOfDay);
      const dishes = listDishRows(db, row.id)
        .map(toMenuDish)
        .sort(
          (a, b) => compareText(a.name, b.name) || compareText(a.id, b.id),
        );

      return {
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          description: restaurant.description,
          isOpen,
          etaMinutes,
        },
        dishes,
      };
    },
  );
}
