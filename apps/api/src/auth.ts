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

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function authenticate(
  db: Db,
  authorizationHeader: string | undefined,
): UserRow | null {
  if (!authorizationHeader) return null;
  const parts = authorizationHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) return null;
  const tokenHash = hashToken(parts[1]);
  const row = db
    .prepare(
      `SELECT u.id, u.created_at, u.diet, u.allergens, u.city, u.budget,
              u.email, u.address, u.lat, u.lng
       FROM tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ?`,
    )
    .get(tokenHash) as UserRow | undefined;
  return row ?? null;
}
