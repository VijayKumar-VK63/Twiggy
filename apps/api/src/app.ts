import Fastify, { type FastifyInstance } from "fastify";
import { authenticate } from "./auth.js";
import type { Db } from "./db.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerEvalTokenRoute } from "./routes/evalToken.js";
import { registerProfileRoutes } from "./routes/profile.js";

export function buildApp(
  db: Db,
  options: { logger?: boolean } = {},
): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    ajv: {
      customOptions: {
        coerceTypes: false,
        removeAdditional: false,
        useDefaults: false,
        allErrors: true,
      },
    },
  });

  app.get("/health", async () => {
    return { ok: true };
  });

  registerEvalTokenRoute(app, db);
  registerAuthRoutes(app, db);
  registerProfileRoutes(app, db);

  app.get("/api/me", async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    let allergens: string[] = [];
    try {
      const parsed: unknown = JSON.parse(user.allergens);
      if (Array.isArray(parsed)) {
        allergens = parsed.filter(
          (value): value is string => typeof value === "string",
        );
      }
    } catch {
      allergens = [];
    }
    return {
      id: user.id,
      diet: user.diet,
      allergens,
      city: user.city,
      budget: user.budget,
    };
  });

  return app;
}
