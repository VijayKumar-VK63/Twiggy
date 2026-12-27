import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  authenticate,
  generateToken,
  hashToken,
  insertToken,
} from "../auth.js";
import { CITY_CENTRES, type City } from "../cities.js";
import { LOGIN_PATH, LOGOUT_PATH, SIGNUP_PATH } from "../contract.js";
import type { Db } from "../db.js";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from "../password.js";
import {
  ALLERGENS,
  CITIES,
  DIETS,
  formatValidationError,
} from "../validation.js";

type SignupBody = {
  email: string;
  password: string;
  address: string;
  city: City;
  diet: (typeof DIETS)[number];
  allergens: (typeof ALLERGENS)[number][];
  budget: number;
};

type LoginBody = {
  email: string;
  password: string;
};

type LoginUserRow = {
  id: string;
  password_hash: string | null;
};

const signupSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: [
      "email",
      "password",
      "address",
      "city",
      "diet",
      "allergens",
      "budget",
    ],
    properties: {
      email: {
        type: "string",
        maxLength: 254,
        pattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$",
      },
      password: { type: "string", minLength: 8, maxLength: 128 },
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

const loginSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["email", "password"],
    properties: {
      email: { type: "string" },
      password: { type: "string" },
    },
  },
};

export function registerAuthRoutes(app: FastifyInstance, db: Db): void {
  app.post(
    SIGNUP_PATH,
    { schema: signupSchema, attachValidation: true },
    async (request, reply) => {
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }

      const body = request.body as SignupBody;
      const email = body.email.trim().toLowerCase();
      const existing = db
        .prepare("SELECT id FROM users WHERE lower(email) = ?")
        .get(email);
      if (existing) {
        return reply.code(409).send({ error: "email already registered" });
      }

      const passwordHash = await hashPassword(body.password);
      const now = new Date().toISOString();
      const userId = randomUUID();
      const token = generateToken();
      const tokenHash = hashToken(token);
      const allergens = JSON.stringify(
        [...new Set(body.allergens)].sort(),
      );
      const centre = CITY_CENTRES[body.city];

      db.exec("BEGIN");
      try {
        db.prepare(
          `INSERT INTO users (
             id, created_at, diet, allergens, city, budget,
             email, password_hash, address, lat, lng
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          userId,
          now,
          body.diet,
          allergens,
          body.city,
          body.budget,
          email,
          passwordHash,
          body.address,
          centre.lat,
          centre.lng,
        );
        insertToken(db, tokenHash, userId, new Date(now));
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        if (
          error instanceof Error &&
          error.message.includes("UNIQUE constraint failed: users.email")
        ) {
          return reply.code(409).send({ error: "email already registered" });
        }
        throw error;
      }

      return reply.code(201).send({ token });
    },
  );

  app.post(
    LOGIN_PATH,
    { schema: loginSchema, attachValidation: true },
    async (request, reply) => {
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }

      const body = request.body as LoginBody;
      const email = body.email.trim().toLowerCase();
      const row = db
        .prepare(
          "SELECT id, password_hash FROM users WHERE lower(email) = ?",
        )
        .get(email) as LoginUserRow | undefined;

      const storedHash = row?.password_hash ?? DUMMY_PASSWORD_HASH;
      const passwordOk = await verifyPassword(body.password, storedHash);
      if (!row || !row.password_hash || !passwordOk) {
        return reply.code(401).send({ error: "invalid credentials" });
      }

      const token = generateToken();
      const tokenHash = hashToken(token);
      insertToken(db, tokenHash, row.id);

      return reply.code(200).send({ token });
    },
  );

  app.post(LOGOUT_PATH, async (request, reply) => {
    const authorization = request.headers.authorization;
    const user = authenticate(db, authorization);
    if (!user || !authorization) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    db.prepare("DELETE FROM tokens WHERE token_hash = ?").run(hashToken(token));
    return reply.code(204).send();
  });
}
