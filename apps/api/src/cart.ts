import { createHash } from "node:crypto";
import { cartTotal } from "@twiggy/core";
import type { Db } from "./db.js";

export type CartLineRow = {
  dish_id: string;
  restaurant_id: string;
  quantity: number;
  name: string;
  price: number;
  prep_minutes: number;
};

export type CartLine = {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
};

export type CartResponse = {
  restaurantId: string | null;
  items: CartLine[];
  total: number;
};

export function listCartLines(db: Db, userId: string): CartLineRow[] {
  return db
    .prepare(
      `SELECT ci.dish_id, ci.restaurant_id, ci.quantity,
              d.name, d.price, d.prep_minutes
       FROM cart_items ci
       JOIN dishes d ON d.id = ci.dish_id
       WHERE ci.user_id = ?
       ORDER BY ci.dish_id`,
    )
    .all(userId) as CartLineRow[];
}

export function cartHash(
  lines: { dishId: string; quantity: number; price: number }[],
): string {
  const canonical = lines
    .map(({ dishId, quantity, price }) => ({ dishId, quantity, price }))
    .sort((a, b) =>
      a.dishId < b.dishId ? -1 : a.dishId > b.dishId ? 1 : 0,
    );
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function toCartResponse(lines: CartLineRow[]): CartResponse {
  const items = lines.map((line) => ({
    dishId: line.dish_id,
    name: line.name,
    price: line.price,
    quantity: line.quantity,
    lineTotal: line.price * line.quantity,
  }));
  return {
    restaurantId: lines[0]?.restaurant_id ?? null,
    items,
    total: cartTotal(items),
  };
}
