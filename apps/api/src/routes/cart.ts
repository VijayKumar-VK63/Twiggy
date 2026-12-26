import {
  checkDishForProfile,
  localMinuteOfDay,
  type GuardDish,
  type Profile,
} from "@twiggy/core";
import type { FastifyInstance } from "fastify";
import { authenticate, type UserRow } from "../auth.js";
import {
  listCartLines,
  toCartResponse,
} from "../cart.js";
import {
  getDishRow,
  getRestaurantRow,
  restaurantIsOpen,
} from "../catalog.js";
import {
  CART_ITEM_PATH_PREFIX,
  CART_ITEMS_PATH,
  CART_PATH,
} from "../contract.js";
import type { Db } from "../db.js";
import { formatValidationError } from "../validation.js";

type CartItemBody = {
  dishId: string;
  quantity: number;
};

const cartItemSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["dishId", "quantity"],
    properties: {
      dishId: { type: "string", minLength: 1, maxLength: 64 },
      quantity: { type: "integer", minimum: 1, maximum: 10 },
    },
  },
};

type UpdateCartItemBody = {
  quantity: number;
};

const updateCartItemSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["quantity"],
    properties: {
      quantity: { type: "integer", minimum: 0, maximum: 10 },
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

function withTransaction<T>(db: Db, work: () => T): T {
  db.exec("BEGIN");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function registerCartRoutes(
  app: FastifyInstance,
  db: Db,
  clock: () => Date,
): void {
  app.post(
    CART_ITEMS_PATH,
    { schema: cartItemSchema, attachValidation: true },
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

      const body = request.body as CartItemBody;
      const dish = getDishRow(db, body.dishId);
      if (!dish) {
        return reply.code(404).send({ error: "dish not found" });
      }
      const restaurant = getRestaurantRow(db, dish.restaurant_id);
      if (!restaurant) {
        return reply.code(404).send({ error: "dish not found" });
      }

      const existingRestaurant = db
        .prepare(
          "SELECT restaurant_id FROM cart_items WHERE user_id = ? LIMIT 1",
        )
        .get(user.id) as { restaurant_id: string } | undefined;
      if (
        existingRestaurant &&
        existingRestaurant.restaurant_id !== dish.restaurant_id
      ) {
        return reply
          .code(409)
          .send({ error: "cart already has items from another restaurant" });
      }

      const dishCheck = checkDishForProfile(profileForUser(user), {
        diet: dish.diet as GuardDish["diet"],
        jainFriendly: dish.jain_friendly !== 0,
        allergens: parseAllergens(dish.allergens),
      });
      if (!dishCheck.ok) {
        return reply
          .code(409)
          .send({ error: `dish not allowed: ${dishCheck.detail}` });
      }

      const now = clock();
      if (
        !restaurantIsOpen(
          restaurant,
          localMinuteOfDay(now, "Asia/Kolkata"),
        )
      ) {
        return reply.code(409).send({ error: "restaurant closed" });
      }

      const existingItem = db
        .prepare(
          `SELECT quantity FROM cart_items
           WHERE user_id = ? AND dish_id = ?`,
        )
        .get(user.id, dish.id) as { quantity: number } | undefined;
      const quantity = (existingItem?.quantity ?? 0) + body.quantity;
      if (quantity > 10) {
        return reply
          .code(400)
          .send({ error: "quantity: must be at most 10" });
      }

      withTransaction(db, () => {
        if (existingItem) {
          db.prepare(
            `UPDATE cart_items SET quantity = ?
             WHERE user_id = ? AND dish_id = ?`,
          ).run(quantity, user.id, dish.id);
        } else {
          db.prepare(
            `INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity)
             VALUES (?, ?, ?, ?)`,
          ).run(user.id, dish.id, dish.restaurant_id, quantity);
        }
      });

      return reply
        .code(200)
        .send(toCartResponse(listCartLines(db, user.id)));
    },
  );

  app.put(
    `${CART_ITEM_PATH_PREFIX}/:dishId`,
    { schema: updateCartItemSchema, attachValidation: true },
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

      const { dishId } = request.params as { dishId: string };
      const body = request.body as UpdateCartItemBody;
      const existingItem = db
        .prepare(
          `SELECT quantity FROM cart_items
           WHERE user_id = ? AND dish_id = ?`,
        )
        .get(user.id, dishId) as { quantity: number } | undefined;
      if (!existingItem) {
        return reply.code(404).send({ error: "dish not in cart" });
      }

      if (body.quantity === 0) {
        withTransaction(db, () => {
          db.prepare(
            `DELETE FROM cart_items
             WHERE user_id = ? AND dish_id = ?`,
          ).run(user.id, dishId);
        });
        return reply
          .code(200)
          .send(toCartResponse(listCartLines(db, user.id)));
      }

      if (body.quantity > existingItem.quantity) {
        const dish = getDishRow(db, dishId);
        if (!dish) {
          return reply.code(404).send({ error: "dish not found" });
        }
        const restaurant = getRestaurantRow(db, dish.restaurant_id);
        if (!restaurant) {
          return reply.code(404).send({ error: "dish not found" });
        }

        const dishCheck = checkDishForProfile(profileForUser(user), {
          diet: dish.diet as GuardDish["diet"],
          jainFriendly: dish.jain_friendly !== 0,
          allergens: parseAllergens(dish.allergens),
        });
        if (!dishCheck.ok) {
          return reply
            .code(409)
            .send({ error: `dish not allowed: ${dishCheck.detail}` });
        }

        const now = clock();
        if (
          !restaurantIsOpen(
            restaurant,
            localMinuteOfDay(now, "Asia/Kolkata"),
          )
        ) {
          return reply.code(409).send({ error: "restaurant closed" });
        }
      }

      withTransaction(db, () => {
        db.prepare(
          `UPDATE cart_items SET quantity = ?
           WHERE user_id = ? AND dish_id = ?`,
        ).run(body.quantity, user.id, dishId);
      });

      return reply
        .code(200)
        .send(toCartResponse(listCartLines(db, user.id)));
    },
  );

  app.delete(CART_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    withTransaction(db, () => {
      db.prepare("DELETE FROM cart_items WHERE user_id = ?").run(user.id);
    });
    return reply
      .code(200)
      .send(toCartResponse(listCartLines(db, user.id)));
  });

  app.get(CART_PATH, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "unauthorized" });
    }
    return toCartResponse(listCartLines(db, user.id));
  });
}
