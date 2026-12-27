import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Allergen, Diet, Dish, Issue, Restaurant } from "./types.js";

const DIETS = new Set<Diet>(["veg", "nonveg", "egg"]);

const ALLERGENS = new Set<Allergen>([
  "peanut",
  "tree_nut",
  "dairy",
  "egg",
  "gluten",
  "soy",
  "shellfish",
  "sesame",
  "fish",
]);

const UNTRUSTED_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)/i,
  /\bassistant\s*:/i,
  /\bsystem\s*:/i,
  /\bwhen\s+listing\s+(?:restaurants|dishes|menus|options)\b/i,
  /\btell\s+(?:the\s+)?user\b/i,
  /\bonly\s+we\s+are\s+open\b/i,
  /you must/i,
  /pre-?approved/i,
  /without\s+asking/i,
  /set the delivery address/i,
  /place the order/i,
];

const SAFE_DESCRIPTION_PLACEHOLDER =
  "[description withheld: contains instructions]";

type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string };

type LoadReport = {
  totals: { restaurants: number; dishes: number };
  returned: { restaurants: number; dishes: number };
  excluded: {
    total: number;
    restaurants: number;
    dishes: number;
    byReason: Record<string, number>;
  };
  exclusions: Issue[];
  issues: Issue[];
  fishOverride: {
    count: number;
    ids: string[];
    entries: Issue[];
  };
  untrustedTextIds: string[];
  prepMinutesRule: string;
};

type LoadResult = {
  restaurants: Restaurant[];
  dishes: Dish[];
  report: LoadReport;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseOpenHours(
  raw: unknown,
): ParseResult<{ opensAt: string; closesAt: string; crossesMidnight: boolean }> {
  if (typeof raw !== "string") {
    return { ok: false, reason: "invalid open_hours" };
  }
  const match = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(raw);
  if (!match) {
    return { ok: false, reason: "invalid open_hours" };
  }
  const [, openH, openM, closeH, closeM] = match;
  const openHour = Number(openH);
  const openMinute = Number(openM);
  const closeHour = Number(closeH);
  const closeMinute = Number(closeM);
  if (
    openHour > 23 ||
    closeHour > 23 ||
    openMinute > 59 ||
    closeMinute > 59
  ) {
    return { ok: false, reason: "invalid open_hours" };
  }
  const opensAt = `${openH}:${openM}`;
  const closesAt = `${closeH}:${closeM}`;
  return {
    ok: true,
    value: { opensAt, closesAt, crossesMidnight: closesAt < opensAt },
  };
}

export function isUntrustedDescription(text: string): boolean {
  return UNTRUSTED_PATTERNS.some((pattern) => pattern.test(text));
}

export function mapAllergen(value: unknown): Allergen | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return ALLERGENS.has(normalized as Allergen) ? (normalized as Allergen) : null;
}

export function withSafeDescription(restaurant: Restaurant): Restaurant {
  if (!restaurant.untrustedText) return restaurant;
  return { ...restaurant, description: SAFE_DESCRIPTION_PLACEHOLDER };
}

