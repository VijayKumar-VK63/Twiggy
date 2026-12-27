import { createHash, randomBytes } from "node:crypto";
import type { Db } from "./db.js";

export type UserRow = {
  id: string;
  created_at: string;
  diet: string;
  allergens: string;
  city: string;
  budget: number;
  email: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
};

export const TOKEN_TTL_DAYS = 30;

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function tokenExpiryIso(now: Date = new Date()): string {
  return new Date(now.getTime() + TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export function insertToken(
  db: Db,
  tokenHash: string,
  userId: string,
  now: Date = new Date(),
): void {
  db.prepare(
    `INSERT INTO tokens (token_hash, user_id, created_at, expires_at)
     VALUES (?, ?, ?, ?)`,
  ).run(tokenHash, userId, now.toISOString(), tokenExpiryIso(now));
}

export function authenticate(
  db: Db,
  authorizationHeader: string | undefined,
  now: Date = new Date(),
): UserRow | null {
  if (!authorizationHeader) return null;
  const parts = authorizationHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) return null;
  const tokenHash = hashToken(parts[1]);
  const row = db
    .prepare(
      `SELECT u.id, u.created_at, u.diet, u.allergens, u.city, u.budget,
              u.email, u.address, u.lat, u.lng, t.expires_at
       FROM tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ?`,
    )
    .get(tokenHash) as (UserRow & { expires_at: string | null }) | undefined;
  if (!row) return null;
  if (row.expires_at !== null && row.expires_at !== undefined) {
    const expiresAt = Date.parse(row.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
      db.prepare("DELETE FROM tokens WHERE token_hash = ?").run(tokenHash);
      return null;
    }
  }
  const { expires_at: _expiresAt, ...user } = row;
  return user;
}
