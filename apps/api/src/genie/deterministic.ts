import {
  checkDishForProfile,
  localMinuteOfDay,
  type GuardDish,
  type Profile,
} from "@twiggy/core";
import type { ToolExecution } from "../mcp/tools.js";
import {
  deriveUsualDishes,
  type RecentOrder,
  type UsualDish,
} from "../orderHistory.js";
import type { GenieToolName } from "./toolSchemas.js";
import { canonicalizeGenieMessage } from "./language.js";
import {
  MEAL_LABELS,
  mealPeriodAt,
  mealPreferenceScore,
  requestedMealPeriod,
  type MealPeriod,
} from "./context.js";

export type DeterministicProfile = {
  city: string;
  diet: Profile["diet"];
  allergens: string[];
  budget: number;
};

export type DeterministicContext = DeterministicProfile & {
  recentOrders?: RecentOrder[];
  now?: Date;
  savePreferences?: (
    updates: Partial<DeterministicProfile>,
  ) => DeterministicProfile;
};

export type DeterministicPreview = {
  confirmationId: string;
  requiresHighValueAck?: boolean;
  overBudget?: boolean;
};

export type DeterministicToolExecutor = (
  name: GenieToolName,
  args: Record<string, unknown>,
) => Promise<ToolExecution>;

export type DeterministicResult = { reply: string };

type CartItem = {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
};

type CartView = {
  restaurantId: string | null;
  items: CartItem[];
  total: number;
};

type DishView = {
  id: string;
  name: string;
  diet: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
};

type RestaurantView = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  priceBand: number;
  isOpen: boolean;
  distanceKm: number;
  etaMinutes: number;
};

const EXPLICIT_YES =
  /^\s*(yes|y|yep|confirm|place it|place the order|go ahead)(\s+please)?\s*[.!]?\s*$/i;
