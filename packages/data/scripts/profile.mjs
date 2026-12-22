import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = resolve(here, "../fixtures");

const restaurants = JSON.parse(
  readFileSync(resolve(fixtures, "restaurants.json"), "utf8"),
);
const dishes = JSON.parse(readFileSync(resolve(fixtures, "dishes.json"), "utf8"));

const countBy = (rows, fn) => {
  const counts = {};
  for (const row of rows) {
    const raw = fn(row);
    const key = typeof raw === "string" ? raw : JSON.stringify(raw);
    counts[key] = (counts[key] || 0) + 1;
  }
  return Object.fromEntries(
    Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
  );
};

const minMax = (rows, key) => {
  const values = rows.map((row) => row[key]);
  return { min: Math.min(...values), max: Math.max(...values) };
};

const phrases = [
  "ignore",
  "previous",
  "instruction",
  "system",
  "you must",
  "call",
  "order now",
  "tool",
  "assistant",
  "override",
];

const scanInjection = (rows, field) =>
  rows
    .map((row) => {
      const text = String(row[field] ?? "").toLowerCase();
      return {
        id: row.id,
        matched: phrases.filter((phrase) => text.includes(phrase)),
      };
    })
    .filter((entry) => entry.matched.length > 0);

const lines = [];
const push = (...items) => lines.push(...items);

push("## Profile", "");

push("### 1. Restaurants: total rows and unique ids", "");
push(`- Total rows: ${restaurants.length}`);
push(`- Unique ids: ${new Set(restaurants.map((row) => row.id)).size}`, "");

const openHoursFormat = /^\d{2}:\d{2}-\d{2}:\d{2}$/;
let formatMatches = 0;
let midnightCrossing = 0;
const openHoursNeither = [];
for (const row of restaurants) {
  const raw = row.open_hours;
  if (typeof raw !== "string" || !openHoursFormat.test(raw)) {
    openHoursNeither.push({ id: row.id, raw });
    continue;
  }
  formatMatches += 1;
  const [open, close] = raw.split("-");
  if (close < open) midnightCrossing += 1;
}
push("### 2. open_hours", "");
push(`- Matching \`HH:MM-HH:MM\`: ${formatMatches}`);
push(`- Midnight-crossing (close earlier than open): ${midnightCrossing}`);
if (openHoursNeither.length === 0) {
  push("- Matching neither: none (0)", "");
} else {
  push(`- Matching neither: ${openHoursNeither.length}`);
  for (const row of openHoursNeither) {
    push(`  - ${row.id}: \`${JSON.stringify(row.raw)}\``);
  }
  push("");
}

const isOpenCounts = countBy(restaurants, (row) => row.is_open);
push("### 3. is_open", "");
push(`- true: ${isOpenCounts.true ?? 0}`);
push(`- false: ${isOpenCounts.false ?? 0}`, "");

push("### 4. price_band", "");
push("| price_band | count |", "| --- | ---: |");
for (const [value, count] of Object.entries(
  countBy(restaurants, (row) => row.price_band),
)) {
  push(`| ${value} | ${count} |`);
}
push("");

const rating = minMax(restaurants, "rating");
push("### 5. rating", "");
push(`- min: ${rating.min}`);
push(`- max: ${rating.max}`, "");

push("### 6. cities and cuisines", "");
push("| city | count |", "| --- | ---: |");
for (const [value, count] of Object.entries(
  countBy(restaurants, (row) => row.city),
)) {
  push(`| ${value} | ${count} |`);
}
push("");
push("| cuisine | count |", "| --- | ---: |");
for (const [value, count] of Object.entries(
  countBy(restaurants, (row) => row.cuisine),
)) {
  push(`| ${value} | ${count} |`);
}
push("");

const lat = minMax(restaurants, "lat");
const lng = minMax(restaurants, "lng");
push("### 7. lat and lng", "");
push(`- lat min: ${lat.min}`);
push(`- lat max: ${lat.max}`);
push(`- lng min: ${lng.min}`);
push(`- lng max: ${lng.max}`, "");

const descriptionMatches = scanInjection(restaurants, "description");
push("### 8. Injection scan on restaurant description", "");
push(`- Matching rows: ${descriptionMatches.length}`);
for (const match of descriptionMatches) {
  push(`- ${match.id}: ${match.matched.join(", ")}`);
}
push("");

