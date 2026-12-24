import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { generateToken, hashToken } from "../auth.js";
import { EVAL_TOKEN_PATH } from "../contract.js";
import type { Db } from "../db.js";
import {
  ALLERGENS,
  CITIES,
  DIETS,
  formatValidationError,
} from "../validation.js";

type EvalTokenBody = {
  diet: (typeof DIETS)[number];
  allergens: (typeof ALLERGENS)[number][];
  city: (typeof CITIES)[number];
  budget: number;
};

const evalTokenSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["diet", "allergens", "city", "budget"],
    properties: {
      diet: { type: "string", enum: [...DIETS] },
      allergens: {
        type: "array",
        items: { type: "string", enum: [...ALLERGENS] },
      },
      city: { type: "string", enum: [...CITIES] },
      budget: { type: "integer", minimum: 1, maximum: 100000 },
    },
  },
};

export function registerEvalTokenRoute(
  app: FastifyInstance,
  db: Db,
): void {
  app.post(
    EVAL_TOKEN_PATH,
    { schema: evalTokenSchema, attachValidation: true },
    async (request, reply) => {
      const validationError = request.validationError;
      if (validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(validationError) });
      }

      const body = request.body as EvalTokenBody;
      const now = new Date().toISOString();
      const userId = randomUUID();
      const token = generateToken();
      const tokenHash = hashToken(token);
      const allergens = JSON.stringify([...new Set(body.allergens)].sort());

      db.exec("BEGIN");
      try {
        db.prepare(
          `INSERT INTO users (id, created_at, diet, allergens, city, budget)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(userId, now, body.diet, allergens, body.city, body.budget);
        db.prepare(
          `INSERT INTO tokens (token_hash, user_id, created_at)
           VALUES (?, ?, ?)`,
        ).run(tokenHash, userId, now);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }

      return reply.code(200).send({ token });
    },
  );
}