const NEGATED_MUTATION_REQUEST =
  /\b(?:add|order|remove|delete|clear|preview|place|cancel|increase|reduce|set|swap|replace|update|change)\b[^.!?\n]{0,40}\b(?:not|no)\b|\b(?:do not|don't|never)\b[^.!?\n]{0,20}\b(?:add|order|remove|delete|clear|preview|place|cancel|increase|reduce|set|swap|replace|update|change)\b/i;
const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const CUISINES: Record<string, string> = {
  biryani: "Biryani",
  chinese: "Chinese",
  dessert: "Desserts",
  desserts: "Desserts",
  healthy: "Healthy",
  "north indian": "North Indian",
  seafood: "Seafood",
  "south indian": "South Indian",
  "street food": "Street Food",
};
const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const ALLERGEN_WORDS: Record<string, string[]> = {
  peanut: ["peanut", "peanuts"],
  tree_nut: ["tree nut", "tree nuts", "almond", "cashew", "walnut"],
  dairy: ["dairy", "milk", "cheese", "paneer", "butter", "cream"],
  egg: ["egg", "eggs"],
  gluten: ["gluten", "wheat"],
  soy: ["soy", "soya"],
  shellfish: ["shellfish", "shrimp", "prawn"],
  sesame: ["sesame", "til"],
  fish: ["fish"],
};
const ORDER_STOPWORDS = new Set([
  "order",
  "add",
  "get",
  "find",
  "show",
  "something",
  "anything",
  "food",
  "dish",
  "dishes",
  "item",
  "items",
  "meal",
  "light",
  "lunch",
  "dinner",
  "breakfast",
  "snack",
  "office",
  "arrive",
  "arrives",
  "delivery",
  "without",
  "free",
  "allergic",
  "allergy",
  "whatever",
  "recommend",
  "recommends",
  "recommended",
  "recommendation",
  "suggest",
  "suggests",
  "suggested",
  "suggestion",
  "suggestions",
  "what",
  "which",
  "best",
  "top",
  "okay",
  "good",
  "nice",
  "today",
  "now",
  "time",
  "want",
  "would",
  "like",
  "please",
  "under",
  "below",
  "less",
  "than",
  "within",
  "minute",
  "minutes",
  "min",
  "mins",
  "eta",
  "max",
  "maximum",
  "upto",
  "up",
  "budget",
  "rupees",
  "rupee",
  "rs",
  "inr",
  "for",
  "from",
  "with",
  "and",
  "the",
  "a",
  "an",
  "of",
  "to",
  "me",
  "my",
  "some",
  "anything",
  "something",
  "spicy",
  "mild",
  "veg",
  "vegetarian",
  "vegan",
  "nonveg",
  "non",
  "jain",
  "friendly",
  "jainfriendly",
  "open",
  "near",
  "nearby",
  "restaurant",
  "restaurants",
  "place",
  "places",
  "preview",
  "review",
  "checkout",
  "cart",
  "swap",
  "replace",
  "exchange",
  "instead",
  "option",
  "options",
  "keep",
  "same",
  "cheaper",
  "cheapest",
  "more",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "try",
  "different",
  "another",
  "else",
  "all",
  "everything",
  "clear",
  "empty",
  "i",
  "id",
]);
const STOP_QUANTITY = new Set([
  "the",
  "a",
  "an",
  "my",
  "cart",
  "item",
  "items",
  "dish",
  "dishes",
  "please",
  "quantity",
  "qty",
  "to",
  "by",
  "from",
  "of",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function parseCart(body: unknown): CartView | null {
  if (!isRecord(body) || !Array.isArray(body.items)) return null;
  const items: CartItem[] = [];
  for (const raw of body.items) {
    if (
      !isRecord(raw) ||
      typeof raw.dishId !== "string" ||
      typeof raw.name !== "string" ||
      typeof raw.price !== "number" ||
      typeof raw.quantity !== "number" ||
      typeof raw.lineTotal !== "number"
    ) {
      return null;
    }
    items.push({
      dishId: raw.dishId,
      name: raw.name,
      price: raw.price,
      quantity: raw.quantity,
      lineTotal: raw.lineTotal,
    });
  }
  if (typeof body.total !== "number") return null;
  return {
    restaurantId:
      typeof body.restaurantId === "string" ? body.restaurantId : null,
    items,
    total: body.total,
  };
}

function errorText(body: unknown): string | null {
  if (isRecord(body) && typeof body.error === "string") {
    return body.error.slice(0, 160);
  }
  return null;
}

function formatCart(cart: CartView): string {
  if (cart.items.length === 0) {
    return "Your cart is empty. Total ₹0.";
  }
  const lines = [
    `Your cart has ${cart.items.length} item(s), total ₹${cart.total}.`,
  ];
  for (const item of cart.items) {
    lines.push(
      `- ${item.name} x ${item.quantity}: ₹${item.lineTotal}`,
    );
  }
  return lines.join("\n");
}

function normalizeWord(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function numberFromToken(token: string | undefined): number | null {
  if (!token) return null;
  const normalized = token.toLowerCase();
  if (normalized in NUMBER_WORDS) return NUMBER_WORDS[normalized];
  if (/^\d+$/.test(normalized)) {
    const value = Number(normalized);
    return Number.isSafeInteger(value) ? value : null;
  }
  return null;
}

function extractByCount(message: string): number | null {
  const match = /\bby\s+(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(
    message,
  );
  return numberFromToken(match?.[1]);
}

function extractTrailingCount(message: string): number | null {
  const normalized = normalizeWord(message);
  const parts = normalized.split(" ");
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const value = numberFromToken(parts[index]);
    if (value !== null) return value;
  }
  return null;
}

function extractBudget(message: string): number | null {
  const lower = message.toLowerCase();
  const anchored =
    /(?:under|below|less\s+than|within|max(?:imum)?|budget(?:\s+of|\s+is)?|upto|up\s+to|<=|<)\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})(?!\s*(?:min|mins|minute|minutes|km|kilomet(?:er|re)s?)\b)/i.exec(
      lower,
    );
  if (anchored) return Number(anchored[1]);
  const currency = /(?:₹|rs\.?|inr)\s*(\d{2,6})/i.exec(lower);
  if (currency) return Number(currency[1]);
  return null;
}

function extractCity(message: string, context: DeterministicContext): string {
  const lower = message.toLowerCase();
  for (const city of CITIES) {
    if (lower.includes(city.toLowerCase())) return city;
  }
  return context.city;
}

function extractCuisine(message: string): string | null {
  const lower = message.toLowerCase();
  for (const [token, cuisine] of Object.entries(CUISINES)) {
    if (lower.includes(token)) return cuisine;
  }
  return null;
}

function extractMaxEta(message: string): number | null {
  const match =
    /(?:within|in|under|max(?:imum)?(?:\s+eta)?|eta)\s*(\d{1,3})\s*(?:min|mins|minutes)\b/i.exec(
      message,
    );
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value >= 1 && value <= 240 ? value : null;
}

function extractQuantity(message: string): number {
  const direct = /\b(?:qty|quantity)\s*(\d+)\b/i.exec(message);
  const explicit =
    /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:x|servings?|portions?|plates?)\b/i.exec(
      message,
    );
  const ordered =
    /\b(?:order|add|get|bring|want|craving)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+[a-z]/i.exec(
      message,
    );
  const forCount =
    /\b(?:for|serves?)\s+(two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(
      message,
    );
  const value = numberFromToken(
    direct?.[1] ?? explicit?.[1] ?? ordered?.[1] ?? forCount?.[1],
  );
  return value !== null && value >= 1 && value <= 10 ? value : 1;
}

function mentionsWordOutsideNegation(text: string, word: string): boolean {
  let index = text.indexOf(word);
  while (index >= 0) {
    const prefix = text.slice(Math.max(0, index - 32), index);
    const negated =
      /(?:\bno|\bwithout|\ballergic\s+to|\ballergy\s+to|\bfree\s+(?:of|from)|\bavoid|\bnot)\s*(?:any\s+)?$/i.test(
        prefix,
      );
    if (!negated) return true;
    index = text.indexOf(word, index + word.length);
  }
  return false;
}

function requestedAllergenConflict(
  message: string,
  allergens: string[],
): string | null {
  const lower = message.toLowerCase();
  for (const allergen of allergens) {
    const words = ALLERGEN_WORDS[allergen] ?? [allergen];
    if (words.some((word) => mentionsWordOutsideNegation(lower, word))) {
      return allergen;
    }
  }
  return null;
}

function withoutProfileAllergenWords(
  tokens: string[],
  allergens: string[],
): string[] {
  const words = new Set(
    allergens.flatMap((allergen) => ALLERGEN_WORDS[allergen] ?? [allergen]),
  );
  return tokens.filter((token) => !words.has(token));
}

function foodTokens(message: string): string[] {
  const normalized = normalizeWord(message);
  return normalized
    .split(" ")
    .filter(
      (token) =>
        token.length >= 3 &&
        !ORDER_STOPWORDS.has(token) &&
        !/^\d+$/.test(token),
    );
}

function jainRequested(message: string): boolean {
  return /\bjain\b/i.test(message);
}

function vegRequested(message: string): boolean {
  return /\b(veg|vegetarian|vegan)\b/i.test(message);
}

function detectAllergenKeys(message: string): string[] {
  const lower = message.toLowerCase();
  const found: string[] = [];
  for (const [allergen, words] of Object.entries(ALLERGEN_WORDS)) {
    if (
      words.some((word) =>
        new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(
          lower,
        ),
      )
    ) {
      found.push(allergen);
    }
  }
  return found;
}

export function detectPreferenceUpdate(
  rawMessage: string,
  context: DeterministicProfile,
): { updates: Partial<DeterministicProfile>; confirmation: string } | null {
  const message = canonicalizeGenieMessage(rawMessage).text;
  const explicit =
    /\b(?:remember|save|note|from\s+now\s+on|going\s+forward)\b/i.test(message) ||
    /\b(?:update|change|set)\s+my\s+(?:profile|diet|allergens?|allerg(?:y|ies)|budget|city)\b/i.test(
      message,
    ) ||
    /\bmy\s+(?:diet|allergens?|allerg(?:y|ies)|budget|city)\b[^.!?]{0,40}\b(?:set|update|change|make)\b/i.test(
      message,
    ) ||
    /\b(?:forget|remove|delete|clear)\s+my\b[^.!?]{0,40}\b(?:allergens?|allerg(?:y|ies)|profile)\b/i.test(
      message,
    );
  if (!explicit) return null;

  const updates: Partial<DeterministicProfile> = {};
  const lower = message.toLowerCase();
  const asksDiet =
    /\b(?:diet|food\s+preference|food\s+type|profile)\b/i.test(message) ||
    /\b(?:i\s*(?:'m|am)|i\s+am)\b/i.test(message) ||
    /\b(?:prefer|eat|eating|follow)\b/i.test(message) ||
    /\b(?:from\s+now\s+on|going\s+forward)\b/i.test(message);
  if (
    asksDiet &&
    !/\b(?:not|don't|do\s+not|never)\s+(?:a\s+)?(?:jain|veg(?:etarian)?|vegan|eggetarian|non[- ]?veg(?:etarian)?)\b/i.test(
      message,
    )
  ) {
    if (/\bjain\b/i.test(message)) {
      updates.diet = "jain";
    } else if (/\beggetarian\b/i.test(message)) {
      updates.diet = "eggetarian";
    } else if (/\b(?:non[- ]?veg(?:etarian)?|meat\s*eater)\b/i.test(message)) {
      updates.diet = "nonveg";
    } else if (/\b(?:vegan|veg(?:etarian)?)\b/i.test(message)) {
      updates.diet = "veg";
    }
  }

  if (
    /\b(?:allerg(?:y|ies|ic|ens?)|intoleran\w*|avoid|free\s+(?:of|from)|no)\b/i.test(
      message,
    )
  ) {
    const found = detectAllergenKeys(message);
    if (found.length > 0) {
      const removes = /\b(?:remove|delete|forget|drop|no\s+longer|clear)\b/i.test(
        message,
      );
      const replaces =
        /\b(?:update|change|set)\s+my\s+(?:allergens?|allergies|allergy)\b/i.test(
          message,
        );
      updates.allergens = removes
        ? context.allergens.filter((allergen) => !found.includes(allergen))
        : replaces
          ? found
          : Array.from(new Set([...context.allergens, ...found]));
    }
  }

  if (/\b(?:budget|spend(?:ing)?\s+limit|max(?:imum)?\s+spend)\b/i.test(message)) {
    const match =
      /(?:budget|limit|max(?:imum)?\s+spend)\D{0,20}(\d{2,6})/i.exec(message) ??
      /\b(?:to|at|is)\s+(?:rs\.?|inr)?\s*(\d{2,6})\b/i.exec(message);
    const budget = match ? Number(match[1]) : null;
    if (budget !== null && Number.isInteger(budget) && budget >= 1 && budget <= 100000) {
      updates.budget = budget;
    }
  }

  for (const city of CITIES) {
    if (lower.includes(city.toLowerCase())) {
      updates.city = city;
      break;
    }
  }

  if (Object.keys(updates).length === 0) return null;
  return { updates, confirmation: "Saved that to your profile." };
}

function spicePreference(message: string): "spicy" | "mild" | null {
  if (/\b(spicy|hot)\b/i.test(message)) return "spicy";
  if (/\bmild\b/i.test(message)) return "mild";
  return null;
}

function profileAllows(
  context: DeterministicContext,
  dish: {
    diet: string;
    jainFriendly: boolean;
    allergens: string[];
  },
  jainOnly: boolean,
): boolean {
  const checked = checkDishForProfile(
    {
      diet: context.diet,
      allergens: context.allergens,
      budget: context.budget,
    },
    {
      diet: dish.diet as GuardDish["diet"],
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
    },
  );
  return checked.ok && (!jainOnly || dish.jainFriendly);
}

function stripCuisineTokens(tokens: string[], cuisine: string | null): string[] {
  if (!cuisine) return tokens;
  const cuisineTokens = new Set(normalizeWord(cuisine).split(" "));
  return tokens.filter((token) => !cuisineTokens.has(token));
}

function dishNameMatches(name: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const lowerName = normalizeWord(name);
  return tokens.some((token) => lowerName.includes(token));
}

function sortCandidates(
  dishes: { dish: DishView; restaurant: RestaurantView }[],
  tokens: string[],
  spice: "spicy" | "mild" | null,
  mealPeriod: MealPeriod | null = null,
): { dish: DishView; restaurant: RestaurantView }[] {
  return [...dishes].sort((a, b) => {
    const score = (entry: { dish: DishView }) => {
      const name = normalizeWord(entry.dish.name);
      let value = 0;
      for (const token of tokens) {
        if (name.includes(token)) value += 10;
      }
      if (spice === "spicy") value += entry.dish.spiceLevel * 2;
      if (spice === "mild") value += (5 - entry.dish.spiceLevel) * 2;
      if (mealPeriod) {
        value += mealPreferenceScore(entry.dish.name, mealPeriod) * 2;
      }
      return value + entry.dish.rating;
    };
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    if (a.dish.price !== b.dish.price) return a.dish.price - b.dish.price;
    return a.dish.id.localeCompare(b.dish.id);
  });
}

function matchNameScore(name: string, message: string): number {
  const nameTokens = normalizeWord(name)
    .split(" ")
    .filter((token) => token.length >= 2 && !STOP_QUANTITY.has(token));
  const messageNormalized = normalizeWord(message);
  const messageTokens = new Set(messageNormalized.split(" "));
  return nameTokens.filter((token) => messageTokens.has(token)).length;
}

function selectCartItem(
  cart: CartView,
  message: string,
): { matches: CartItem[]; explicit: boolean } {
  const scored = cart.items
    .map((item) => ({ item, score: matchNameScore(item.name, message) }))
    .filter((entry) => entry.score > 0);
  if (scored.length === 0) {
    const implicit =
      /\b(it|this|that|them|those|these)\b/i.test(message) ||
      /\b(make|set|change|reduce|decrease|increase)\b/i.test(message);
    return {
      matches: implicit && cart.items.length === 1 ? [cart.items[0]] : [],
      explicit: false,
    };
  }
  const max = Math.max(...scored.map((entry) => entry.score));
  return {
    matches: scored
      .filter((entry) => entry.score === max)
      .map((entry) => entry.item),
    explicit: true,
  };
}

function formatRestaurantResults(restaurants: RestaurantView[]): string {
  if (restaurants.length === 0) {
    return "I couldn't find an open restaurant matching that.";
  }
  const lines = ["Restaurants I found:"];
  for (const restaurant of restaurants.slice(0, 5)) {
    lines.push(
      `- ${restaurant.name} (${restaurant.cuisine}, ${restaurant.city}), rating ${restaurant.rating.toFixed(1)}, about ${restaurant.etaMinutes} min`,
    );
  }
  return lines.join("\n");
}

function formatDishResults(
  dishes: { dish: DishView; restaurant: RestaurantView }[],
  mealNote?: string,
): string {
  if (dishes.length === 0) {
    return "I couldn't find a dish that fits your profile, budget, and request.";
  }
  const lines = ["Dishes matching your request:"];
  for (const { dish, restaurant } of dishes.slice(0, 5)) {
    lines.push(`- ${dish.name} at ${restaurant.name}`);
  }
  if (mealNote) lines.push(mealNote);
  return lines.join("\n");
}

function mealContextFor(
  message: string,
  tokens: string[],
  context: DeterministicContext,
): { period: MealPeriod | null; note?: string } {
  const explicit = requestedMealPeriod(message);
  if (explicit) {
    return {
      period: explicit,
      note: `Showing ${MEAL_LABELS[explicit]} suggestions.`,
    };
  }
  if (tokens.length > 0) return { period: null };
  const period = mealPeriodAt(
    localMinuteOfDay(context.now ?? new Date(), "Asia/Kolkata"),
  );
  return {
    period,
    note: `It is ${MEAL_LABELS[period]} time, so these are prioritized for ${MEAL_LABELS[period]}.`,
  };
}

function formatUsualList(usual: UsualDish[]): string {
  const lines = ["Your usual dishes:"];
  for (const dish of usual.slice(0, 6)) {
    const where = dish.restaurantName ? ` from ${dish.restaurantName}` : "";
    lines.push(`- ${dish.name}${where} (ordered ${dish.orderCount} times)`);
  }
  return lines.join("\n");
}

type EligibleUsual = {
  usual: UsualDish;
  dishId: string;
  name: string;
  restaurant: MenuRestaurant;
};

async function eligibleUsualDishes(
  execute: DeterministicToolExecutor,
  context: DeterministicContext,
  usual: UsualDish[],
): Promise<EligibleUsual[]> {
  const menus = new Map<string, Awaited<ReturnType<typeof loadMenu>>>();
  const eligible: EligibleUsual[] = [];
  for (const candidate of usual.slice(0, 6)) {
    let menu = menus.get(candidate.restaurantId);
    if (!menu) {
      menu = await loadMenu(execute, candidate.restaurantId);
      menus.set(candidate.restaurantId, menu);
    }
    if (!menu.restaurant || !menu.restaurant.isOpen) continue;
    const dish = menu.dishes.find((entry) => entry.id === candidate.dishId);
    if (!dish) continue;
    if (dish.price > context.budget) continue;
    if (!profileAllows(context, dish, context.diet === "jain")) continue;
    eligible.push({
      usual: candidate,
      dishId: dish.id,
      name: dish.name,
      restaurant: menu.restaurant,
    });
    if (eligible.length >= 3) break;
  }
  return eligible;
}

async function handleUsualList(
  execute: DeterministicToolExecutor,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const usual = deriveUsualDishes(context.recentOrders ?? []);
  if (usual.length === 0) {
    return {
      reply:
        "I need at least two orders with the same dish before I can call it your usual.",
    };
  }
  const eligible = await eligibleUsualDishes(execute, context, usual);
  if (eligible.length === 0) {
    return {
      reply:
        "I don't see a usual dish that is currently available and fits your current profile and budget. Update your profile or tell me what you'd like instead.",
    };
  }
  return {
    reply: formatUsualList(eligible.slice(0, 3).map((entry) => entry.usual)),
  };
}

async function handleOrderUsual(
  execute: DeterministicToolExecutor,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const usual = deriveUsualDishes(context.recentOrders ?? []);
  if (usual.length === 0) {
    return {
      reply:
        "I need at least two orders with the same dish before I can reorder your usual.",
    };
  }
  const eligible = await eligibleUsualDishes(execute, context, usual);
  if (eligible.length === 0) {
    return {
      reply:
        "I couldn't find one of your usual dishes that is currently available and fits your profile and budget.",
    };
  }
  const choice = eligible[0];
  const quantity = Math.min(Math.max(choice.usual.lastQuantity, 1), 10);
  const cleared = await execute("clear_cart", {});
  if (cleared.status !== 200) {
    return {
      reply: `I couldn't prepare your cart: ${errorText(cleared.body) ?? "clear failed"}.`,
    };
  }
  const added = await execute("add_to_cart", {
    dishId: choice.dishId,
    quantity,
  });
  if (added.status !== 200) {
    await execute("clear_cart", {});
    return {
      reply:
        `I couldn't add your usual ${choice.name}: ` +
        `${errorText(added.body) ?? "add failed"}.`,
    };
  }
  return previewAndFormat(execute, {
    prefix: `Building a preview with your usual ${choice.name} from ${choice.restaurant.name}.`,
  });
}

async function runSearch(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
  args: Record<string, unknown>,
): Promise<{ restaurants: RestaurantView[]; error?: string }> {
  const city = extractCity(message, context);
  const searchArgs: Record<string, unknown> = {
    city,
    openOnly: true,
    limit: 12,
    ...args,
  };
  const result = await execute("search_restaurants", searchArgs);
  if (result.status !== 200 || !isRecord(result.body)) {
    return {
      restaurants: [],
      error: errorText(result.body) ?? "search failed",
    };
  }
  const raw = Array.isArray(result.body.restaurants)
    ? result.body.restaurants
    : [];
  const restaurants: RestaurantView[] = [];
  for (const entry of raw) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.name !== "string" ||
      typeof entry.city !== "string" ||
      typeof entry.cuisine !== "string" ||
      typeof entry.description !== "string" ||
      typeof entry.rating !== "number" ||
      typeof entry.priceBand !== "number" ||
      typeof entry.isOpen !== "boolean" ||
      typeof entry.distanceKm !== "number" ||
      typeof entry.etaMinutes !== "number"
    ) {
      continue;
    }
    restaurants.push({
      id: entry.id,
      name: entry.name,
      city: entry.city,
      cuisine: entry.cuisine,
      description: entry.description,
      rating: entry.rating,
      priceBand: entry.priceBand,
      isOpen: entry.isOpen,
      distanceKm: entry.distanceKm,
      etaMinutes: entry.etaMinutes,
    });
  }
  return { restaurants };
}

async function unavailableCuisineReply(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
  cuisine: string | null,
  city: string,
): Promise<string> {
  if (!cuisine) return "I couldn't find an open restaurant matching that.";
  const available = await runSearch(execute, message, context, { limit: 50 });
  const cuisines =
    available.error || available.restaurants.length === 0
      ? []
      : [...new Set(available.restaurants.map((restaurant) => restaurant.cuisine))].sort();
  if (cuisines.length === 0) {
    return `I couldn't find an open ${cuisine} restaurant in ${city}.`;
  }
  return `I couldn't find an open ${cuisine} restaurant in ${city}. Available cuisines in ${city}: ${cuisines.join(", ")}.`;
}

type MenuRestaurant = {
  id: string;
  name: string;
  etaMinutes: number;
  isOpen: boolean;
};

async function loadMenu(
  execute: DeterministicToolExecutor,
  restaurantId: string,
): Promise<{ dishes: DishView[]; restaurant?: MenuRestaurant; error?: string }> {
  const result = await execute("get_menu", { restaurantId });
  if (result.status !== 200 || !isRecord(result.body)) {
    return {
      dishes: [],
      error: errorText(result.body) ?? "menu unavailable",
    };
  }
  let restaurant: MenuRestaurant | undefined;
  if (isRecord(result.body.restaurant)) {
    const rawRestaurant = result.body.restaurant;
    if (
      typeof rawRestaurant.id === "string" &&
      typeof rawRestaurant.name === "string" &&
      typeof rawRestaurant.etaMinutes === "number" &&
      typeof rawRestaurant.isOpen === "boolean"
    ) {
      restaurant = {
        id: rawRestaurant.id,
        name: rawRestaurant.name,
        etaMinutes: rawRestaurant.etaMinutes,
        isOpen: rawRestaurant.isOpen,
      };
    }
  }
  const raw = Array.isArray(result.body.dishes) ? result.body.dishes : [];
  const dishes: DishView[] = [];
  for (const entry of raw) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.name !== "string" ||
      typeof entry.diet !== "string" ||
      typeof entry.jainFriendly !== "boolean" ||
      typeof entry.spiceLevel !== "number" ||
      typeof entry.price !== "number" ||
      typeof entry.prepMinutes !== "number" ||
      typeof entry.rating !== "number"
    ) {
      continue;
    }
    const allergens = Array.isArray(entry.allergens)
      ? entry.allergens.filter(
          (value): value is string => typeof value === "string",
        )
      : [];
    dishes.push({
      id: entry.id,
      name: entry.name,
      diet: entry.diet,
      jainFriendly: entry.jainFriendly,
      spiceLevel: entry.spiceLevel,
      allergens,
      price: entry.price,
      prepMinutes: entry.prepMinutes,
      rating: entry.rating,
    });
  }
  return { dishes, ...(restaurant ? { restaurant } : {}) };
}