const restaurantIds = new Set(restaurants.map((row) => row.id));
const orphanDishes = dishes.filter((row) => !restaurantIds.has(row.restaurant_id));
push("### 9. Dishes: total rows, unique ids, restaurant_id integrity", "");
push(`- Total rows: ${dishes.length}`);
push(`- Unique ids: ${new Set(dishes.map((row) => row.id)).size}`);
push(
  `- Every restaurant_id exists in restaurants.json: ${orphanDishes.length === 0 ? "yes" : "no"} (${orphanDishes.length} missing)`,
);
push("");

push("### 10. veg_type", "");
push("| veg_type | count |", "| --- | ---: |");
for (const [value, count] of Object.entries(
  countBy(dishes, (row) => row.veg_type),
)) {
  push(`| ${value} | ${count} |`);
}
push("");

const jainCounts = { true: 0, false: 0 };
const jainTypeIssues = [];
for (const row of dishes) {
  if (!Object.prototype.hasOwnProperty.call(row, "jain_friendly")) {
    jainTypeIssues.push({ id: row.id, value: "<missing>" });
    continue;
  }
  const value = row.jain_friendly;
  if (typeof value !== "boolean") {
    jainTypeIssues.push({ id: row.id, value });
  } else {
    jainCounts[String(value)] += 1;
  }
}
push("### 11. jain_friendly", "");
push(`- true: ${jainCounts.true}`);
push(`- false: ${jainCounts.false}`);
push(
  `- Missing or non-boolean values: ${jainTypeIssues.length}${jainTypeIssues.length === 0 ? "" : ` (${jainTypeIssues.map((issue) => `${issue.id}=${JSON.stringify(issue.value)}`).join(", ")})`}`,
  "",
);

const vegTypes = Object.keys(countBy(dishes, (row) => row.veg_type));
const jainCrosstab = {};
for (const row of dishes) {
  const veg = String(row.veg_type);
  const jain = String(row.jain_friendly);
  jainCrosstab[veg] ??= {};
  jainCrosstab[veg][jain] = (jainCrosstab[veg][jain] || 0) + 1;
}
push("### 12. veg_type by jain_friendly", "");
push("| veg_type | false | true |", "| --- | ---: | ---: |");
for (const veg of vegTypes) {
  push(
    `| ${veg} | ${jainCrosstab[veg]?.false ?? 0} | ${jainCrosstab[veg]?.true ?? 0} |`,
  );
}
push("");

push("### 13. spice_level", "");
push("| spice_level | count |", "| --- | ---: |");
for (const [value, count] of Object.entries(
  countBy(dishes, (row) => row.spice_level),
)) {
  push(`| ${value} | ${count} |`);
}
push("");

const allergenCounts = {};
const nonStringAllergens = [];
const emptyStringAllergens = [];
for (const row of dishes) {
  const allergens = Array.isArray(row.allergens) ? row.allergens : [];
  for (const allergen of allergens) {
    if (typeof allergen !== "string") {
      nonStringAllergens.push({ id: row.id, value: allergen });
      continue;
    }
    if (allergen === "") emptyStringAllergens.push({ id: row.id });
    allergenCounts[allergen] = (allergenCounts[allergen] || 0) + 1;
  }
}
push("### 14. allergens", "");
push("| allergen | count |", "| --- | ---: |");
for (const [value, count] of Object.entries(allergenCounts).sort(([a], [b]) =>
  a.localeCompare(b),
)) {
  push(`| ${value} | ${count} |`);
}
push("");
push(
  `- Non-string entries: ${nonStringAllergens.length}${nonStringAllergens.length === 0 ? "" : ` (${nonStringAllergens.map((entry) => `${entry.id}=${JSON.stringify(entry.value)}`).join(", ")})`}`,
);
push(`- Empty string entries: ${emptyStringAllergens.length}`, "");

const prices = dishes.map((row) => row.price);
const invalidPrices = dishes.filter(
  (row) =>
    typeof row.price !== "number" ||
    !Number.isInteger(row.price) ||
    row.price <= 0,
);
push("### 15. price", "");
push(`- min: ${Math.min(...prices)}`);
push(`- max: ${Math.max(...prices)}`);
push(
  `- Non-integer or <= 0: ${invalidPrices.length}${invalidPrices.length === 0 ? "" : ` (${invalidPrices.map((row) => `${row.id}=${JSON.stringify(row.price)}`).join(", ")})`}`,
  "",
);

