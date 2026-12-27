import { randomBytes, randomUUID } from "node:crypto";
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
};

type OrderView = {
  id: string;
  restaurantId: string;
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
};

const placeOrderSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["confirmationId"],
    properties: {
      confirmationId: { type: "string", minLength: 1, maxLength: 64 },
      acknowledgeHighValue: { type: "boolean" },
      acknowledgeOverBudget: { type: "boolean" },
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
      `SELECT id, user_id, restaurant_id, items, total, placed_at,
              cancelled_at, prep_minutes, eta_minutes
       FROM orders
       WHERE id = ? AND user_id = ?`,
    )
    .get(id, userId) as OrderRow | undefined;
  return row ?? null;
}

export function registerOrderRoutes(
  app: FastifyInstance,
  db: Db,
  clock: () => Date,
): void {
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

      db.exec("BEGIN IMMEDIATE");
      try {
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
             cancelled_at, prep_minutes, eta_minutes
           ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        ).run(
          orderId,
          user.id,
          confirmation.restaurant_id,
          JSON.stringify(cart.items),
          confirmation.total,
          placedAt,
          restaurant.prep_minutes,
          etaMinutes,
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
        `SELECT id, user_id, restaurant_id, items, total, placed_at,
                cancelled_at, prep_minutes, eta_minutes
         FROM orders
         WHERE user_id = ?
         ORDER BY placed_at DESC, id DESC`,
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