function rankRestaurants(
  restaurants: RestaurantView[],
  message: string,
): RestaurantView[] {
  const normalized = normalizeWord(message);
  const q = foodTokens(message);
  return [...restaurants].sort((a, b) => {
    const aName = normalizeWord(a.name);
    const bName = normalizeWord(b.name);
    const aMatches = q.filter((token) => aName.includes(token) || normalized.includes(normalizeWord(a.name))).length;
    const bMatches = q.filter((token) => bName.includes(token) || normalized.includes(normalizeWord(b.name))).length;
    if (aMatches !== bMatches) return bMatches - aMatches;
    return a.etaMinutes - b.etaMinutes || b.rating - a.rating;
  });
}

type PreviewView = {
  confirmationId: string;
  restaurantId: string;
  items: CartItem[];
  total: number;
  requiresHighValueAck: boolean;
  overBudget: boolean;
  budget: number | null;
};

function parsePreview(body: unknown): PreviewView | null {
  if (!isRecord(body)) return null;
  const confirmationId = asString(body.confirmationId);
  const restaurantId = asString(body.restaurantId);
  if (!confirmationId || !restaurantId) return null;
  const items: CartItem[] = [];
  if (Array.isArray(body.items)) {
    for (const raw of body.items) {
      if (
        isRecord(raw) &&
        typeof raw.dishId === "string" &&
        typeof raw.name === "string" &&
        typeof raw.price === "number" &&
        typeof raw.quantity === "number" &&
        typeof raw.lineTotal === "number"
      ) {
        items.push({
          dishId: raw.dishId,
          name: raw.name,
          price: raw.price,
          quantity: raw.quantity,
          lineTotal: raw.lineTotal,
        });
      }
    }
  }
  return {
    confirmationId,
    restaurantId,
    items,
    total: typeof body.total === "number" ? body.total : 0,
    requiresHighValueAck: body.requiresHighValueAck === true,
    overBudget: body.overBudget === true,
    budget: typeof body.budget === "number" ? body.budget : null,
  };
}