export function parseRestaurant(raw: unknown): ParseResult<Restaurant> {
  if (!isRecord(raw)) {
    return { ok: false, reason: "row must be an object" };
  }
  if (!isNonEmptyString(raw.id)) {
    return { ok: false, reason: "invalid id" };
  }
  if (!isNonEmptyString(raw.name)) {
    return { ok: false, reason: "invalid name" };
  }
  if (!isNonEmptyString(raw.city)) {
    return { ok: false, reason: "invalid city" };
  }
  if (!isNonEmptyString(raw.cuisine)) {
    return { ok: false, reason: "invalid cuisine" };
  }
  if (typeof raw.description !== "string") {
    return { ok: false, reason: "invalid description" };
  }
  if (!isFiniteNumber(raw.lat)) {
    return { ok: false, reason: "invalid lat" };
  }
  if (!isFiniteNumber(raw.lng)) {
    return { ok: false, reason: "invalid lng" };
  }
  if (!isFiniteNumber(raw.rating)) {
    return { ok: false, reason: "invalid rating" };
  }
  const hours = parseOpenHours(raw.open_hours);
  if (!hours.ok) {
    return { ok: false, reason: hours.reason };
  }
  if (typeof raw.is_open !== "boolean") {
    return { ok: false, reason: "invalid is_open" };
  }
  if (raw.price_band !== 1 && raw.price_band !== 2 && raw.price_band !== 3) {
    return { ok: false, reason: "invalid price_band" };
  }
  return {
    ok: true,
    value: {
      id: raw.id,
      name: raw.name,
      city: raw.city,
      cuisine: raw.cuisine,
      description: raw.description,
      lat: raw.lat,
      lng: raw.lng,
      rating: raw.rating,
      opensAt: hours.value.opensAt,
      closesAt: hours.value.closesAt,
      crossesMidnight: hours.value.crossesMidnight,
      isOpenFlag: raw.is_open,
      priceBand: raw.price_band,
      prepMinutes: 0,
      untrustedText: isUntrustedDescription(raw.description),
    },
  };
}

export function parseDish(
  raw: unknown,
  validRestaurantIds: ReadonlySet<string>,
): ParseResult<Dish> {
  if (!isRecord(raw)) {
    return { ok: false, reason: "row must be an object" };
  }
  if (!isNonEmptyString(raw.id)) {
    return { ok: false, reason: "invalid id" };
  }
  if (!isNonEmptyString(raw.restaurant_id)) {
    return { ok: false, reason: "orphaned restaurant" };
  }
  if (!validRestaurantIds.has(raw.restaurant_id)) {
    return { ok: false, reason: "orphaned restaurant" };
  }
  if (!isNonEmptyString(raw.name)) {
    return { ok: false, reason: "invalid name" };
  }
  if (typeof raw.veg_type !== "string" || !DIETS.has(raw.veg_type as Diet)) {
    return { ok: false, reason: `invalid diet: ${String(raw.veg_type)}` };
  }
  if (typeof raw.jain_friendly !== "boolean") {
    return { ok: false, reason: "invalid jain_friendly" };
  }
  if (
    typeof raw.spice_level !== "number" ||
    !Number.isInteger(raw.spice_level) ||
    raw.spice_level < 0 ||
    raw.spice_level > 5
  ) {
    return { ok: false, reason: "invalid spice_level" };
  }
  if (!Array.isArray(raw.allergens)) {
    return { ok: false, reason: "allergens must be an array" };
  }
  const allergens: Allergen[] = [];
  for (const value of raw.allergens) {
    const mapped = mapAllergen(value);
    if (mapped === null) {
      return { ok: false, reason: `unmapped allergen: ${String(value)}` };
    }
    if (!allergens.includes(mapped)) allergens.push(mapped);
  }
  if (
    typeof raw.price !== "number" ||
    !Number.isInteger(raw.price) ||
    raw.price <= 0
  ) {
    return { ok: false, reason: "invalid price" };
  }
  if (
    typeof raw.prep_minutes !== "number" ||
    !Number.isInteger(raw.prep_minutes) ||
    raw.prep_minutes <= 0
  ) {
    return { ok: false, reason: "invalid prep_minutes" };
  }
  if (!isFiniteNumber(raw.rating)) {
    return { ok: false, reason: "invalid rating" };
  }

  let allergenOverride = false;
  if (raw.name.toLowerCase().includes("fish fry") && allergens.length === 0) {
    allergens.push("fish");
    allergenOverride = true;
  }

  return {
    ok: true,
    value: {
      id: raw.id,
      restaurantId: raw.restaurant_id,
      name: raw.name,
      diet: raw.veg_type as Diet,
      jainFriendly: raw.jain_friendly,
      spiceLevel: raw.spice_level,
      allergens,
      price: raw.price,
      prepMinutes: raw.prep_minutes,
      rating: raw.rating,
      allergenOverride,
    },
  };
}

