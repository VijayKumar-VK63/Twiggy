import Fastify, { type FastifyInstance } from "fastify";
import { authenticate } from "./auth.js";
import type { Db } from "./db.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerCartRoutes } from "./routes/cart.js";
import { registerEvalTokenRoute } from "./routes/evalToken.js";
import {
  registerGenieRoutes,
  type GenieRouteOptions,
} from "./routes/genie.js";
import { registerMcpRoutes } from "./routes/mcp.js";
import { registerOrderRoutes } from "./routes/orders.js";
import { registerProfileRoutes } from "./routes/profile.js";
import { registerRestaurantRoutes } from "./routes/restaurants.js";

export function buildApp(
  db: Db,
  options: {
    logger?: boolean;
    clock?: () => Date;
    genie?: GenieRouteOptions;
  } = {},
): FastifyInstance {
  const clock = options.clock ?? (() => new Date());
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

  app.get("/", async (_request, reply) => {
    return reply.code(302).header("Location", "/genie").send();
  });

  app.get("/health", async () => {
    return { ok: true };
  });

  registerEvalTokenRoute(app, db);
  registerAuthRoutes(app, db);
  registerProfileRoutes(app, db);
  registerRestaurantRoutes(app, db, clock);
  registerCartRoutes(app, db, clock);
  registerOrderRoutes(app, db, clock);
  registerMcpRoutes(app, db);
  registerGenieRoutes(app, db, {
    ...(options.genie ?? {}),
    clock: options.genie?.clock ?? clock,
  });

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