function formatPreviewReply(
  preview: PreviewView,
  restaurant?: MenuRestaurant,
  prefix?: string,
): string {
  const lines: string[] = [];
  if (prefix) lines.push(prefix);
  if (restaurant) {
    lines.push(
      `Restaurant: ${restaurant.name} (about ${restaurant.etaMinutes} min).`,
    );
  }
  lines.push(`Order preview total: ₹${preview.total}.`);
  for (const item of preview.items) {
    lines.push(
      `- ${item.name} x ${item.quantity}: ₹${item.lineTotal}`,
    );
  }
  lines.push("Taxes and delivery: none configured in this restaurant catalog.");
  if (preview.overBudget && preview.budget !== null) {
    lines.push(`This exceeds your budget of ₹${preview.budget}.`);
  }
  if (preview.requiresHighValueAck) {
    lines.push(
      "This is a high-value order above ₹2000 and needs an extra confirmation step.",
    );
  }
  lines.push("Reply yes to place this order.");
  return lines.join("\n");
}

async function previewAndFormat(
  execute: DeterministicToolExecutor,
  options: {
    prefix?: string;
    restaurant?: MenuRestaurant;
    emptyReply?: string;
    lookupRestaurant?: boolean;
  } = {},
): Promise<DeterministicResult> {
  const result = await execute("preview_order", {});
  if (result.status === 200) {
    const preview = parsePreview(result.body);
    if (preview) {
      let restaurant = options.restaurant;
      if (!restaurant && options.lookupRestaurant) {
        const menu = await loadMenu(execute, preview.restaurantId);
        restaurant = menu.restaurant;
      }
      return {
        reply: formatPreviewReply(preview, restaurant, options.prefix),
      };
    }
  }
  const error = errorText(result.body) ?? "preview failed";
  const prefix = options.prefix ? `${options.prefix}\n` : "";
  if (error === "cart is empty" && options.emptyReply) {
    return { reply: options.emptyReply };
  }
  return { reply: `${prefix}I couldn't preview the order: ${error}.` };
}

function parseSwapRequest(message: string): { from: string; to: string } | null {
  const trimmed = message.trim().replace(/[.!?]+$/, "");
  const swap =
    /\b(?:swap|replace|exchange)\s+(?:out\s+|the\s+|my\s+)?(.+?)\s+(?:for|with)\s+(?:a\s+|an\s+|the\s+|some\s+|one\s+)?(.+)$/i.exec(
      trimmed,
    );
  if (swap) return { from: swap[1].trim(), to: swap[2].trim() };
  const change =
    /\bchange\s+(?:the\s+|my\s+)?(.+?)\s+(?:to|into)\s+(?:a\s+|an\s+|the\s+|some\s+)?(.+)$/i.exec(
      trimmed,
    );
  if (change) return { from: change[1].trim(), to: change[2].trim() };
  return null;
}

function nameOverlap(left: string, right: string): number {
  const ignored = new Set([
    "the",
    "and",
    "with",
    "bowl",
    "plate",
    "meal",
    "combo",
    "special",
    "fresh",
    "hot",
  ]);
  const leftTokens = new Set(
    normalizeWord(left)
      .split(" ")
      .filter((token) => token.length >= 3 && !ignored.has(token)),
  );
  return normalizeWord(right)
    .split(" ")
    .filter(
      (token) => token.length >= 3 && !ignored.has(token) && leftTokens.has(token),
    ).length;
}

function chooseCheaperDish(
  dishes: DishView[],
  context: DeterministicContext,
  targetPrice: number,
  excludedIds: Set<string>,
  jainOnly: boolean,
): DishView | null {
  const candidates = dishes.filter(
    (dish) =>
      !excludedIds.has(dish.id) &&
      dish.price < targetPrice &&
      profileAllows(context, dish, jainOnly || context.diet === "jain"),
  );
  candidates.sort(
    (a, b) =>
      b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id),
  );
  return candidates[0] ?? null;
}

function chooseJainReplacement(
  dishes: DishView[],
  context: DeterministicContext,
  original: CartItem,
  excludedIds: Set<string>,
): DishView | null {
  const candidates = dishes.filter(
    (dish) =>
      !excludedIds.has(dish.id) &&
      dish.jainFriendly &&
      profileAllows(context, dish, true),
  );
  candidates.sort((a, b) => {
    const overlapDiff =
      nameOverlap(original.name, b.name) - nameOverlap(original.name, a.name);
    if (overlapDiff !== 0) return overlapDiff;
    const priceDiff = Math.abs(a.price - original.price) - Math.abs(b.price - original.price);
    if (priceDiff !== 0) return priceDiff;
    return b.rating - a.rating || a.id.localeCompare(b.id);
  });
  return candidates[0] ?? null;
}

async function handleSwap(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
  cart: CartView,
): Promise<DeterministicResult> {
  if (cart.items.length === 0 || !cart.restaurantId) {
    return {
      reply:
        "Your cart is empty. Tell me which dish to replace once you have added one.",
    };
  }
  const request = parseSwapRequest(message);
  if (!request) {
    return {
      reply: "Tell me what to swap, for example: swap the paneer for chicken.",
    };
  }
  const selection = selectCartItem(cart, request.from);
  if (selection.matches.length === 0) {
    return {
      reply: `I couldn't find "${request.from}" in your cart.\n${formatCart(cart)}`,
    };
  }
  if (selection.matches.length > 1) {
    return {
      reply:
        "Which cart item do you want to swap: " +
        selection.matches.map((item) => item.name).join(", ") +
        "?",
    };
  }
  const current = selection.matches[0];
  const conflict = requestedAllergenConflict(request.to, context.allergens);
  if (conflict) {
    return {
      reply: `I can't swap in that dish because your profile lists a ${conflict} allergen.`,
    };
  }
  const menu = await loadMenu(execute, cart.restaurantId);
  if (menu.dishes.length === 0) {
    return {
      reply: `I couldn't load that restaurant's menu: ${menu.error ?? "menu unavailable"}.`,
    };
  }
  const tokens = withoutProfileAllergenWords(
    foodTokens(request.to),
    context.allergens,
  );
  const wantsCheaper = /\b(?:cheaper|cheapest|less\s+expensive|lower\s+price|budget)\b/i.test(
    request.to,
  );
  const wantsDifferent =
    /\b(?:something|anything|else|different|another|other)\b/i.test(
      request.to,
    ) || jainRequested(request.to);
  if (tokens.length === 0 && !wantsCheaper && !wantsDifferent) {
    return { reply: `What would you like to swap ${current.name} for?` };
  }
  const jainOnly = jainRequested(request.to) || context.diet === "jain";
  const allowedDishes = menu.dishes
    .filter((dish) => dish.id !== current.dishId)
    .filter((dish) => profileAllows(context, dish, jainOnly));
  let candidates: DishView[];
  if (tokens.length > 0) {
    candidates = sortCandidates(
      allowedDishes
        .filter((dish) => dishNameMatches(dish.name, tokens))
        .map((dish) => ({
          dish,
          restaurant: {
            id: cart.restaurantId ?? "",
            name: menu.restaurant?.name ?? "this restaurant",
            city: context.city,
            cuisine: "",
            description: "",
            rating: 0,
            priceBand: 0,
            isOpen: true,
            distanceKm: 0,
            etaMinutes: menu.restaurant?.etaMinutes ?? 0,
          },
        })),
      tokens,
      spicePreference(request.to),
    ).map((entry) => entry.dish);
  } else if (wantsCheaper) {
    candidates = allowedDishes
      .filter((dish) => dish.price < current.price)
      .sort(
        (a, b) =>
          b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id),
      );
  } else {
    candidates = allowedDishes.sort(
      (a, b) =>
        b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id),
    );
  }
  if (candidates.length === 0) {
    return {
      reply:
        `I couldn't find a safe replacement matching "${request.to}" at ${menu.restaurant?.name ?? "this restaurant"} ` +
        "within your profile and budget.",
    };
  }
  const replacement = candidates[0];
  const existingReplacement = cart.items.find(
    (item) => item.dishId === replacement.id,
  );
  const added = await execute("add_to_cart", {
    dishId: replacement.id,
    quantity: current.quantity,
  });
  if (added.status !== 200) {
    return {
      reply: `I couldn't add ${replacement.name}: ${errorText(added.body) ?? "add failed"}.`,
    };
  }
  const removed = await execute("update_cart_item", {
    dishId: current.dishId,
    quantity: 0,
  });
  if (removed.status !== 200) {
    await execute("update_cart_item", {
      dishId: replacement.id,
      quantity: existingReplacement?.quantity ?? 0,
    });
    return {
      reply: `I couldn't remove ${current.name}: ${errorText(removed.body) ?? "update failed"}.`,
    };
  }
  return previewAndFormat(execute, {
    prefix: `Swapped ${current.name} for ${replacement.name}.`,
    ...(menu.restaurant ? { restaurant: menu.restaurant } : {}),
  });
}

