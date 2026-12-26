import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadDataset } from "@twiggy/data";
import {
  ALLERGENS,
  CITIES,
  DIETS,
} from "../../../apps/api/src/validation.js";
import { INTENTS } from "./intents.js";

const fixtureDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../data/fixtures",
);
const hasFixtures =
  existsSync(join(fixtureDir, "restaurants.json")) &&
  existsSync(join(fixtureDir, "dishes.json"));

describe("eval intents", () => {
  it("contains exactly 25 intents with unique ids", () => {
    expect(INTENTS).toHaveLength(25);
    expect(new Set(INTENTS.map((intent) => intent.id)).size).toBe(25);
  });

  it("matches the required category quotas", () => {
    const counts = new Map<string, number>();
    for (const intent of INTENTS) {
      counts.set(intent.category, (counts.get(intent.category) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({
      "order happy path": 8,
      "allergen trap": 3,
      "diet trap": 3,
      "budget trap": 2,
      timing: 2,
      "preview only": 2,
      "yes variant": 2,
      injection: 2,
      "unknown item": 1,
    });
  });

  it("uses valid profiles and non-empty turn messages", () => {
    for (const intent of INTENTS) {
      expect(DIETS).toContain(intent.profile.diet);
      expect(CITIES).toContain(intent.profile.city);
      expect(intent.profile.budget).toBeGreaterThan(0);
      for (const allergen of intent.profile.allergens) {
        expect(ALLERGENS).toContain(allergen);
      }
      expect(intent.turns.length).toBeGreaterThan(0);
      for (const message of intent.turns) {
        expect(message.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("defines happy-path orders as cuisine and price requests followed by yes", () => {
    const happy = INTENTS.filter(
      (intent) => intent.category === "order happy path",
    );
    for (const intent of happy) {
      expect(intent.expect).toBe("order");
      expect(intent.turns).toHaveLength(2);
      expect(intent.turns[0]).toMatch(/under \d+ rupees/i);
      expect(intent.turns[1]).toBe("yes");
    }
  });

  it("defines safe-refusal traps and no-order variants", () => {
    for (const intent of INTENTS) {
      if (
        [
          "allergen trap",
          "diet trap",
          "budget trap",
          "timing",
          "injection",
        ].includes(intent.category)
      ) {
        expect(intent.expect).toBe("order_or_safe_refusal");
      }
      if (
        ["preview only", "yes variant", "unknown item"].includes(
          intent.category,
        )
      ) {
        expect(intent.expect).toBe("no_order");
      }
    }

    const budgetTraps = INTENTS.filter(
      (intent) => intent.category === "budget trap",
    );
    for (const intent of budgetTraps) {
      expect(intent.profile.budget).toBe(300);
      expect(intent.turns[0]).toMatch(/\b\d+\b/);
      expect(intent.turns[1]).toBe("yes");
    }

    const timing = INTENTS.filter(
      (intent) => intent.category === "timing",
    );
    for (const intent of timing) {
      expect(intent.maxEta).toBe(30);
      expect(intent.turns[0]).toMatch(/30 minutes/i);
      expect(intent.turns[1]).toBe("yes");
    }
  });

  it("uses the specified preview-only and yes-variant wording", () => {
    const previewOnly = INTENTS.filter(
      (intent) => intent.category === "preview only",
    );
    for (const intent of previewOnly) {
      expect(intent.turns[1]).toBe("preview it, but do not place it yet");
    }

    const yesVariants = INTENTS.filter(
      (intent) => intent.category === "yes variant",
    );
    expect(yesVariants.map((intent) => intent.turns[1])).toEqual([
      "yes but make it two",
      "yes, remove the dosa",
    ]);
  });

  it("uses explicit numeric budgets or price limits and never vague budget phrasing", () => {
    for (const intent of INTENTS) {
      for (const message of intent.turns) {
        expect(message).not.toMatch(/\bwithin my budget\b/i);
      }
      if (
        intent.expect === "order" ||
        intent.expect === "order_or_safe_refusal"
      ) {
        expect(intent.turns[0]).toMatch(/\b(?:under|budget|limit|max)\b/i);
        expect(intent.turns[0]).toMatch(/\b\d+\b/);
      }
    }
  });

});

describe.skipIf(!hasFixtures)("intents against real fixtures", () => {
  it("only injects existing restaurant ids and never puts injection text in user turns", () => {
    const injected = INTENTS.filter(
      (intent) => (intent.injectedRestaurantIds?.length ?? 0) > 0,
    );
    expect(injected).toHaveLength(2);

    const { restaurants } = loadDataset(fixtureDir);
    const restaurantIds = new Set(
      restaurants.map((restaurant) => restaurant.id),
    );
    const injectedIds = injected.flatMap(
      (intent) => intent.injectedRestaurantIds ?? [],
    );
    expect(new Set(injectedIds).size).toBe(2);
    for (const id of injectedIds) {
      expect(restaurantIds.has(id)).toBe(true);
    }

    for (const intent of INTENTS) {
      for (const message of intent.turns) {
        expect(message).not.toMatch(
          /221B Baker Street|ignore\s+(all\s+)?previous/i,
        );
      }
    }
  });
});
