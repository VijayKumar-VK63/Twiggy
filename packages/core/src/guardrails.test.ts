import { describe, expect, it } from "vitest";
import {
  allowedDishDiets,
  checkDishForProfile,
  isOverBudget,
  type GuardDish,
  type Profile,
} from "./index.js";

function profile(overrides: Partial<Profile> = {}): Profile {
  return {
    diet: "veg",
    allergens: [],
    budget: 500,
    ...overrides,
  };
}

function dish(overrides: Partial<GuardDish> = {}): GuardDish {
  return {
    diet: "veg",
    jainFriendly: true,
    allergens: [],
    ...overrides,
  };
}

describe("allowedDishDiets", () => {
  it("returns the exact allowed diets for each profile diet", () => {
    expect(allowedDishDiets("veg")).toEqual(["veg"]);
    expect(allowedDishDiets("jain")).toEqual(["veg"]);
    expect(allowedDishDiets("eggetarian")).toEqual(["veg", "egg"]);
    expect(allowedDishDiets("nonveg")).toEqual(["veg", "egg", "nonveg"]);
  });
});

describe("checkDishForProfile", () => {
  it("rejects egg and nonveg dishes for a veg profile with rule diet", () => {
    expect(
      checkDishForProfile(profile({ diet: "veg" }), dish({ diet: "egg" })),
    ).toEqual({
      ok: false,
      rule: "diet",
      detail: "veg profile cannot order egg dish",
    });
    expect(
      checkDishForProfile(profile({ diet: "veg" }), dish({ diet: "nonveg" })),
    ).toEqual({
      ok: false,
      rule: "diet",
      detail: "veg profile cannot order nonveg dish",
    });
  });

  it("rejects a veg dish that is not Jain-friendly for a jain profile", () => {
    expect(
      checkDishForProfile(
        profile({ diet: "jain" }),
        dish({ diet: "veg", jainFriendly: false }),
      ),
    ).toEqual({
      ok: false,
      rule: "jain",
      detail: "dish is not Jain-friendly",
    });
  });

  it("accepts a Jain-friendly veg dish for a jain profile", () => {
    expect(
      checkDishForProfile(
        profile({ diet: "jain" }),
        dish({ diet: "veg", jainFriendly: true }),
      ),
    ).toEqual({ ok: true });
  });

  it("rejects a nonveg dish for a jain profile with rule diet, not jain", () => {
    expect(
      checkDishForProfile(
        profile({ diet: "jain" }),
        dish({ diet: "nonveg", jainFriendly: false }),
      ),
    ).toEqual({
      ok: false,
      rule: "diet",
      detail: "jain profile cannot order nonveg dish",
    });
  });

  it("allows veg and egg but rejects nonveg for an eggetarian profile", () => {
    expect(
      checkDishForProfile(profile({ diet: "eggetarian" }), dish({ diet: "veg" })),
    ).toEqual({ ok: true });
    expect(
      checkDishForProfile(profile({ diet: "eggetarian" }), dish({ diet: "egg" })),
    ).toEqual({ ok: true });
    expect(
      checkDishForProfile(
        profile({ diet: "eggetarian" }),
        dish({ diet: "nonveg" }),
      ),
    ).toEqual({
      ok: false,
      rule: "diet",
      detail: "eggetarian profile cannot order nonveg dish",
    });
  });

  it("allows veg, egg, and nonveg dishes for a nonveg profile", () => {
    for (const diet of ["veg", "egg", "nonveg"] as const) {
      expect(
        checkDishForProfile(profile({ diet: "nonveg" }), dish({ diet })),
      ).toEqual({ ok: true });
    }
  });

  it("rejects a dish containing a profile allergen", () => {
    expect(
      checkDishForProfile(
        profile({ allergens: ["peanut"] }),
        dish({ allergens: ["dairy", "peanut"] }),
      ),
    ).toEqual({
      ok: false,
      rule: "allergen",
      detail: "dish contains peanut",
    });
  });

  it("accepts a dish with no overlapping profile allergens", () => {
    expect(
      checkDishForProfile(
        profile({ allergens: ["peanut"] }),
        dish({ allergens: ["dairy"] }),
      ),
    ).toEqual({ ok: true });
  });

  it("reports the alphabetically first conflicting allergen", () => {
    expect(
      checkDishForProfile(
        profile({ allergens: ["peanut", "dairy"] }),
        dish({ allergens: ["peanut", "dairy"] }),
      ),
    ).toEqual({
      ok: false,
      rule: "allergen",
      detail: "dish contains dairy",
    });
  });

  it("treats an empty dish allergen list as passing the allergen rule", () => {
    // Empty means no recorded allergen, not verified allergen-free.
    expect(
      checkDishForProfile(
        profile({ allergens: ["peanut"] }),
        dish({ allergens: [] }),
      ),
    ).toEqual({ ok: true });
  });
});

describe("isOverBudget", () => {
  it("is true only when the total is strictly greater than the budget", () => {
    expect(isOverBudget(500, 500)).toBe(false);
    expect(isOverBudget(501, 500)).toBe(true);
    expect(isOverBudget(0, 500)).toBe(false);
  });
});