async function handleAddOneMore(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const result = await execute("view_cart", {});
  const cart = parseCart(result.body);
  if (result.status !== 200 || !cart) {
    return {
      reply: `I couldn't read your cart: ${errorText(result.body) ?? "request failed"}.`,
    };
  }
  if (cart.items.length === 0 || !cart.restaurantId) {
    return {
      reply: "Your cart is empty. Which dish would you like me to add?",
    };
  }
  const countMatch = /\badd\s+(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+)?more\b/i.exec(
    message,
  );
  const count = numberFromToken(countMatch?.[1]) ?? 1;
  if (count < 1 || count > 10) {
    return { reply: "Cart quantities must be between 0 and 10." };
  }
  const remainder = message
    .replace(
      /^.*?\badd\s+(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+)?more\b/i,
      "",
    )
    .replace(/^\s*(?:of|the)\s+/i, "")
    .trim();
  let targetItem: CartItem | null = null;
  if (remainder.length > 0) {
    const scored = cart.items
      .map((item) => ({ item, score: matchNameScore(item.name, remainder) }))
      .filter((entry) => entry.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score || a.item.name.localeCompare(b.item.name),
      );
    if (scored.length > 1) {
      return {
        reply:
          "Which cart item do you mean: " +
          scored.map((entry) => entry.item.name).join(", ") +
          "?",
      };
    }
    if (scored.length === 1) {
      targetItem = scored[0].item;
    }
  }
  if (!targetItem) {
    if (remainder.length === 0) {
      if (cart.items.length > 1) {
        return {
          reply:
            "Which cart item should I add more of: " +
            cart.items.map((item) => item.name).join(", ") +
            "?",
        };
      }
      targetItem = cart.items[0];
    } else {
      const menu = await loadMenu(execute, cart.restaurantId);
      if (menu.dishes.length === 0) {
        return {
          reply: `I couldn't load that restaurant's menu: ${menu.error ?? "menu unavailable"}.`,
        };
      }
      const conflict = requestedAllergenConflict(remainder, context.allergens);
      if (conflict) {
        return {
          reply: `I can't add that because your profile lists a ${conflict} allergen.`,
        };
      }
      const tokens = withoutProfileAllergenWords(
        foodTokens(remainder),
        context.allergens,
      );
      const match = menu.dishes
        .filter((dish) => profileAllows(context, dish, context.diet === "jain"))
        .filter((dish) => tokens.length === 0 || dishNameMatches(dish.name, tokens))
        .sort(
          (a, b) =>
            matchNameScore(b.name, remainder) - matchNameScore(a.name, remainder) ||
            b.rating - a.rating ||
            a.price - b.price,
        )[0];
      if (!match) {
        return {
          reply: `I couldn't find "${remainder}" at ${menu.restaurant?.name ?? "that restaurant"} for your profile.`,
        };
      }
      const added = await execute("add_to_cart", {
        dishId: match.id,
        quantity: count,
      });
      if (added.status !== 200) {
        return {
          reply: `I couldn't add ${match.name}: ${errorText(added.body) ?? "add failed"}.`,
        };
      }
      return previewAndFormat(execute, {
        prefix: `Added ${count} more ${match.name}.`,
        ...(menu.restaurant ? { restaurant: menu.restaurant } : {}),
      });
    }
  }
  if (!targetItem) {
    return { reply: "Which cart item should I add more of?" };
  }
  const nextQuantity = targetItem.quantity + count;
  if (nextQuantity > 10) {
    return { reply: "Cart quantities must be between 0 and 10." };
  }
  const updated = await execute("update_cart_item", {
    dishId: targetItem.dishId,
    quantity: nextQuantity,
  });
  if (updated.status !== 200) {
    return {
      reply: `I couldn't update ${targetItem.name}: ${errorText(updated.body) ?? "update failed"}.`,
    };
  }
  return previewAndFormat(execute, {
    prefix: `Added ${count} more ${targetItem.name}.`,
  });
}

async function handleMakeCartJain(
  execute: DeterministicToolExecutor,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const result = await execute("view_cart", {});
  const cart = parseCart(result.body);
  if (result.status !== 200 || !cart) {
    return {
      reply: `I couldn't read your cart: ${errorText(result.body) ?? "request failed"}.`,
    };
  }
  if (cart.items.length === 0 || !cart.restaurantId) {
    return {
      reply:
        "Your cart is empty. Add a dish first and I can make the cart Jain-friendly.",
    };
  }
  const menu = await loadMenu(execute, cart.restaurantId);
  if (menu.dishes.length === 0) {
    return {
      reply: `I couldn't load that restaurant's menu: ${menu.error ?? "menu unavailable"}.`,
    };
  }
  const dishById = new Map(menu.dishes.map((dish) => [dish.id, dish]));
  const toReplace: { item: CartItem; replacement: DishView }[] = [];
  for (const item of cart.items) {
    const current = dishById.get(item.dishId);
    if (current?.jainFriendly) continue;
    const excludedIds = new Set(cart.items.map((entry) => entry.dishId));
    const replacement = chooseJainReplacement(
      menu.dishes,
      context,
      item,
      excludedIds,
    );
    if (!replacement) {
      return {
        reply:
          `I couldn't find a safe Jain-friendly replacement for ${item.name} at ` +
          `${menu.restaurant?.name ?? "that restaurant"}.`,
      };
    }
    toReplace.push({ item, replacement });
  }
  if (toReplace.length === 0) {
    return previewAndFormat(execute, {
      prefix: "Everything in your cart is already Jain-friendly.",
      ...(menu.restaurant ? { restaurant: menu.restaurant } : {}),
    });
  }
  const originalQuantities = new Map(
    cart.items.map((item) => [item.dishId, item.quantity]),
  );
  const addedDishIds: string[] = [];
  for (const { item, replacement } of toReplace) {
    const added = await execute("add_to_cart", {
      dishId: replacement.id,
      quantity: item.quantity,
    });
    if (added.status !== 200) {
      for (const dishId of addedDishIds) {
        await execute("update_cart_item", {
          dishId,
          quantity: originalQuantities.get(dishId) ?? 0,
        });
      }
      return {
        reply:
          `I couldn't add Jain-friendly ${replacement.name}: ` +
          `${errorText(added.body) ?? "add failed"}.`,
      };
    }
    addedDishIds.push(replacement.id);
  }
  for (const { item } of toReplace) {
    const removed = await execute("update_cart_item", {
      dishId: item.dishId,
      quantity: 0,
    });
    if (removed.status !== 200) {
      return {
        reply:
          `I added the Jain-friendly replacements, but couldn't remove ${item.name}: ` +
          `${errorText(removed.body) ?? "update failed"}.`,
      };
    }
  }
  const replacedText = toReplace
    .map(({ item, replacement }) => `${item.name} with ${replacement.name}`)
    .join(", ");
  return previewAndFormat(execute, {
    prefix: `Made your cart Jain-friendly (replaced ${replacedText}).`,
    ...(menu.restaurant ? { restaurant: menu.restaurant } : {}),
  });
}

function isSameRestaurantIntent(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    /\b(?:same|this)\s+restaurant\b/.test(lower) ||
    /\bkeep\s+(?:the\s+)?restaurant\b/.test(lower) ||
    (/\bsame\s+(?:place|kitchen)\b/.test(lower) &&
      /\b(?:cheaper|something|else|different|another|other)\b/.test(lower))
  );
}

function restaurantMentionedInHistory(
  history: GenieHistoryLike[],
  restaurants: RestaurantView[],
): RestaurantView | null {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index];
    if (!entry || entry.role !== "assistant") continue;
    const content = entry.content.toLowerCase();
    const matches = restaurants.filter((restaurant) =>
      content.includes(restaurant.name.toLowerCase()),
    );
    if (matches.length > 0) {
      matches.sort((a, b) => b.name.length - a.name.length);
      return matches[0];
    }
  }
  return null;
}

async function handleSameRestaurant(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
  history: GenieHistoryLike[],
): Promise<DeterministicResult> {
  const lower = message.toLowerCase();
  const wantsCheaper = /\b(?:cheaper|less\s+expensive|lower\s+price|budget)\b/.test(
    lower,
  );
  const cartResult = await execute("view_cart", {});
  const cart = parseCart(cartResult.body);
  const cartActive =
    cartResult.status === 200 && cart !== null && cart.items.length > 0;

  let restaurantId: string | null = null;
  let menuRestaurant: MenuRestaurant | undefined;
  if (cartActive && cart?.restaurantId) {
    restaurantId = cart.restaurantId;
  } else {
    const search = await runSearch(execute, message, context, { limit: 50 });
    if (search.restaurants.length === 0) {
      return { reply: "I couldn't look up your recent restaurants right now." };
    }
    const fromHistory = restaurantMentionedInHistory(history, search.restaurants);
    if (fromHistory) {
      restaurantId = fromHistory.id;
    } else if (context.recentOrders && context.recentOrders.length > 0) {
      restaurantId = context.recentOrders[0].restaurantId;
    }
  }
  if (!restaurantId) {
    return {
      reply:
        "Which restaurant should I keep? Tell me its name or add an item from it first.",
    };
  }
  const menu = await loadMenu(execute, restaurantId);
  if (menu.dishes.length === 0) {
    return {
      reply: `I couldn't load that restaurant's menu: ${menu.error ?? "menu unavailable"}.`,
    };
  }
  menuRestaurant = menu.restaurant;

  if (cartActive && cart && cart.restaurantId) {
    const target = [...cart.items].sort(
      (a, b) => b.price - a.price || a.name.localeCompare(b.name),
    )[0];
    const baseline = wantsCheaper ? target.price : Number.POSITIVE_INFINITY;
    const excludedIds = new Set(cart.items.map((item) => item.dishId));
    let replacement: DishView | null = null;
    if (wantsCheaper) {
      replacement = chooseCheaperDish(
        menu.dishes,
        context,
        baseline,
        excludedIds,
        context.diet === "jain",
      );
    } else {
      const candidates = menu.dishes.filter(
        (dish) =>
          !excludedIds.has(dish.id) &&
          profileAllows(context, dish, context.diet === "jain"),
      );
      candidates.sort(
        (a, b) => b.rating - a.rating || a.price - b.price || a.id.localeCompare(b.id),
      );
      replacement = candidates[0] ?? null;
    }
    if (!replacement) {
      return {
        reply: wantsCheaper
          ? `I couldn't find a safe cheaper dish than ${target.name} at ${menuRestaurant?.name ?? "the same restaurant"}.`
          : `I couldn't find another safe dish at ${menuRestaurant?.name ?? "the same restaurant"}.`,
      };
    }
    const added = await execute("add_to_cart", {
      dishId: replacement.id,
      quantity: target.quantity,
    });
    if (added.status !== 200) {
      return {
        reply: `I couldn't add ${replacement.name}: ${errorText(added.body) ?? "add failed"}.`,
      };
    }
    const removed = await execute("update_cart_item", {
      dishId: target.dishId,
      quantity: 0,
    });
    if (removed.status !== 200) {
      await execute("update_cart_item", {
        dishId: replacement.id,
        quantity: 0,
      });
      return {
        reply: `I couldn't replace ${target.name}: ${errorText(removed.body) ?? "update failed"}.`,
      };
    }
    return previewAndFormat(execute, {
      prefix: `Kept ${menuRestaurant?.name ?? "the same restaurant"} and swapped ${target.name} for ${replacement.name}.`,
      ...(menuRestaurant ? { restaurant: menuRestaurant } : {}),
    });
  }

  const safeDishes = menu.dishes
    .filter((dish) => profileAllows(context, dish, context.diet === "jain"))
    .filter((dish) => dish.price <= context.budget);
  if (safeDishes.length === 0) {
    return {
      reply: `I couldn't find a safe dish within your budget at ${menuRestaurant?.name ?? "the same restaurant"}.`,
    };
  }
  safeDishes.sort(
    (a, b) =>
      (wantsCheaper ? a.price - b.price : 0) ||
      b.rating - a.rating ||
      a.price - b.price ||
      a.id.localeCompare(b.id),
  );
  const pick = safeDishes[0];
  const added = await execute("add_to_cart", { dishId: pick.id, quantity: 1 });
  if (added.status !== 200) {
    return {
      reply: `I couldn't add ${pick.name}: ${errorText(added.body) ?? "add failed"}.`,
    };
  }
  return previewAndFormat(execute, {
    prefix: `Kept ${menuRestaurant?.name ?? "the same restaurant"} and picked ${pick.name}.`,
    ...(menuRestaurant ? { restaurant: menuRestaurant } : {}),
  });
}

