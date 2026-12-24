import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { generateToken, hashToken } from "../auth.js";
import { EVAL_TOKEN_PATH } from "../contract.js";
import type { Db } from "../db.js";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "egg",
  "gluten",
  "soy",
  "shellfish",
  "sesame",
  "fish",
] as const;
export const CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

type EvalTokenBody = {
  diet: (typeof DIETS)[number];
  allergens: (typeof ALLERGENS)[number][];
  city: (typeof CITIES)[number];
  budget: number;
};

type ValidationIssue = {
  keyword: string;
  instancePath: string;
  message?: string;
  params?: Record<string, unknown>;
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

function formatValidationError(error: {
  validation?: ValidationIssue[];
}): string {
  const issue = error.validation?.[0];
  if (!issue) return "body: invalid request";
  const params = issue.params ?? {};
  let field = issue.instancePath.replace(/^\//, "").replace(/\//g, ".");
  if (!field) field = "body";

  if (issue.keyword === "required") {
    field = String(params.missingProperty ?? "body");
    return `${field}: is required`;
  }
  if (issue.keyword === "additionalProperties") {
    field = String(params.additionalProperty ?? "body");
    return `${field}: is not allowed`;
  }
  if (issue.keyword === "enum") {
    const allowed = Array.isArray(params.allowedValues)
      ? params.allowedValues.join(", ")
      : "";
    return `${field}: must be one of ${allowed}`;
  }
  if (issue.keyword === "type") {
    return `${field}: must be ${String(params.type ?? "valid type")}`;
  }
  if (issue.keyword === "minimum") {
    return `${field}: must be >= ${String(params.limit)}`;
  }
  if (issue.keyword === "maximum") {
    return `${field}: must be <= ${String(params.limit)}`;
  }
  return `${field}: ${issue.message ?? "is invalid"}`;
}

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
