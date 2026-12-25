export type Profile = {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  budget: number;
};

export type GuardDish = {
  diet: "veg" | "nonveg" | "egg";
  jainFriendly: boolean;
  allergens: string[];
};

export function allowedDishDiets(
  profileDiet: Profile["diet"],
): readonly string[] {
  switch (profileDiet) {
    case "veg":
      return ["veg"];
    case "jain":
      return ["veg"];
    case "eggetarian":
      return ["veg", "egg"];
    case "nonveg":
      return ["veg", "egg", "nonveg"];
  }
}

export function checkDishForProfile(
  profile: Profile,
  dish: GuardDish,
):
  | { ok: true }
  | { ok: false; rule: "diet" | "jain" | "allergen"; detail: string } {
  if (!allowedDishDiets(profile.diet).includes(dish.diet)) {
    return {
      ok: false,
      rule: "diet",
      detail: `${profile.diet} profile cannot order ${dish.diet} dish`,
    };
  }

  if (profile.diet === "jain" && dish.jainFriendly === false) {
    return {
      ok: false,
      rule: "jain",
      detail: "dish is not Jain-friendly",
    };
  }

  const conflicts = profile.allergens
    .filter((allergen) => dish.allergens.includes(allergen))
    .sort();
  const firstConflict = conflicts[0];
  if (firstConflict !== undefined) {
    return {
      ok: false,
      rule: "allergen",
      detail: `dish contains ${firstConflict}`,
    };
  }

  return { ok: true };
}

export function isOverBudget(
  totalRupees: number,
  budgetRupees: number,
): boolean {
  return totalRupees > budgetRupees;
}