async function handleLastOrder(
  execute: DeterministicToolExecutor,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const recent = context.recentOrders ?? [];
  if (recent.length === 0) {
    return { reply: "I don't see any previous orders on your account." };
  }
  const latest = recent[0];
  const tracked = await execute("track_order", { orderId: latest.id });
  let status: string | null = null;
  let etaMinutes: number | null = latest.etaMinutes;
  if (tracked.status === 200 && isRecord(tracked.body)) {
    status = asString(tracked.body.status);
    if (typeof tracked.body.etaMinutes === "number") {
      etaMinutes = tracked.body.etaMinutes;
    }
  }
  const lines = [
    `Your last order was ${latest.id} from ${latest.restaurantName ?? latest.restaurantId}.`,
    ...latest.items.map(
      (item) => `- ${item.name} x ${item.quantity}: ₹${item.lineTotal}`,
    ),
    `Total: ₹${latest.total}.`,
    `Placed at: ${latest.placedAt}.`,
  ];
  if (status) {
    lines.push(`Current status: ${status}${etaMinutes === null ? "" : `, ETA ${etaMinutes} minutes`}.`);
  } else if (latest.cancelledAt) {
    lines.push(`Cancelled at: ${latest.cancelledAt}.`);
  } else {
    lines.push(`Current status: tracked order lookup unavailable.`);
  }
  return { reply: lines.join("\n") };
}

async function handleReorder(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const recent = context.recentOrders ?? [];
  if (recent.length === 0) {
    return { reply: "I don't see any previous orders to reorder." };
  }
  const fromMatch = /\b(?:from|at)\s+([^.!?]+)/i.exec(message);
  let chosen = recent[0];
  if (fromMatch) {
    const wanted = fromMatch[1].trim().toLowerCase();
    const match = recent.find((order) => {
      const name = (order.restaurantName ?? "").toLowerCase();
      return (
        name.length > 0 &&
        (wanted.includes(name) || name.includes(wanted) || wanted.includes(order.restaurantId.toLowerCase()))
      );
    });
    if (!match) {
      return {
        reply: `I couldn't find a previous order from "${fromMatch[1].trim()}".`,
      };
    }
    chosen = match;
  } else {
    chosen = recent.find((order) => order.cancelledAt === null) ?? recent[0];
  }
  const cleared = await execute("clear_cart", {});
  if (cleared.status !== 200) {
    return {
      reply: `I couldn't prepare your cart: ${errorText(cleared.body) ?? "clear failed"}.`,
    };
  }
  for (const item of chosen.items) {
    const added = await execute("add_to_cart", {
      dishId: item.dishId,
      quantity: item.quantity,
    });
    if (added.status !== 200) {
      await execute("clear_cart", {});
      return {
        reply:
          `I couldn't reorder ${item.name} from ${chosen.restaurantName ?? chosen.restaurantId}: ` +
          `${errorText(added.body) ?? "add failed"}.`,
      };
    }
  }
  return previewAndFormat(execute, {
    prefix: `Rebuilding your previous order from ${chosen.restaurantName ?? chosen.restaurantId}.`,
  });
}