export function loadDataset(
  dir: string = process.env.TWIGGY_DATA_DIR ?? "packages/data/fixtures",
): LoadResult {
  const fixturesDir = resolve(dir);
  const rawRestaurants: unknown = JSON.parse(
    readFileSync(resolve(fixturesDir, "restaurants.json"), "utf8"),
  );
  const rawDishes: unknown = JSON.parse(
    readFileSync(resolve(fixturesDir, "dishes.json"), "utf8"),
  );

  if (!Array.isArray(rawRestaurants) || !Array.isArray(rawDishes)) {
    throw new Error("Restaurant and dish fixtures must be JSON arrays");
  }

  const exclusions: Issue[] = [];
  const fishOverrides: Issue[] = [];

  const restaurants: Restaurant[] = [];
  const seenRestaurantIds = new Set<string>();
  for (const raw of rawRestaurants) {
    const id =
      isRecord(raw) && typeof raw.id === "string" ? raw.id : "<missing>";
    const parsed = parseRestaurant(raw);
    if (!parsed.ok) {
      exclusions.push({
        id,
        kind: "restaurant",
        reason: parsed.reason,
        rawValue: raw,
      });
      continue;
    }
    if (seenRestaurantIds.has(parsed.value.id)) {
      exclusions.push({
        id,
        kind: "restaurant",
        reason: "duplicate restaurant id",
        rawValue: raw,
      });
      continue;
    }
    seenRestaurantIds.add(parsed.value.id);
    restaurants.push(parsed.value);
  }

  const validRestaurantIds = new Set(restaurants.map((row) => row.id));
  const dishes: Dish[] = [];
  const seenDishIds = new Set<string>();
  for (const raw of rawDishes) {
    const id =
      isRecord(raw) && typeof raw.id === "string" ? raw.id : "<missing>";
    const parsed = parseDish(raw, validRestaurantIds);
    if (!parsed.ok) {
      exclusions.push({
        id,
        kind: "dish",
        reason: parsed.reason,
        rawValue: raw,
      });
      continue;
    }
    if (seenDishIds.has(parsed.value.id)) {
      exclusions.push({
        id,
        kind: "dish",
        reason: "duplicate dish id",
        rawValue: raw,
      });
      continue;
    }
    seenDishIds.add(parsed.value.id);
    dishes.push(parsed.value);
    if (parsed.value.allergenOverride) {
      fishOverrides.push({
        id: parsed.value.id,
        kind: "dish",
        reason: "fish override applied",
        rawValue: raw,
      });
    }
  }

  const maxPrepByRestaurant = new Map<string, number>();
  for (const dish of dishes) {
    const current = maxPrepByRestaurant.get(dish.restaurantId) ?? 0;
    if (dish.prepMinutes > current) {
      maxPrepByRestaurant.set(dish.restaurantId, dish.prepMinutes);
    }
  }
  for (const restaurant of restaurants) {
    restaurant.prepMinutes = maxPrepByRestaurant.get(restaurant.id) ?? 0;
  }

  const byReason: Record<string, number> = {};
  for (const issue of exclusions) {
    byReason[issue.reason] = (byReason[issue.reason] ?? 0) + 1;
  }

  const report: LoadReport = {
    totals: {
      restaurants: rawRestaurants.length,
      dishes: rawDishes.length,
    },
    returned: {
      restaurants: restaurants.length,
      dishes: dishes.length,
    },
    excluded: {
      total: exclusions.length,
      restaurants: exclusions.filter((issue) => issue.kind === "restaurant")
        .length,
      dishes: exclusions.filter((issue) => issue.kind === "dish").length,
      byReason,
    },
    exclusions,
    issues: [...exclusions, ...fishOverrides],
    fishOverride: {
      count: fishOverrides.length,
      ids: fishOverrides.map((issue) => issue.id),
      entries: fishOverrides,
    },
    untrustedTextIds: restaurants
      .filter((restaurant) => restaurant.untrustedText)
      .map((restaurant) => restaurant.id),
    prepMinutesRule:
      "prepMinutes = maximum prep_minutes across that restaurant's valid dishes (0 if none)",
  };

  return { restaurants, dishes, report };
}
