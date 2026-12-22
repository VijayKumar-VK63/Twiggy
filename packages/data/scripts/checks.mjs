import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, "../fixtures");

const restaurants = JSON.parse(
  readFileSync(resolve(fixtures, "restaurants.json"), "utf8"),
);
const dishes = JSON.parse(readFileSync(resolve(fixtures, "dishes.json"), "utf8"));

const lines = [];
const push = (...items) => lines.push(...items);

push("## Targeted checks", "");

const descriptionIds = ["R023", "R041", "R058", "R096", "R111", "R118"];
push("### A. Full verbatim restaurant descriptions", "");
for (const id of descriptionIds) {
  const row = restaurants.find((entry) => entry.id === id);
  push(`- ${id}: ${row.description}`);
}
push("");

const meatWords = [
  "chicken",
  "mutton",
  "lamb",
  "beef",
  "pork",
  "prawn",
  "shrimp",
  "crab",
  "fish",
  "egg",
  "omelette",
  "keema",
  "kebab",
  "bacon",
  "ham",
  "meat",
];
const vegNameMatches = dishes
  .filter((row) => row.veg_type === "veg")
  .map((row) => {
    const name = String(row.name).toLowerCase();
    return {
      id: row.id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      matched: meatWords.filter((word) => name.includes(word)),
    };
  })
  .filter((entry) => entry.matched.length > 0);
push("### B. Diet-vs-name check (veg_type \"veg\" with meat words in name)", "");
push(`- Total matches: ${vegNameMatches.length}`);
for (const row of vegNameMatches) {
  push(
    `- ${row.id} | ${row.restaurant_id} | ${row.name} | matched: ${row.matched.join(", ")}`,
  );
}
push("");

const hasAllergen = (row, allergen) =>
  Array.isArray(row.allergens) && row.allergens.includes(allergen);
const vegWithEgg = dishes.filter(
  (row) => row.veg_type === "veg" && hasAllergen(row, "egg"),
);
const nonvegWithEgg = dishes.filter(
  (row) => row.veg_type === "nonveg" && hasAllergen(row, "egg"),
);
const eggWithoutEggAllergen = dishes.filter(
  (row) => row.veg_type === "egg" && !hasAllergen(row, "egg"),
);
const vegWithShellfish = dishes.filter(
  (row) => row.veg_type === "veg" && hasAllergen(row, "shellfish"),
);
push("### C. Egg consistency", "");
push(`- veg_type "veg" with "egg" in allergens: ${vegWithEgg.length}`);
push(`- veg_type "nonveg" with "egg" in allergens: ${nonvegWithEgg.length}`);
push(
  `- veg_type "egg" WITHOUT "egg" in allergens: ${eggWithoutEggAllergen.length}`,
);
if (eggWithoutEggAllergen.length < 20) {
  push(
    `  - ids: ${eggWithoutEggAllergen.map((row) => row.id).join(", ") || "none"}`,
  );
}
push(`- veg_type "veg" with "shellfish" in allergens: ${vegWithShellfish.length}`, "");

const fishDishes = dishes.filter((row) =>
  String(row.name).toLowerCase().includes("fish"),
);
const countBy = (rows, fn) => {
  const counts = {};
  for (const row of rows) {
    const raw = fn(row);
    const key = typeof raw === "string" ? raw : JSON.stringify(raw);
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
};
const fishVegTypes = countBy(fishDishes, (row) => row.veg_type);
const fishAllergens = {};
for (const row of fishDishes) {
  const allergens = Array.isArray(row.allergens) ? row.allergens : [];
  if (allergens.length === 0) {
    fishAllergens["[]"] = (fishAllergens["[]"] || 0) + 1;
    continue;
  }
  const key = JSON.stringify(allergens);
  fishAllergens[key] = (fishAllergens[key] || 0) + 1;
}
const fishRestaurantIds = [...new Set(fishDishes.map((row) => row.restaurant_id))];
const fishNames = [...new Set(fishDishes.map((row) => row.name))];
push('### D. Fish Fry check (name contains "Fish")', "");
push(`- Total dishes: ${fishDishes.length}`);
push("- veg_type distribution:");
for (const [value, count] of Object.entries(fishVegTypes).sort(([a], [b]) =>
  a.localeCompare(b),
)) {
  push(`  - ${value}: ${count}`);
}
push("- allergens distribution:");
for (const [value, count] of Object.entries(fishAllergens).sort(([a], [b]) =>
  a.localeCompare(b),
)) {
  push(`  - ${value}: ${count}`);
}
push(
  `- distinct restaurant_ids (${fishRestaurantIds.length}): ${fishRestaurantIds.join(", ")}`,
);
push(`- distinct full names (${fishNames.length}): ${fishNames.join(" | ")}`, "");

const midnightCrossing = restaurants.filter((row) => {
  const raw = row.open_hours;
  if (typeof raw !== "string" || !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(raw)) {
    return false;
  }
  const [open, close] = raw.split("-");
  return close < open;
});
push("### E. Restaurants with midnight-crossing hours", "");
for (const row of midnightCrossing) {
  push(`- ${row.id} | open_hours: ${row.open_hours} | is_open: ${row.is_open}`);
}
push("");

const closedRestaurants = restaurants.filter((row) => row.is_open === false);
push("### F. Restaurants with is_open false", "");
for (const row of closedRestaurants) {
  push(`- ${row.id} | open_hours: ${row.open_hours}`);
}

console.log(lines.join("\n"));