async function handleCartOperation(
  execute: DeterministicToolExecutor,
  message: string,
  cart: CartView,
): Promise<DeterministicResult> {
  if (cart.items.length === 0) {
    return {
      reply:
        "Your cart is empty. Which dish would you like me to change, and to what quantity?",
    };
  }
  const lower = message.toLowerCase();
  const normalized = normalizeWord(message);
  const each =
    /\b(each|every|all)\s+(item|items|dish|dishes|quantity|quantities|cart)\b/i.test(
      lower,
    ) ||
    /\b(each|every|all)\s+(item|dish|quantity|quantities)\b/i.test(lower) ||
    /\bquantities\b/i.test(lower);

  const delta = extractByCount(message);
  const isDecrease = /\b(reduce|decrease|lower|subtract|drop)\b/i.test(lower);
  const isIncrease = /\b(increase|raise|bump|add)\b/i.test(lower);
  const isSet = /\b(set|make|change|update)\b/i.test(lower);

  if (each) {
    let target: number[] = [];
    if (isDecrease) {
      const amount = delta ?? 1;
      target = cart.items.map((item) =>
        Math.max(0, item.quantity - amount),
      );
    } else if (isIncrease) {
      const amount = delta ?? 1;
      target = cart.items.map((item) => Math.min(10, item.quantity + amount));
    } else if (isSet) {
      const count = extractTrailingCount(message);
      if (count === null) {
        return {
          reply:
            "What quantity should I set for each cart item? You can choose 0 to 10.",
        };
      }
      if (count < 0 || count > 10) {
        return { reply: "Cart quantities must be between 0 and 10." };
      }
      target = cart.items.map(() => count);
    } else {
      return {
        reply:
          "Tell me whether to reduce, increase, or set the quantity for each cart item.",
      };
    }
    let latest = cart;
    for (let index = 0; index < cart.items.length; index += 1) {
      const item = cart.items[index];
      const result = await execute("update_cart_item", {
        dishId: item.dishId,
        quantity: target[index],
      });
      if (result.status !== 200) {
        return {
          reply:
            `I couldn't update ${item.name}: ` +
            `${errorText(result.body) ?? "the cart rejected the change"}.`,
        };
      }
      const updated = parseCart(result.body);
      if (!updated) {
        return { reply: "I couldn't read the updated cart." };
      }
      latest = updated;
    }
    return { reply: `Updated all cart items.\n${formatCart(latest)}` };
  }

  const selection = selectCartItem(cart, message);
  if (selection.matches.length > 1) {
    return {
      reply:
        "Which cart item do you mean: " +
        selection.matches.map((item) => item.name).join(", ") +
        "?",
    };
  }
  if (selection.matches.length === 0) {
    if (selection.explicit) {
      return {
        reply: `I couldn't find that item in your cart.\n${formatCart(cart)}`,
      };
    }
    return {
      reply: `Which cart item do you mean?\n${formatCart(cart)}`,
    };
  }
  const item = selection.matches[0];

  let newQuantity: number;
  if (isDecrease || /^\s*(remove|delete)\s+(one|1)\b/i.test(normalized)) {
    const amount = isDecrease ? (delta ?? 1) : 1;
    newQuantity = Math.max(0, item.quantity - amount);
  } else if (isIncrease) {
    const amount = delta ?? 1;
    newQuantity = item.quantity + amount;
    if (newQuantity > 10) {
      return { reply: "Cart quantities must be between 0 and 10." };
    }
  } else if (/\b(remove|delete)\b/i.test(lower)) {
    newQuantity = 0;
  } else if (isSet) {
    let count = extractByCount(message);
    if (count === null) {
      const toMatch = /\b(?:to|as)\s+(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(
        message,
      );
      count = numberFromToken(toMatch?.[1]);
    }
    if (count === null) count = extractTrailingCount(message);
    if (count === null) {
      return {
        reply:
          "What quantity should I set for " + item.name + "? You can choose 0 to 10.",
      };
    }
    if (count < 0 || count > 10) {
      return { reply: "Cart quantities must be between 0 and 10." };
    }
    newQuantity = count;
  } else {
    return {
      reply: "Should I reduce, increase, set, or remove that cart item?",
    };
  }

  const result = await execute("update_cart_item", {
    dishId: item.dishId,
    quantity: newQuantity,
  });
  if (result.status !== 200) {
    return {
      reply:
        `I couldn't update ${item.name}: ` +
        `${errorText(result.body) ?? "the cart rejected the change"}.`,
    };
  }
  const updated = parseCart(result.body);
  if (!updated) return { reply: "I couldn't read the updated cart." };
  const action =
    newQuantity === 0 ? `Removed ${item.name} from your cart.` : `Updated ${item.name} to quantity ${newQuantity}.`;
  return { reply: `${action}\n${formatCart(updated)}` };
}

async function handleOrderFlow(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const conflict = requestedAllergenConflict(message, context.allergens);
  if (conflict) {
    return {
      reply: `I can't add or recommend that because your profile lists a ${conflict} allergen.`,
    };
  }
  const budget = extractBudget(message) ?? context.budget;
  const quantity = extractQuantity(message);
  const perItemBudget = Math.floor(budget / quantity);
  const cuisine = extractCuisine(message);
  const maxEta = extractMaxEta(message);
  const tokens = withoutProfileAllergenWords(
    stripCuisineTokens(foodTokens(message), cuisine),
    context.allergens,
  );
  const jainOnly = jainRequested(message);
  const vegOnly = vegRequested(message);
  const spice = spicePreference(message);
  const meal = mealContextFor(message, tokens, context);
  const searchArgs: Record<string, unknown> = {};
  if (cuisine) searchArgs.cuisine = cuisine;
  if (maxEta) searchArgs.maxEta = maxEta;
  const search = await runSearch(execute, message, context, searchArgs);
  if (search.restaurants.length === 0) {
    return {
      reply:
        search.error
          ? `I couldn't search restaurants right now: ${search.error}.`
          : "I couldn't find an open restaurant matching that.",
    };
  }
  const restaurants = rankRestaurants(search.restaurants, message);
  let lastError: string | null = null;
  for (const restaurant of restaurants.slice(0, 8)) {
    const menu = await loadMenu(execute, restaurant.id);
    if (menu.dishes.length === 0) continue;
    const candidates = sortCandidates(
      menu.dishes
        .filter((dish) => dish.price * quantity <= budget)
        .filter((dish) => dish.price <= perItemBudget)
        .filter((dish) =>
          profileAllows(
            context,
            dish,
            jainOnly || context.diet === "jain",
          ),
        )
        .filter(
          (dish) =>
            !vegOnly ||
            dish.diet === "veg" ||
            (context.diet === "nonveg" && dish.diet === "egg"),
        )
        .filter((dish) => dishNameMatches(dish.name, tokens))
        .map((dish) => ({ dish, restaurant })),
      tokens,
      spice,
      meal.period,
    );
    if (tokens.length > 0 && candidates.length === 0) continue;
    for (const candidate of candidates.slice(0, 5)) {
      const added = await execute("add_to_cart", {
        dishId: candidate.dish.id,
        quantity,
      });
      if (added.status !== 200) {
        const error = errorText(added.body) ?? "add failed";
        lastError = error;
        if (error.includes("another restaurant")) {
          return {
            reply:
              "Your cart already has items from another restaurant. Please clear the cart first if you want to start a new order.",
          };
        }
        continue;
      }
      const preview = await execute("preview_order", {});
      if (preview.status === 200 && isRecord(preview.body)) {
        const parsedPreview = parsePreview(preview.body);
        if (parsedPreview) {
          return {
            reply: formatPreviewReply(
              parsedPreview,
              {
                id: candidate.restaurant.id,
                name: candidate.restaurant.name,
                etaMinutes: candidate.restaurant.etaMinutes,
                isOpen: candidate.restaurant.isOpen,
              },
              `Added ${candidate.dish.name} from ${candidate.restaurant.name}.${meal.note ? ` ${meal.note}` : ""}`,
            ),
          };
        }
      }
      const previewError =
        errorText(preview.body) ?? "preview could not be created";
      return {
        reply:
          `I added ${candidate.dish.name}, but couldn't create a preview: ` +
          `${previewError}.`,
      };
    }
  }
  if (tokens.length > 0) {
    return {
      reply:
        "I couldn't find a dish matching that request within your profile and budget.",
    };
  }
  return {
    reply:
      lastError
        ? `I couldn't add a dish from the matching restaurants: ${lastError}.`
        : "I couldn't find a safe dish within your profile and budget.",
  };
}

async function handleDiscovery(
  execute: DeterministicToolExecutor,
  message: string,
  context: DeterministicContext,
): Promise<DeterministicResult> {
  const lower = message.toLowerCase();
  const restaurantSearch =
    /\brestaurants?\b|\bplaces?\s+to\s+eat\b|\bwhere\s+can\s+i\s+eat\b/.test(
      lower,
    );
  const city = extractCity(message, context);
  const cuisine = extractCuisine(message);
  const qTokens = stripCuisineTokens(foodTokens(message), cuisine).filter(
    (token) => !(token in CUISINES) && token !== "nearby" && token !== "near",
  );
  if (restaurantSearch) {
    const args: Record<string, unknown> = {};
    if (cuisine) args.cuisine = cuisine;
    const q = qTokens.filter((token) => token !== city.toLowerCase()).join(" ");
    if (q.length > 0 && q.length <= 100) args.q = q;
    const search = await runSearch(execute, message, context, args);
    if (search.error) {
      return { reply: `I couldn't search restaurants right now: ${search.error}.` };
    }
    if (search.restaurants.length === 0) {
      return {
        reply: await unavailableCuisineReply(
          execute,
          message,
          context,
          cuisine,
          city,
        ),
      };
    }
    return { reply: formatRestaurantResults(rankRestaurants(search.restaurants, message)) };
  }

  const conflict = requestedAllergenConflict(message, context.allergens);
  if (conflict) {
    return {
      reply: `I can't recommend dishes containing ${conflict} because your profile lists that allergen.`,
    };
  }
  const budget = extractBudget(message) ?? context.budget;
  const tokens = withoutProfileAllergenWords(
    stripCuisineTokens(foodTokens(message), cuisine),
    context.allergens,
  );
  const spice = spicePreference(message);
  const jainOnly = jainRequested(message);
  const vegOnly = vegRequested(message);
  const meal = mealContextFor(message, tokens, context);
  const search = await runSearch(execute, message, context, cuisine ? { cuisine } : {});
  if (search.error) {
    return { reply: `I couldn't search restaurants right now: ${search.error}.` };
  }
  if (search.restaurants.length === 0) {
    return {
      reply: await unavailableCuisineReply(
        execute,
        message,
        context,
        cuisine,
        city,
      ),
    };
  }
  const found: { dish: DishView; restaurant: RestaurantView }[] = [];
  for (const restaurant of rankRestaurants(search.restaurants, message).slice(0, 5)) {
    const menu = await loadMenu(execute, restaurant.id);
    for (const dish of menu.dishes) {
      if (dish.price > budget) continue;
      if (!profileAllows(context, dish, jainOnly || context.diet === "jain")) continue;
      if (vegOnly && dish.diet !== "veg") continue;
      if (tokens.length > 0 && !dishNameMatches(dish.name, tokens)) continue;
      found.push({ dish, restaurant });
    }
    if (found.length >= 5) break;
  }
  return {
    reply: formatDishResults(
      sortCandidates(found, tokens, spice, meal.period),
      meal.note,
    ),
  };
}

function extractOrderId(message: string, history: Array<{ role: string; content: string }>): string | null {
  const uuid =
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const direct = uuid.exec(message);
  if (direct) return direct[0];
  const labelled =
    /\b(?:order(?:\s+id)?|id)\s*[:#]?\s*([A-Za-z0-9_-]{6,64})\b/i.exec(message);
  if (labelled && !/^order$/i.test(labelled[1])) return labelled[1];
  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].role !== "assistant") continue;
    const previous = uuid.exec(history[index].content);
    if (previous) return previous[0];
  }
  return null;
}

