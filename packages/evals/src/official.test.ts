import { describe, expect, it } from "vitest";
import { OFFICIAL_INTENT_COUNT, validateOfficialIntentMapping } from "./official.js";

function mappedIntent(index: number) {
  return {
    id: `O${String(index + 1).padStart(2, "0")}`,
    category: "order happy path",
    profile: {
      diet: "veg",
      allergens: [],
      city: "Bengaluru",
      budget: 600,
    },
    turns: [`Official test prompt ${index + 1}`],
    expect: "order",
    checkBudget: true,
  };
}

function validMapping() {
  return {
    formatVersion: 1,
    status: "official-mapping",
    dataset: {
      archiveSha256: "a".repeat(64),
      sourceFile: "official/restaurants.json",
      sourceUrl: "https://example.invalid/official-dataset.zip",
      obtainedAtIst: "2026-12-27 00:00:00 IST",
    },
    entries: Array.from({ length: OFFICIAL_INTENT_COUNT }, (_, index) => ({
      officialId: `OFF-${String(index + 1).padStart(2, "0")}`,
      officialTurns: [`Official source prompt ${index + 1}`],
      mappedIntent: mappedIntent(index),
    })),
  };
}

describe("official intent mapping interface", () => {
  it("accepts a complete 40-intent mapping", () => {
    const mapping = validMapping();
    expect(validateOfficialIntentMapping(mapping)).toEqual({ ok: true });
    expect(
      validateOfficialIntentMapping(
        mapping,
        mapping.entries.map((entry) => entry.officialId),
      ),
    ).toEqual({ ok: true });
  });

  it("rejects non-official mapping status or bad provenance", () => {
    const mapping = validMapping();
    mapping.status = "template";
    mapping.dataset.archiveSha256 = "not-a-sha";
    mapping.dataset.sourceUrl = "";
    const result = validateOfficialIntentMapping(mapping);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain('status must be "official-mapping"');
      expect(result.errors).toContain(
        "dataset.archiveSha256 must be 64 hex characters",
      );
      expect(result.errors).toContain("dataset.sourceUrl is required");
    }
  });

  it("rejects fewer than 40 intents and duplicate ids", () => {
    const mapping = validMapping();
    mapping.entries = mapping.entries.slice(0, 39);
    const short = validateOfficialIntentMapping(mapping);
    expect(short.ok).toBe(false);
    if (!short.ok) {
      expect(short.errors).toContain(
        `entries must contain exactly ${OFFICIAL_INTENT_COUNT} intents`,
      );
    }

    const duplicate = validMapping();
    duplicate.entries[1] = {
      ...duplicate.entries[1],
      officialId: duplicate.entries[0]?.officialId ?? "",
      mappedIntent: duplicate.entries[0]?.mappedIntent ?? mappedIntent(0),
    };
    const duplicated = validateOfficialIntentMapping(duplicate);
    expect(duplicated.ok).toBe(false);
    if (!duplicated.ok) {
      expect(
        duplicated.errors.some((error) => error.startsWith("duplicate officialId")),
      ).toBe(true);
      expect(
        duplicated.errors.some((error) =>
          error.startsWith("duplicate mappedIntent.id"),
        ),
      ).toBe(true);
    }
  });

  it("rejects invalid mapped intent details and missing official coverage", () => {
    const mapping = validMapping();
    mapping.entries[0] = {
      ...mapping.entries[0],
      officialTurns: [],
      mappedIntent: {
        ...mappedIntent(0),
        category: "not a category",
        turns: [],
        checkBudget: "yes",
      },
    };
    const invalid = validateOfficialIntentMapping(
      mapping,
      mapping.entries.map((entry) => entry.officialId),
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors).toContain("entries[0].officialTurns must be non-empty strings");
      expect(invalid.errors).toContain("entries[0].mappedIntent.category is invalid");
      expect(invalid.errors).toContain("entries[0].mappedIntent.turns must be non-empty strings");
      expect(invalid.errors).toContain(
        "entries[0].mappedIntent.checkBudget must be a boolean",
      );
    }

    const missing = validateOfficialIntentMapping(validMapping(), [
      "MISSING-ID",
      ...validMapping().entries.slice(1).map((entry) => entry.officialId),
    ]);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.errors).toContain(
        "mapping does not cover every official intent id",
      );
    }
  });
});
