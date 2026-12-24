import type { FastifyInstance } from "fastify";
import { authenticate, type UserRow } from "../auth.js";
import { CITY_CENTRES, type City } from "../cities.js";
import { PROFILE_PATH } from "../contract.js";
import type { Db } from "../db.js";
import {
  ALLERGENS,
  CITIES,
  DIETS,
  formatValidationError,
} from "../validation.js";

type ProfileUpdateBody = {
  address?: string;
  city?: City;
  diet?: (typeof DIETS)[number];
  allergens?: (typeof ALLERGENS)[number][];
  budget?: number;
};

const profileUpdateSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    minProperties: 1,
    properties: {
      address: { type: "string", minLength: 5, maxLength: 200 },
      city: { type: "string", enum: [...CITIES] },
      diet: { type: "string", enum: [...DIETS] },
      allergens: {
        type: "array",
        items: { type: "string", enum: [...ALLERGENS] },
      },
      budget: { type: "integer", minimum: 1, maximum: 100000 },
    },
  },
};

function parseAllergens(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((value): value is string => typeof value === "string");
    }
  } catch {
    return [];
  }
  return [];
}

function toProfile(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    address: row.address,
    city: row.city,
    diet: row.diet,
    allergens: parseAllergens(row.allergens),
    budget: row.budget,
    lat: row.lat,
    lng: row.lng,
  };
}

function getUserById(db: Db, id: string): UserRow | null {
  const row = db
    .prepare(
      `SELECT id, created_at, diet, allergens, city, budget,
              email, address, lat, lng
       FROM users
       WHERE id = ?`,
    )
    .get(id) as UserRow | undefined;
  return row ?? null;
}

export function registerProfileRoutes(app: FastifyInstance, db: Db): void {
  app.get(PROFILE_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    return toProfile(user);
  });

  app.put(
    PROFILE_PATH,
    { schema: profileUpdateSchema, attachValidation: true },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "unauthorized" });
      }
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }

      const body = request.body as ProfileUpdateBody;
      const updates: string[] = [];
      const params: unknown[] = [];

      if (body.address !== undefined) {
        updates.push("address = ?");
        params.push(body.address);
      }
      if (body.city !== undefined) {
        const centre = CITY_CENTRES[body.city];
        updates.push("city = ?", "lat = ?", "lng = ?");
        params.push(body.city, centre.lat, centre.lng);
      }
      if (body.diet !== undefined) {
        updates.push("diet = ?");
        params.push(body.diet);
      }
      if (body.allergens !== undefined) {
        updates.push("allergens = ?");
        params.push(JSON.stringify([...new Set(body.allergens)].sort()));
      }
      if (body.budget !== undefined) {
        updates.push("budget = ?");
        params.push(body.budget);
      }

      params.push(user.id);
      db.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(
        ...params,
      );

      const updated = getUserById(db, user.id) ?? user;
      return toProfile(updated);
    },
  );
}
