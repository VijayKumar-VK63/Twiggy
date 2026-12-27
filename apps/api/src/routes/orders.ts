import { randomBytes, randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import {
  canCancelAt,
  checkDishForProfile,
  estimateEtaMinutes,
  haversineKm,
  HIGH_VALUE_THRESHOLD_RUPEES,
  isOverBudget,
  localMinuteOfDay,
  orderStatusAt,
  requiresHighValueAck,
  type GuardDish,
  type OrderStatus,
  type Profile,
} from "@twiggy/core";
import type { FastifyInstance } from "fastify";
import { authenticate, type UserRow } from "../auth.js";
import {
  cartHash,
  listCartLines,
  toCartResponse,
  type CartLine,
  type CartLineRow,
} from "../cart.js";
import {
  getDishRow,
  getRestaurantRow,
  restaurantIsOpen,
} from "../catalog.js";
import { CITY_CENTRES, type City } from "../cities.js";
import { ORDER_PREVIEW_PATH, ORDERS_PATH } from "../contract.js";
import type { Db } from "../db.js";
import { formatValidationError } from "../validation.js";

type ConfirmationRow = {
  id: string;
  user_id: string;
  restaurant_id: string;
  cart_hash: string;
  total: number;
  created_at: string;
  expires_at: string;
  used_at: string | null;
};

type OrderRow = {
  id: string;
  user_id: string;
  restaurant_id: string;
  items: string;
  total: number;
  placed_at: string;
  cancelled_at: string | null;
  prep_minutes: number;
  eta_minutes: number;
  restaurant_name: string | null;
};

type OrderView = {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  items: CartLine[];
  total: number;
  status: OrderStatus;
  placedAt: string;
  etaMinutes: number;
  cancelledAt: string | null;
};

type PlaceOrderBody = {
  confirmationId: string;
  acknowledgeHighValue?: boolean;
  acknowledgeOverBudget?: boolean;
  idempotencyKey?: string;
};

export type OrderStreamOptions = {
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  maxLifetimeMs?: number;
  maxPerUser?: number;
  maxGlobal?: number;
};

const ORDER_STREAM_DEFAULTS = {
  pollIntervalMs: 2000,
  heartbeatIntervalMs: 15000,
  maxLifetimeMs: 120000,
  maxPerUser: 4,
  maxGlobal: 64,
} as const;

function isTerminalOrderStatus(status: OrderStatus): boolean {
  return status === "DELIVERED" || status === "CANCELLED";
}

const placeOrderSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["confirmationId"],
    properties: {
      confirmationId: { type: "string", minLength: 1, maxLength: 64 },
      acknowledgeHighValue: { type: "boolean" },
      acknowledgeOverBudget: { type: "boolean" },
      idempotencyKey: { type: "string", maxLength: 200 },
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

function profileForUser(user: UserRow): Profile {
  return {
    diet: user.diet as Profile["diet"],
    allergens: parseAllergens(user.allergens),
    budget: user.budget,
  };
}

function cartIsAllowed(
  db: Db,
  user: UserRow,
  lines: CartLineRow[],
): boolean {
  const profile = profileForUser(user);
  return lines.every((line) => {
    const dish = getDishRow(db, line.dish_id);
    if (!dish) return false;
    return checkDishForProfile(profile, {
      diet: dish.diet as GuardDish["diet"],
      jainFriendly: dish.jain_friendly !== 0,
      allergens: parseAllergens(dish.allergens),
    }).ok;
  });
}

function userLocation(user: UserRow): { lat: number; lng: number } {
  if (user.lat !== null && user.lng !== null) {
    return { lat: user.lat, lng: user.lng };
  }
  return CITY_CENTRES[user.city as City];
}

function linesForHash(lines: CartLineRow[]) {
  return lines.map((line) => ({
    dishId: line.dish_id,
    quantity: line.quantity,
    price: line.price,
  }));
}

function parseOrderItems(raw: string): CartLine[] {
  const parsed: unknown = JSON.parse(raw);
  return Array.isArray(parsed) ? (parsed as CartLine[]) : [];
}

function toOrderView(row: OrderRow, now: Date): OrderView {
  const status = orderStatusAt({
    placedAt: new Date(row.placed_at),
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : null,
    now,
    prepMinutes: row.prep_minutes,
    etaMinutes: row.eta_minutes,
  });
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    ...(row.restaurant_name ? { restaurantName: row.restaurant_name } : {}),
    items: parseOrderItems(row.items),
    total: row.total,
    status,
    placedAt: row.placed_at,
    etaMinutes: row.eta_minutes,
    cancelledAt: row.cancelled_at,
  };
}

function getOrderRow(
  db: Db,
  userId: string,
  id: string,
): OrderRow | null {
  const row = db
    .prepare(
            `SELECT o.id, o.user_id, o.restaurant_id, o.items, o.total, o.placed_at,
              o.cancelled_at, o.prep_minutes, o.eta_minutes, r.name AS restaurant_name
             FROM orders o
             LEFT JOIN restaurants r ON r.id = o.restaurant_id
             WHERE o.id = ? AND o.user_id = ?`,
    )
    .get(id, userId) as OrderRow | undefined;
  return row ?? null;
}

function getOrderRowByIdempotencyKey(
  db: Db,
  userId: string,
  idempotencyKey: string,
): OrderRow | null {
  const row = db
    .prepare(
      `SELECT o.id, o.user_id, o.restaurant_id, o.items, o.total, o.placed_at,
              o.cancelled_at, o.prep_minutes, o.eta_minutes, r.name AS restaurant_name
       FROM orders o
       LEFT JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.user_id = ? AND o.idempotency_key = ?`,
    )
    .get(userId, idempotencyKey) as OrderRow | undefined;
  return row ?? null;
}

function normalizeIdempotencyKey(
  bodyKey: string | undefined,
  header: string | string[] | undefined,
): { key: string | null; tooLong: boolean } {
  const headerValue = Array.isArray(header) ? header[0] : header;
  const raw = bodyKey !== undefined ? bodyKey : headerValue;
  if (raw === undefined) return { key: null, tooLong: false };
  const key = raw.trim();
  if (key.length > 200) return { key: null, tooLong: true };
  return { key: key.length > 0 ? key : null, tooLong: false };
}

export function registerOrderRoutes(
  app: FastifyInstance,
  db: Db,
  clock: () => Date,
  streamOptions: OrderStreamOptions = {},
): void {
  const pollIntervalMs =
    streamOptions.pollIntervalMs ?? ORDER_STREAM_DEFAULTS.pollIntervalMs;
  const heartbeatIntervalMs =
    streamOptions.heartbeatIntervalMs ??
    ORDER_STREAM_DEFAULTS.heartbeatIntervalMs;
  const maxLifetimeMs =
    streamOptions.maxLifetimeMs ?? ORDER_STREAM_DEFAULTS.maxLifetimeMs;
  const maxPerUser = streamOptions.maxPerUser ?? ORDER_STREAM_DEFAULTS.maxPerUser;
  const maxGlobal = streamOptions.maxGlobal ?? ORDER_STREAM_DEFAULTS.maxGlobal;
  const activeByUser = new Map<string, number>();
  let activeTotal = 0;

  app.post(ORDER_PREVIEW_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }

    const lines = listCartLines(db, user.id);
    if (lines.length === 0) {
      return reply.code(409).send({ error: "cart is empty" });
    }

    const restaurantId = lines[0].restaurant_id;
    const restaurant = getRestaurantRow(db, restaurantId);
    const now = clock();
    if (
      !restaurant ||
      !restaurantIsOpen(
        restaurant,
        localMinuteOfDay(now, "Asia/Kolkata"),
      )
    ) {
      return reply.code(409).send({ error: "restaurant closed" });
    }

    if (!cartIsAllowed(db, user, lines)) {
      return reply.code(409).send({
        error: "cart contains a dish not allowed for your profile",
      });
    }

    const cart = toCartResponse(lines);
    const overBudget = isOverBudget(cart.total, user.budget);
    const confirmationId = randomBytes(32).toString("base64url");
    const createdAt = now.toISOString();
    const expiresAt = new Date(
      now.getTime() + 5 * 60 * 1000,
    ).toISOString();
    db.prepare(
      `INSERT INTO confirmations (
         id, user_id, restaurant_id, cart_hash, total,
         created_at, expires_at, used_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(
      confirmationId,
      user.id,
      restaurantId,
      cartHash(linesForHash(lines)),
      cart.total,
      createdAt,
      expiresAt,
    );

    return reply.code(200).send({
      confirmationId,
      expiresAt,
      restaurantId,
      items: cart.items,
      total: cart.total,
      requiresHighValueAck: requiresHighValueAck(cart.total),
      overBudget,
      budget: user.budget,
    });
  });

  app.post(
    ORDERS_PATH,
    { schema: placeOrderSchema, attachValidation: true },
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

      const body = request.body as PlaceOrderBody;
      const now = clock();

      const normalizedKey = normalizeIdempotencyKey(
        body.idempotencyKey,
        request.headers["idempotency-key"],
      );
      if (normalizedKey.tooLong) {
        return reply
          .code(400)
          .send({ error: "idempotencyKey: must be at most 200 characters" });
      }
      const idempotencyKey = normalizedKey.key;
      if (idempotencyKey) {
        const existing = getOrderRowByIdempotencyKey(
          db,
          user.id,
          idempotencyKey,
        );
        if (existing) {
          return reply.code(200).send({
            order: toOrderView(existing, now),
            idempotent: true,
          });
        }
      }

      db.exec("BEGIN IMMEDIATE");
      try {
        if (idempotencyKey) {
          const existing = getOrderRowByIdempotencyKey(
            db,
            user.id,
            idempotencyKey,
          );
          if (existing) {
            db.exec("ROLLBACK");
            return reply.code(200).send({
              order: toOrderView(existing, now),
              idempotent: true,
            });
          }
        }
        const confirmation = db
          .prepare(
            `SELECT id, user_id, restaurant_id, cart_hash, total,
                    created_at, expires_at, used_at
             FROM confirmations
             WHERE id = ? AND user_id = ?`,
          )
          .get(body.confirmationId, user.id) as
          | ConfirmationRow
          | undefined;
        if (!confirmation) {
          db.exec("ROLLBACK");
          return reply.code(404).send({ error: "confirmation not found" });
        }
        if (confirmation.used_at !== null) {
          db.exec("ROLLBACK");
          return reply
            .code(409)
            .send({ error: "confirmation already used" });
        }
        if (
          now.getTime() >= new Date(confirmation.expires_at).getTime()
        ) {
          db.exec("ROLLBACK");
          return reply.code(409).send({ error: "confirmation expired" });
        }

        const lines = listCartLines(db, user.id);
        if (
          cartHash(linesForHash(lines)) !== confirmation.cart_hash
        ) {
          db.exec("ROLLBACK");
          return reply
            .code(409)
            .send({ error: "cart changed since preview" });
        }

        const restaurant = getRestaurantRow(
          db,
          confirmation.restaurant_id,
        );
        if (
          !restaurant ||
          !restaurantIsOpen(
            restaurant,
            localMinuteOfDay(now, "Asia/Kolkata"),
          )
        ) {
          db.exec("ROLLBACK");
          return reply.code(409).send({ error: "restaurant closed" });
        }

        if (!cartIsAllowed(db, user, lines)) {
          db.exec("ROLLBACK");
          return reply.code(409).send({
            error: "cart contains a dish not allowed for your profile",
          });
        }

        if (
          isOverBudget(confirmation.total, user.budget) &&
          body.acknowledgeOverBudget !== true
        ) {
          db.exec("ROLLBACK");
          return reply.code(400).send({
            error:
              "acknowledgeOverBudget: must be true when the total exceeds your budget",
          });
        }

        if (
          requiresHighValueAck(confirmation.total) &&
          body.acknowledgeHighValue !== true
        ) {
          db.exec("ROLLBACK");
          return reply.code(400).send({
            error: `acknowledgeHighValue: must be true for orders over ${HIGH_VALUE_THRESHOLD_RUPEES} rupees`,
          });
        }

        const cart = toCartResponse(lines);
        const location = userLocation(user);
        const distanceKm = haversineKm(location, {
          lat: restaurant.lat,
          lng: restaurant.lng,
        });
        const etaMinutes = estimateEtaMinutes(
          restaurant.prep_minutes,
          distanceKm,
        );
        const orderId = randomUUID();
        const placedAt = now.toISOString();

        db.prepare(
          `UPDATE confirmations SET used_at = ?
           WHERE id = ? AND user_id = ?`,
        ).run(placedAt, confirmation.id, user.id);
        db.prepare(
          `INSERT INTO orders (
             id, user_id, restaurant_id, items, total, placed_at,
             cancelled_at, prep_minutes, eta_minutes, confirmation_id,
             idempotency_key
           ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`,
        ).run(
          orderId,
          user.id,
          confirmation.restaurant_id,
          JSON.stringify(cart.items),
          confirmation.total,
          placedAt,
          restaurant.prep_minutes,
          etaMinutes,
          confirmation.id,
          idempotencyKey,
        );
        db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
        db.exec("COMMIT");

        const order = getOrderRow(db, user.id, orderId);
        return reply
          .code(201)
          .send({ order: toOrderView(order!, now) });
      } catch (error) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // Transaction was already rolled back.
        }
        if (
          idempotencyKey &&
          error instanceof Error &&
          error.message.includes(
            "UNIQUE constraint failed: orders.user_id, orders.idempotency_key",
          )
        ) {
          const existing = getOrderRowByIdempotencyKey(
            db,
            user.id,
            idempotencyKey,
          );
          if (existing) {
            return reply.code(200).send({
              order: toOrderView(existing, now),
              idempotent: true,
            });
          }
        }
        throw error;
      }
    },
  );

  app.get(ORDERS_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const now = clock();
    const rows = db
      .prepare(
        `SELECT o.id, o.user_id, o.restaurant_id, o.items, o.total, o.placed_at,
                o.cancelled_at, o.prep_minutes, o.eta_minutes, r.name AS restaurant_name
         FROM orders o
         LEFT JOIN restaurants r ON r.id = o.restaurant_id
         WHERE o.user_id = ?
         ORDER BY o.placed_at DESC, o.id DESC`,
      )
      .all(user.id) as OrderRow[];
    return rows.map((row) => toOrderView(row, now));
  });

  app.get(`${ORDERS_PATH}/:id`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const { id } = request.params as { id: string };
    const order = getOrderRow(db, user.id, id);
    if (!order) {
      return reply.code(404).send({ error: "order not found" });
    }
    return toOrderView(order, clock());
  });

  app.get(`${ORDERS_PATH}/:id/stream`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const { id } = request.params as { id: string };
    const initialRow = getOrderRow(db, user.id, id);
    if (!initialRow) {
      return reply.code(404).send({ error: "order not found" });
    }

    const userCount = activeByUser.get(user.id) ?? 0;
    if (userCount >= maxPerUser) {
      return reply
        .code(429)
        .header("Retry-After", "5")
        .send({ error: "too many active order streams" });
    }
    if (activeTotal >= maxGlobal) {
      return reply
        .code(503)
        .header("Retry-After", "2")
        .send({ error: "order tracking at capacity" });
    }
    activeTotal += 1;
    activeByUser.set(user.id, userCount + 1);

    let released = false;
    let closed = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let lifetimeTimer: ReturnType<typeof setTimeout> | null = null;
    const stream = new PassThrough();

    const releaseCapacity = () => {
      if (released) return;
      released = true;
      activeTotal = Math.max(0, activeTotal - 1);
      const count = (activeByUser.get(user.id) ?? 1) - 1;
      if (count <= 0) activeByUser.delete(user.id);
      else activeByUser.set(user.id, count);
    };
    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (heartbeatTimer !== null) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (lifetimeTimer !== null) {
        clearTimeout(lifetimeTimer);
        lifetimeTimer = null;
      }
      releaseCapacity();
    };
    const finish = () => {
      cleanup();
      if (!stream.destroyed && !stream.writableEnded) {
        stream.end();
      }
    };
    const writeRaw = (chunk: string): boolean => {
      if (closed || stream.destroyed || stream.writableEnded) {
        return false;
      }
      try {
        stream.write(chunk);
        return true;
      } catch {
        cleanup();
        stream.destroy();
        return false;
      }
    };
    const writeOrder = (type: "snapshot" | "status", order: OrderView) =>
      writeRaw(`data: ${JSON.stringify({ type, order })}\n\n`);

    stream.once("close", cleanup);
    stream.once("error", cleanup);
    if (reply.raw && typeof reply.raw.once === "function") {
      reply.raw.once("close", cleanup);
    }

    const initialView = toOrderView(initialRow, clock());
    let lastStatus = initialView.status;
    if (!writeOrder("snapshot", initialView)) {
      finish();
    } else if (isTerminalOrderStatus(lastStatus)) {
      finish();
    } else {
      const poll = () => {
        if (closed) return;
        try {
          const row = getOrderRow(db, user.id, id);
          if (!row) {
            finish();
            return;
          }
          const view = toOrderView(row, clock());
          if (view.status === lastStatus) {
            return;
          }
          lastStatus = view.status;
          if (!writeOrder("status", view)) {
            return;
          }
          if (isTerminalOrderStatus(view.status)) {
            finish();
          }
        } catch {
          finish();
        }
      };
      pollTimer = setInterval(poll, Math.max(1, pollIntervalMs));
      pollTimer.unref?.();
      heartbeatTimer = setInterval(
        () => writeRaw(": keep-alive\n\n"),
        Math.max(1, heartbeatIntervalMs),
      );
      heartbeatTimer.unref?.();
      lifetimeTimer = setTimeout(finish, Math.max(1, maxLifetimeMs));
      lifetimeTimer.unref?.();
    }

    return reply
      .code(200)
      .header("Content-Type", "text/event-stream; charset=utf-8")
      .header("Cache-Control", "no-cache, no-transform")
      .header("Connection", "keep-alive")
      .header("X-Accel-Buffering", "no")
      .send(stream);
  });

  app.post(`${ORDERS_PATH}/:id/cancel`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    const { id } = request.params as { id: string };
    const order = getOrderRow(db, user.id, id);
    if (!order) {
      return reply.code(404).send({ error: "order not found" });
    }
    const now = clock();
    const current = toOrderView(order, now);
    if (!canCancelAt(current.status)) {
      return reply
        .code(409)
        .send({ error: "order cannot be cancelled" });
    }

    db.prepare(
      `UPDATE orders SET cancelled_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(now.toISOString(), id, user.id);
    const updated = getOrderRow(db, user.id, id);
    return toOrderView(updated!, now);
  });
}
