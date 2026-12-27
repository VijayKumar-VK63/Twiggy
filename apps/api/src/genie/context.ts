import { localMinuteOfDay } from "@twiggy/core";

export const MEAL_PERIODS = [
  "breakfast",
  "lunch",
  "snack",
  "dinner",
  "late_night",
] as const;

export type MealPeriod = (typeof MEAL_PERIODS)[number];

export const MEAL_LABELS: Record<MealPeriod, string> = {
  breakfast: "breakfast",
  lunch: "lunch",
  snack: "snack",
  dinner: "dinner",
  late_night: "late-night",
};

const MEAL_KEYWORDS: Record<MealPeriod, string[]> = {
  breakfast: [
    "idli",
    "dosa",
    "upma",
    "vada",
    "paratha",
    "poha",
    "uttapam",
    "appam",
    "poori",
    "toast",
    "omelette",
    "omelet",
    "pancake",
    "chai",
    "tea",
    "coffee",
    "khichdi",
  ],
  lunch: [
    "thali",
    "biryani",
    "rice",
    "roti",
    "curry",
    "dal",
    "paneer",
    "chicken",
    "mutton",
    "fish",
    "prawn",
    "tikka",
    "masala",
    "kofta",
    "bhaji",
    "rogan",
    "kadai",
    "butter",
    "combo",
  ],
  snack: [
    "samosa",
    "vada",
    "pav",
    "puri",
    "chaat",
    "roll",
    "sandwich",
    "noodles",
    "manchurian",
    "pakora",
    "momos",
    "bhel",
    "dabeli",
    "crispy",
  ],
  dinner: [
    "biryani",
    "curry",
    "thali",
    "rice",
    "roti",
    "dal",
    "paneer",
    "chicken",
    "mutton",
    "fish",
    "prawn",
    "noodles",
    "manchurian",
    "kadai",
    "kofta",
    "rogan",
    "butter",
    "masala",
    "soup",
  ],
  late_night: [
    "noodles",
    "pizza",
    "biryani",
    "roll",
    "sandwich",
    "manchurian",
    "fried rice",
    "dessert",
    "brownie",
    "momos",
    "maggi",
  ],
};

export function mealPeriodAt(minuteOfDay: number): MealPeriod {
  const normalized = ((minuteOfDay % 1440) + 1440) % 1440;
  if (normalized >= 5 * 60 && normalized < 11 * 60) return "breakfast";
  if (normalized >= 11 * 60 && normalized < 15 * 60) return "lunch";
  if (normalized >= 15 * 60 && normalized < 18 * 60) return "snack";
  if (normalized >= 18 * 60 && normalized < 23 * 60) return "dinner";
  return "late_night";
}

export function mealPeriodFor(
  now: Date,
  timeZone = "Asia/Kolkata",
): MealPeriod {
  return mealPeriodAt(localMinuteOfDay(now, timeZone));
}

export function greetingFor(
  now: Date,
  timeZone = "Asia/Kolkata",
): string {
  const hour = Math.floor(localMinuteOfDay(now, timeZone) / 60);
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}

export function requestedMealPeriod(message: string): MealPeriod | null {
  const lower = message.toLowerCase();
  if (/\b(?:breakfast|brunch)\b/.test(lower)) return "breakfast";
  if (/\blunch\b/.test(lower)) return "lunch";
  if (/\b(?:evening\s+snack|snacks?|tea\s+time)\b/.test(lower)) return "snack";
  if (/\b(?:dinner|supper)\b/.test(lower)) return "dinner";
  if (/\b(?:late[- ]night|midnight|after\s+midnight)\b/.test(lower)) {
    return "late_night";
  }
  return null;
}

export function mealPreferenceScore(
  dishName: string,
  period: MealPeriod,
): number {
  const normalized = dishName.toLowerCase();
  const keywords = MEAL_KEYWORDS[period];
  let score = 0;
  for (const keyword of keywords) {
    if (normalized.includes(keyword)) score += 1;
  }
  if (period === "breakfast" && /\b(?:dessert|brownie|gulab|rasmalai|custard|chikki)\b/.test(normalized)) {
    score -= 1;
  }
  if (period === "dinner" || period === "late_night") {
    if (/\b(?:rice|biryani|noodles|curry|thali|dal|roti|paneer|chicken|mutton|fish|prawn)\b/.test(normalized)) {
      score += 1;
    }
  }
  return Math.max(0, Math.min(score, 3));
}