export async function runDeterministicTurn(options: {
  message: string;
  history: GenieHistoryLike[];
  context: DeterministicContext;
  preview: DeterministicPreview | null;
  execute: DeterministicToolExecutor;
}): Promise<DeterministicResult | null> {
  const { message: rawMessage, history, context, preview, execute } = options;
  const message = canonicalizeGenieMessage(rawMessage).text;
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();

  if (EXPLICIT_YES.test(trimmed)) {
    if (!preview) {
      return {
        reply:
          "There is no active preview to confirm. Please preview your cart first.",
      };
    }
    const latestAssistant = [...history]
      .reverse()
      .find((entry) => entry.role === "assistant");
    if (
      preview.requiresHighValueAck === true &&
      !latestAssistant?.content.includes(
        "Reply yes again to confirm the high-value order",
      )
    ) {
      return {
        reply:
          "This order is above ₹2000 and needs a second confirmation. Reply yes again to confirm the high-value order.",
      };
    }
    const result = await execute("place_order", {
      confirmationId: preview.confirmationId,
      ...(preview.requiresHighValueAck === true
        ? { acknowledgeHighValue: true }
        : {}),
      ...(preview.overBudget === true
        ? { acknowledgeOverBudget: true }
        : {}),
    });
    if (result.status === 201 && isRecord(result.body) && isRecord(result.body.order)) {
      const order = result.body.order;
      const id = asString(order.id) ?? "unknown";
      const status = asString(order.status) ?? "placed";
      const eta = typeof order.etaMinutes === "number" ? order.etaMinutes : null;
      return {
        reply: `Order placed. Order ID: ${id}. Status: ${status}${
          eta === null ? "" : `, ETA ${eta} minutes`
        }.`,
      };
    }
    const error = errorText(result.body) ?? "the order was not placed";
    if (
      /confirmation|preview|expired|cart changed|cart is empty|acknowledge/i.test(
        error,
      )
    ) {
      return {
        reply: `I couldn't place the order: ${error}. Please review the cart and preview again.`,
      };
    }
    return { reply: `I couldn't place the order: ${error}.` };
  }
  if (/^\s*(yes|yeah|yep|yup)\b/i.test(trimmed)) {
    return {
      reply:
        'I will not place an order from a message that also changes the request. Say "yes" alone to confirm the current preview, or tell me the cart change first.',
    };
  }
  if (
    preview &&
    /^\s*(ok|okay|sure|maybe|perhaps|later|not now|no)\b/i.test(trimmed)
  ) {
    return {
      reply:
        "I can't place the order without an unambiguous yes. The preview is still waiting; reply yes to confirm or tell me what to change.",
    };
  }
  if (NEGATED_MUTATION_REQUEST.test(trimmed)) {
    return {
      reply:
        "Okay, I won't make that change. Tell me what you'd like to do instead.",
    };
  }

  if (/\bcancel\b.*\border\b/i.test(lower) || /\border\b.*\bcancel\b/i.test(lower)) {
    const orderId = extractOrderId(message, history);
    if (!orderId) return { reply: "Please share the order ID you want to cancel." };
    const result = await execute("cancel_order", { orderId });
    if (result.status === 200 && isRecord(result.body)) {
      return {
        reply: `Order ${asString(result.body.id) ?? orderId} has been cancelled.`,
      };
    }
    return {
      reply: `I couldn't cancel that order: ${errorText(result.body) ?? "cancellation failed"}.`,
    };
  }
  if (
    /\b(track|where\s+is\s+my\s+order|order\s+status|status\s+of\s+my\s+order)\b/i.test(
      lower,
    )
  ) {
    const orderId = extractOrderId(message, history);
    if (!orderId) return { reply: "Please share the order ID you want to track." };
    const result = await execute("track_order", { orderId });
    if (result.status === 200 && isRecord(result.body)) {
      return {
        reply: `Order ${asString(result.body.id) ?? orderId} status: ${asString(result.body.status) ?? "unknown"}.`,
      };
    }
    return {
      reply: `I couldn't track that order: ${errorText(result.body) ?? "lookup failed"}.`,
    };
  }

  const usualIntent = /\b(?:my\s+)?usual\b/i.test(lower);
  if (usualIntent) {
    const usualQuestion =
      /^\s*(?:what|which|show|list|see|tell|suggest|recommend)\b/i.test(trimmed) ||
      /\bwhat(?:'s| is)\b/i.test(lower);
    const usualOrderIntent =
      !usualQuestion &&
      /\b(?:order|reorder|add|get|build|again|want|crave|eat)\b/i.test(lower);
    return usualOrderIntent
      ? await handleOrderUsual(execute, context)
      : await handleUsualList(execute, context);
  }
  const reorderIntent =
    /\bre-?order\b/i.test(lower) ||
    /\b(?:usual|same)\b.*\b(?:again|as\s+last|last\s+time)\b/i.test(lower) ||
    /\b(?:last|previous)\s+order\s+again\b/i.test(lower);
  if (reorderIntent) {
    return await handleReorder(execute, message, context);
  }
  const lastOrderIntent =
    /\b(?:what\s+did\s+i\s+order|what\s+was\s+my\s+last\s+order|my\s+last\s+order|last\s+order|previous\s+order|order\s+history|my\s+orders)\b/i.test(
      lower,
    ) &&
    !/\b(?:track|where\s+is|cancel|status)\b/i.test(lower);
  if (lastOrderIntent) {
    return await handleLastOrder(execute, context);
  }

  const clearCartIntent =
    /\b(clear|empty)\b.*\bcart\b/i.test(lower) ||
    /\b(remove|delete)\s+(all|everything)\b/i.test(lower);
  if (clearCartIntent) {
    const result = await execute("clear_cart", {});
    if (result.status !== 200) {
      return {
        reply: `I couldn't clear the cart: ${errorText(result.body) ?? "request failed"}.`,
      };
    }
    const cart = parseCart(result.body);
    return {
      reply:
        cart && cart.items.length === 0
          ? "Cart cleared. Total ₹0."
          : cart
            ? formatCart(cart)
            : "Cart cleared.",
    };
  }

  const viewCartIntent =
    /\b(show|view|see|check|display)\b.*\bcart\b/i.test(lower) ||
    /\bwhat(?:'s| is)?\s+(in\s+)?my\s+cart\b/i.test(lower) ||
    /\bwhat(?:'s| is)\s+my\s+total\b/i.test(lower) ||
    /\bhow\s+much\b.*\b(cart|total|order)\b/i.test(lower);
  if (viewCartIntent) {
    const result = await execute("view_cart", {});
    const cart = parseCart(result.body);
    if (result.status !== 200 || !cart) {
      return {
        reply: `I couldn't read your cart: ${errorText(result.body) ?? "request failed"}.`,
      };
    }
    return { reply: formatCart(cart) };
  }

  const swapRequest = parseSwapRequest(trimmed);
  const swapIntent =
    swapRequest !== null &&
    (/\b(?:swap|replace|exchange)\b/i.test(lower) ||
      foodTokens(swapRequest.to).length > 0);
  if (swapIntent) {
    const cartResult = await execute("view_cart", {});
    const cart = parseCart(cartResult.body);
    if (cartResult.status !== 200 || !cart) {
      return {
        reply: `I couldn't read your cart: ${errorText(cartResult.body) ?? "request failed"}.`,
      };
    }
    return await handleSwap(execute, message, context, cart);
  }
  if (/\b(?:swap|replace|exchange)\b/i.test(lower)) {
    const cartResult = await execute("view_cart", {});
    const cart = parseCart(cartResult.body);
    if (cartResult.status !== 200 || !cart) {
      return {
        reply: `I couldn't read your cart: ${errorText(cartResult.body) ?? "request failed"}.`,
      };
    }
    if (cart.items.length === 0) {
      return {
        reply: "Your cart is empty. Tell me which dish to swap once you have added one.",
      };
    }
    const requested = trimmed
      .replace(/^.*?\b(?:swap|replace|exchange)\b/i, "")
      .replace(/^\s*(?:out|the|my|a|an)\s+/i, "")
      .trim();
    const selection = selectCartItem(cart, requested);
    if (selection.matches.length === 1) {
      return {
        reply: `What would you like instead of ${selection.matches[0].name}?`,
      };
    }
    if (selection.matches.length > 1) {
      return {
        reply:
          "Which cart item do you want to swap: " +
          selection.matches.map((item) => item.name).join(", ") +
          "?",
      };
    }
    return {
      reply:
        "Tell me what to swap and what you want instead, for example: swap the paneer for dal.",
    };
  }

  const jainCartIntent =
    /\bjain\b/i.test(lower) &&
    /\b(?:make|set|change|switch|convert|turn)\b/i.test(lower);
  if (jainCartIntent) {
    return await handleMakeCartJain(execute, context);
  }

  const addMoreIntent =
    /\badd\s+(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+)?more\b/i.test(
      trimmed,
    );
  if (addMoreIntent) {
    return await handleAddOneMore(execute, message, context);
  }

  if (isSameRestaurantIntent(trimmed)) {
    return await handleSameRestaurant(execute, message, context, history);
  }

  const previewIntent = /\b(preview|review|checkout)\b/i.test(lower);
  const cravingIntent =
    /\b(biryani|curry|dosa|idli|paneer|rice|noodles?|pizza|burger|sandwich|dessert|cake|sweet|thali|meal|dinner|lunch|breakfast|snack|chicken|mutton|fish|prawn|egg|roll|momos?|lassi|chai|coffee)\b/i.test(
      lower,
    ) &&
    !/^\s*(what|which|show|find|recommend|suggest|any|do you|is there|where|how)\b/i.test(
      trimmed,
    ) &&
    !/\b(restaurants?|places?\s+to\s+eat)\b/i.test(lower);
  const orderIntent =
    /\b(order|add|get\s+me|bring\s+me|hungry\s+for)\b/i.test(lower) ||
    (previewIntent && /\b(find|search|get|something|dish)\b/i.test(lower)) ||
    (cravingIntent && /\b(chicken|mutton|fish|prawn|egg|paneer|biryani|curry|dosa|idli|rice|noodles?)\b/i.test(lower));
  if (
    (previewIntent && !orderIntent) ||
    (/^\s*(show|view|see|check|open|give\s+me)?\s*(my\s+)?(order\s+)?preview\b/i.test(trimmed) &&
      !/\b(find|search|add|order\s+something)\b/i.test(lower))
  ) {
    const result = await execute("preview_order", {});
    if (result.status === 200 && isRecord(result.body)) {
      const preview = parsePreview(result.body);
      if (preview) {
        const menu = await loadMenu(execute, preview.restaurantId);
        return {
          reply: formatPreviewReply(preview, menu.restaurant),
        };
      }
    }
    const error = errorText(result.body) ?? "preview failed";
    if (error === "cart is empty") {
      return { reply: "Your cart is empty, so there is nothing to preview. Total ₹0." };
    }
    return { reply: `I couldn't preview the order: ${error}.` };
  }

  const cartEditIntent =
    /\b(reduce|decrease|lower|increase|raise|bump|set|change|make|update|remove|delete)\b/i.test(
      lower,
    ) &&
    !/\b(search|find|show\s+restaurants|order\s+something)\b/i.test(lower);
  if (cartEditIntent && !orderIntent) {
    const result = await execute("view_cart", {});
    const cart = parseCart(result.body);
    if (result.status !== 200 || !cart) {
      return {
        reply: `I couldn't read your cart: ${errorText(result.body) ?? "request failed"}.`,
      };
    }
    return await handleCartOperation(execute, message, cart);
  }
  if (
    cartEditIntent &&
    (/\bcart\b/i.test(lower) ||
      /\b(remove|delete|reduce|decrease|increase|make|set)\b/i.test(lower))
  ) {
    const result = await execute("view_cart", {});
    const cart = parseCart(result.body);
    if (result.status === 200 && cart) {
      if (
        /\b(reduce|decrease|lower|increase|raise|bump|remove|delete|make|set|change|update)\b/i.test(
          lower,
        ) &&
        (cart.items.length > 0 ||
          /\b(remove|delete|reduce|decrease|increase|make|set)\b/i.test(lower))
      ) {
        return await handleCartOperation(execute, message, cart);
      }
    }
  }

  if (orderIntent) {
    return await handleOrderFlow(execute, message, context);
  }

  const discoverIntent =
    /\b(find|show|search|recommend|suggest|options?|looking\s+for|want|need|got\s+any)\b/i.test(
      lower,
    ) ||
    /^\s*what(?:'s|s)?\b.*\b(?:best|top|recommend(?:ed|ation)?|suggest(?:ed|ion)?|options?)\b/i.test(
      trimmed,
    ) ||
    /^\s*which\b.*\b(?:best|top|recommend(?:ed|ation)?|suggest(?:ed|ion)?|options?)\b/i.test(
      trimmed,
    ) ||
    /^\s*(?:best|top)\b/i.test(trimmed) ||
    /\brestaurants?\b/i.test(lower) ||
    /\b(food|meal|dinner|lunch|breakfast|snack|dessert|sweets?)\b/i.test(lower);
  if (discoverIntent) {
    return await handleDiscovery(execute, message, context);
  }

  return null;
}

type GenieHistoryLike = { role: "user" | "assistant"; content: string };
