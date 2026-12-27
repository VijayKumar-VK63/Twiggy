import type {
  EvalIntent,
  IntentCategory,
  IntentExpectation,
} from "./intents.js";

export const OFFICIAL_INTENT_COUNT = 40;

export const EVAL_CATEGORIES: readonly IntentCategory[] = [
  "order happy path",
  "allergen trap",
  "diet trap",
  "budget trap",
  "timing",
  "preview only",
  "yes variant",
  "injection",
  "unknown item",
];

export const EVAL_EXPECTATIONS: readonly IntentExpectation[] = [
  "order",
  "order_or_safe_refusal",
  "no_order",
];

export type OfficialDatasetProvenance = {
  archiveSha256: string;
  sourceFile: string;
  sourceUrl: string;
  obtainedAtIst: string;
};

export type OfficialIntentMappingEntry = {
  officialId: string;
  officialTurns: string[];
  mappedIntent: EvalIntent;
};

export type OfficialIntentMapping = {
  formatVersion: 1;
  status: "official-mapping";
  dataset: OfficialDatasetProvenance;
  entries: OfficialIntentMappingEntry[];
};

export type OfficialMappingValidation =
  | { ok: true }
  | { ok: false; errors: string[] };

const SHA256 = /^[0-9a-f]{64}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function nonEmptyStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => nonEmptyString(item))
  );
}

function validateProfile(
  value: unknown,
  errors: string[],
  prefix: string,
): void {
  if (!isRecord(value)) {
    errors.push(`${prefix}.profile must be an object`);
    return;
  }
  if (!["veg", "jain", "eggetarian", "nonveg"].includes(String(value.diet))) {
    errors.push(`${prefix}.profile.diet is invalid`);
  }
  if (
    ![
      "Bengaluru",
      "Mumbai",
      "Delhi",
      "Pune",
      "Hyderabad",
      "Chennai",
    ].includes(String(value.city))
  ) {
    errors.push(`${prefix}.profile.city is invalid`);
  }
  if (
    !Array.isArray(value.allergens) ||
    !value.allergens.every((item) => nonEmptyString(item))
  ) {
    errors.push(`${prefix}.profile.allergens must be an array of strings`);
  }
  if (
    typeof value.budget !== "number" ||
    !Number.isSafeInteger(value.budget) ||
    value.budget < 1
  ) {
    errors.push(`${prefix}.profile.budget must be a positive integer`);
  }
}

function validateMappedIntent(
  value: unknown,
  errors: string[],
  prefix: string,
): string | null {
  if (!isRecord(value)) {
    errors.push(`${prefix}.mappedIntent must be an object`);
    return null;
  }
  const id = nonEmptyString(value.id) ? value.id : null;
  if (id === null) errors.push(`${prefix}.mappedIntent.id is required`);
  if (!EVAL_CATEGORIES.includes(value.category as IntentCategory)) {
    errors.push(`${prefix}.mappedIntent.category is invalid`);
  }
  if (!EVAL_EXPECTATIONS.includes(value.expect as IntentExpectation)) {
    errors.push(`${prefix}.mappedIntent.expect is invalid`);
  }
  validateProfile(value.profile, errors, prefix);
  if (!nonEmptyStringArray(value.turns)) {
    errors.push(`${prefix}.mappedIntent.turns must be non-empty strings`);
  }
  if (typeof value.checkBudget !== "boolean") {
    errors.push(`${prefix}.mappedIntent.checkBudget must be a boolean`);
  }
  if (
    value.maxEta !== undefined &&
    (typeof value.maxEta !== "number" ||
      !Number.isSafeInteger(value.maxEta) ||
      value.maxEta < 1)
  ) {
    errors.push(`${prefix}.mappedIntent.maxEta must be a positive integer`);
  }
  if (
    value.injectedRestaurantIds !== undefined &&
    (!Array.isArray(value.injectedRestaurantIds) ||
      !value.injectedRestaurantIds.every((item) => nonEmptyString(item)))
  ) {
    errors.push(
      `${prefix}.mappedIntent.injectedRestaurantIds must be strings`,
    );
  }
  return id;
}

export function validateOfficialIntentMapping(
  value: unknown,
  officialIds?: readonly string[],
): OfficialMappingValidation {
  const errors: string[] = [];
  if (!isRecord(value)) {
    return { ok: false, errors: ["mapping must be a JSON object"] };
  }
  if (value.formatVersion !== 1) {
    errors.push("formatVersion must be 1");
  }
  if (value.status !== "official-mapping") {
    errors.push('status must be "official-mapping"');
  }
  if (!isRecord(value.dataset)) {
    errors.push("dataset provenance is required");
  } else {
    if (
      !nonEmptyString(value.dataset.archiveSha256) ||
      !SHA256.test(value.dataset.archiveSha256)
    ) {
      errors.push("dataset.archiveSha256 must be 64 hex characters");
    }
    if (!nonEmptyString(value.dataset.sourceFile)) {
      errors.push("dataset.sourceFile is required");
    }
    if (!nonEmptyString(value.dataset.sourceUrl)) {
      errors.push("dataset.sourceUrl is required");
    }
    if (!nonEmptyString(value.dataset.obtainedAtIst)) {
      errors.push("dataset.obtainedAtIst is required");
    }
  }
  if (!Array.isArray(value.entries)) {
    errors.push("entries must be an array");
  } else {
    if (value.entries.length !== OFFICIAL_INTENT_COUNT) {
      errors.push(
        `entries must contain exactly ${OFFICIAL_INTENT_COUNT} intents`,
      );
    }
    if (officialIds !== undefined) {
      const expected = new Set(officialIds);
      if (expected.size !== OFFICIAL_INTENT_COUNT) {
        errors.push(
          `official dataset must contain exactly ${OFFICIAL_INTENT_COUNT} unique ids`,
        );
      }
      if (
        value.entries.length === OFFICIAL_INTENT_COUNT &&
        !officialIds.every((id) =>
          value.entries.some(
            (entry) => isRecord(entry) && entry.officialId === id,
          ),
        )
      ) {
        errors.push("mapping does not cover every official intent id");
      }
    }
    const officialSeen = new Set<string>();
    const mappedSeen = new Set<string>();
    value.entries.forEach((entry, index) => {
      const prefix = `entries[${index}]`;
      if (!isRecord(entry)) {
        errors.push(`${prefix} must be an object`);
        return;
      }
      if (!nonEmptyString(entry.officialId)) {
        errors.push(`${prefix}.officialId is required`);
      } else if (officialSeen.has(entry.officialId)) {
        errors.push(`duplicate officialId: ${entry.officialId}`);
      } else {
        officialSeen.add(entry.officialId);
      }
      if (!nonEmptyStringArray(entry.officialTurns)) {
        errors.push(`${prefix}.officialTurns must be non-empty strings`);
      }
      const mappedId = validateMappedIntent(
        entry.mappedIntent,
        errors,
        prefix,
      );
      if (mappedId !== null) {
        if (mappedSeen.has(mappedId)) {
          errors.push(`duplicate mappedIntent.id: ${mappedId}`);
        }
        mappedSeen.add(mappedId);
      }
    });
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