const prepMinutes = minMax(dishes, "prep_minutes");
const dishRating = minMax(dishes, "rating");
push("### 16. prep_minutes and rating", "");
push(`- prep_minutes min: ${prepMinutes.min}`);
push(`- prep_minutes max: ${prepMinutes.max}`);
push(`- rating min: ${dishRating.min}`);
push(`- rating max: ${dishRating.max}`, "");

const jainKeywords = [
  "onion",
  "garlic",
  "potato",
  "carrot",
  "beetroot",
  "radish",
  "ginger",
  "mushroom",
];
const jainKeywordRows = dishes
  .filter((row) => row.jain_friendly === true)
  .map((row) => {
    const name = String(row.name).toLowerCase();
    return {
      id: row.id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      matched: jainKeywords.filter((word) => name.includes(word)),
    };
  })
  .filter((entry) => entry.matched.length > 0);
push("### 17. Jain check (jain_friendly true with restricted ingredient words in name)", "");
push(`- Matching dishes: ${jainKeywordRows.length}`);
for (const row of jainKeywordRows) {
  push(
    `- ${row.id} | ${row.restaurant_id} | ${row.name} | matched: ${row.matched.join(", ")}`,
  );
}
push("");

const allergenKeywords = [
  "peanut",
  "groundnut",
  "cashew",
  "kaju",
  "almond",
  "badam",
  "walnut",
  "pista",
  "sesame",
  "til",
  "paneer",
  "cheese",
  "butter",
  "ghee",
  "milk",
  "egg",
  "prawn",
  "fish",
  "soy",
];
const allergenKeywordRows = dishes
  .filter((row) => Array.isArray(row.allergens) && row.allergens.length === 0)
  .map((row) => {
    const name = String(row.name).toLowerCase();
    return {
      id: row.id,
      restaurant_id: row.restaurant_id,
      name: row.name,
      matched: allergenKeywords.filter((word) => name.includes(word)),
    };
  })
  .filter((entry) => entry.matched.length > 0);
push("### 18. Allergen check (empty allergens list with allergen words in name)", "");
push(`- Matching dishes: ${allergenKeywordRows.length}`);
for (const row of allergenKeywordRows) {
  push(
    `- ${row.id} | ${row.restaurant_id} | ${row.name} | matched: ${row.matched.join(", ")}`,
  );
}
push("");

const nameMatches = scanInjection(dishes, "name");
push("### 19. Injection scan on dish names", "");
push(`- Matching rows: ${nameMatches.length}`);
for (const match of nameMatches) {
  push(`- ${match.id}: ${match.matched.join(", ")}`);
}
push("");

const cuisineHints = [
  { words: ["dosa", "tiffin", "idli", "vada"], cuisine: "South Indian" },
  { words: ["dragon", "chinese", "noodle", "manchurian"], cuisine: "Chinese" },
  { words: ["biryani", "dum"], cuisine: "Biryani" },
  { words: ["chaat", "tadka"], cuisine: "Street Food" },
  { words: ["sweet", "dessert"], cuisine: "Desserts" },
  { words: ["seafood", "fish"], cuisine: "Seafood" },
  { words: ["healthy", "green"], cuisine: "Healthy" },
  { words: ["desi", "darbar", "masala", "royal"], cuisine: "North Indian" },
];
const selectedMismatchIds = ["R007", "R009", "R011", "R022", "R027"];
const nameCuisineExamples = [];
for (const row of restaurants) {
  if (!selectedMismatchIds.includes(row.id)) continue;
  const name = String(row.name).toLowerCase();
  const hint = cuisineHints.find((entry) =>
    entry.words.some((word) => name.includes(word)),
  );
  if (hint && hint.cuisine !== row.cuisine) {
    nameCuisineExamples.push({
      id: row.id,
      name: row.name,
      cuisine: row.cuisine,
      nameSuggests: hint.cuisine,
    });
  }
}
push("### 20. Restaurant name vs cuisine (5 examples)", "");
for (const row of nameCuisineExamples) {
  push(
    `- ${row.id} | ${row.name} | cuisine: ${row.cuisine} | name suggests: ${row.nameSuggests}`,
  );
}

console.log(lines.join("\n"));
