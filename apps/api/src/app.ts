import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance } from "fastify";
import { authenticate } from "./auth.js";
import { GENIE_CHAT_PATH } from "./contract.js";
import type { Db } from "./db.js";
import { createRateLimiter, RATE_LIMITS } from "./rateLimit.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerCartRoutes } from "./routes/cart.js";
import { registerConversationRoutes } from "./routes/conversations.js";
import { registerEvalTokenRoute } from "./routes/evalToken.js";
import { registerGroupRoutes } from "./routes/groups.js";
import {
  registerGenieRoutes,
  type GenieRouteOptions,
} from "./routes/genie.js";
import { registerMcpRoutes } from "./routes/mcp.js";
import {
  registerOrderRoutes,
  type OrderStreamOptions,
} from "./routes/orders.js";
import { registerProfileRoutes } from "./routes/profile.js";
import { registerRestaurantRoutes } from "./routes/restaurants.js";

export const DEFAULT_BODY_LIMIT_BYTES = 16 * 1024;

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Content-Security-Policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
} as const;

function isNonCacheableApiPath(path: string): boolean {
  return (
    path === "/api" ||
    path.startsWith("/api/") ||
    path === "/mcp" ||
    path.startsWith("/mcp/")
  );
}

export function buildApp(
  db: Db,
  options: {
    logger?: boolean;
    clock?: () => Date;
    genie?: GenieRouteOptions;
    orderStream?: OrderStreamOptions;
  } = {},
): FastifyInstance {
  const clock = options.clock ?? (() => new Date());
  const rateLimiter = createRateLimiter({ clock });
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: DEFAULT_BODY_LIMIT_BYTES,
    ajv: {
      customOptions: {
        coerceTypes: false,
        removeAdditional: false,
        useDefaults: false,
        allErrors: true,
      },
    },
  });

  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0];
    reply.raw.setHeader("X-Request-Id", randomUUID());
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      reply.raw.setHeader(name, value);
    }
    if (isNonCacheableApiPath(path)) {
      reply.raw.setHeader("Cache-Control", "no-store");
    }
  });

  app.addHook("onRequest", async (request, reply) => {
    const path = request.url.split("?")[0];
    if (path === GENIE_CHAT_PATH || RATE_LIMITS[path] === undefined) {
      return;
    }
    const decision = rateLimiter.check(path, request.ip);
    if (!decision.allowed) {
      return reply
        .code(429)
        .header("Retry-After", String(decision.retryAfterSeconds))
        .send({ error: "rate limited" });
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    const code = (error as { code?: string }).code;
    if (code === "FST_ERR_CTP_BODY_TOO_LARGE" || error.statusCode === 413) {
      return reply.code(413).send({ error: "request body too large" });
    }
    if (code === "FST_ERR_CTP_INVALID_MEDIA_TYPE") {
      return reply.code(415).send({ error: "unsupported media type" });
    }
    if (
      code === "FST_ERR_CTP_INVALID_JSON_BODY" ||
      (error.statusCode === 400 && error instanceof SyntaxError)
    ) {
      return reply.code(400).send({ error: "invalid JSON body" });
    }
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    reply.log.error(error);
    return reply.code(500).send({ error: "internal server error" });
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
  registerOrderRoutes(app, db, clock, options.orderStream);
  registerGroupRoutes(app, db, clock);
  registerMcpRoutes(app, db);
  registerConversationRoutes(app, db, clock);
  registerGenieRoutes(app, db, {
    ...(options.genie ?? {}),
    clock: options.genie?.clock ?? clock,
    rateLimiter: options.genie?.rateLimiter ?? rateLimiter,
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
