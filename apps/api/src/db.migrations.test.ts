import { describe, expect, it } from "vitest";
import { authenticate, hashToken, insertToken } from "./auth.js";
import { openDb } from "./db.js";
import { MIGRATIONS, runMigrations } from "./migrations.js";

describe("database migrations", () => {
  it("applies versioned migrations once and is idempotent", () => {
    const db = openDb(":memory:");
    try {
      const rows = db
        .prepare("SELECT version, name FROM schema_migrations ORDER BY version")
        .all() as Array<{ version: number; name: string }>;
      expect(rows.map((row) => row.version)).toEqual(
        MIGRATIONS.map((migration) => migration.version),
      );
      expect(rows[0]?.name).toBe("initial schema");
      expect(runMigrations(db)).toEqual([]);

      const columns = db.prepare("PRAGMA table_info(tokens)").all() as Array<{
        name: string;
      }>;
      expect(columns.some((column) => column.name === "expires_at")).toBe(true);
      expect(rows.some((row) => row.name === "group ordering")).toBe(true);

      const indexes = db.prepare("PRAGMA index_list(tokens)").all() as Array<{
        name: string;
      }>;
      expect(indexes.some((index) => index.name === "idx_tokens_user_id")).toBe(
        true,
      );

      const orderColumns = db
        .prepare("PRAGMA table_info(orders)")
        .all() as Array<{ name: string }>;
      expect(
        ["confirmation_id", "idempotency_key", "group_id"].every((name) =>
          orderColumns.some((column) => column.name === name),
        ),
      ).toBe(true);
      const orderIndexes = db
        .prepare("PRAGMA index_list(orders)")
        .all() as Array<{ name: string }>;
      expect(
        [
          "idx_orders_confirmation_id",
          "idx_orders_user_idempotency",
          "idx_orders_group_id",
        ].every((name) => orderIndexes.some((index) => index.name === name)),
      ).toBe(true);

      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
        )
        .all() as Array<{ name: string }>;
      for (const table of [
        "groups",
        "group_members",
        "group_invitations",
        "group_cart_items",
        "group_confirmations",
        "group_order_contributions",
      ]) {
        expect(tables.some((row) => row.name === table)).toBe(true);
      }
    } finally {
      db.close();
    }
  });

  it("rejects and deletes expired bearer tokens while accepting live ones", () => {
    const db = openDb(":memory:");
    try {
      const now = new Date("2026-12-27T10:00:00.000Z");
      db.prepare(
        `INSERT INTO users (id, created_at, diet, allergens, city, budget)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run("u1", now.toISOString(), "veg", "[]", "Pune", 600);
      const expiredToken = "expired-session-token";
      const liveToken = "live-session-token";
      insertToken(
        db,
        hashToken(expiredToken),
        "u1",
        new Date("2026-01-01T00:00:00.000Z"),
      );
      insertToken(db, hashToken(liveToken), "u1", now);

      expect(authenticate(db, `Bearer ${expiredToken}`, now)).toBeNull();
      expect(
        (
          db
            .prepare("SELECT token_hash FROM tokens WHERE token_hash = ?")
            .get(hashToken(expiredToken)) as { token_hash?: string } | undefined
        )?.token_hash,
      ).toBeUndefined();
      expect(authenticate(db, `Bearer ${liveToken}`, now)?.id).toBe("u1");
    } finally {
      db.close();
    }
  });

  it("backfills legacy token expiry and revokes tokens without a creation date", () => {
    const db = openDb(":memory:");
    try {
      const createdAt = "2026-12-01T10:00:00.000Z";
      db.prepare(
        `INSERT INTO users (id, created_at, diet, allergens, city, budget)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run("legacy-user", createdAt, "veg", "[]", "Pune", 600);
      const validLegacyToken = "valid-legacy-token";
      const undatedLegacyToken = "undated-legacy-token";
      db.prepare(
        `INSERT INTO tokens (token_hash, user_id, created_at, expires_at)
         VALUES (?, ?, ?, NULL)`,
      ).run(hashToken(validLegacyToken), "legacy-user", createdAt);
      db.prepare(
        `INSERT INTO tokens (token_hash, user_id, created_at, expires_at)
         VALUES (?, ?, NULL, NULL)`,
      ).run(hashToken(undatedLegacyToken), "legacy-user");
      db.prepare("DELETE FROM schema_migrations WHERE version = 3").run();

      expect(runMigrations(db)).toEqual([3]);
      expect(
        authenticate(
          db,
          `Bearer ${validLegacyToken}`,
          new Date("2026-12-20T00:00:00.000Z"),
        )?.id,
      ).toBe("legacy-user");
      expect(authenticate(db, `Bearer ${undatedLegacyToken}`)).toBeNull();
      expect(
        (
          db
            .prepare("SELECT expires_at FROM tokens WHERE token_hash = ?")
            .get(hashToken(validLegacyToken)) as { expires_at: string }
        ).expires_at,
      ).toBe("2026-12-31T10:00:00.000Z");
    } finally {
      db.close();
    }
  });
});
