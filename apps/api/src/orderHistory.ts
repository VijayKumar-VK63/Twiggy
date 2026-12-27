import type { Db } from "./db.js";

export type RecentOrderItem = {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
};

export type RecentOrder = {
  id: string;
  restaurantId: string;
  restaurantName: string | null;
  items: RecentOrderItem[];
  total: number;
  placedAt: string;
  cancelledAt: string | null;
  etaMinutes: number;
};

type RecentOrderRow = {
  id: string;
  restaurant_id: string;
  restaurant_name: string | null;
  items: string;
  total: number;
  placed_at: string;
  cancelled_at: string | null;
  eta_minutes: number;
};

function parseItems(raw: string): RecentOrderItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const items: RecentOrderItem[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null) continue;
    const value = entry as Record<string, unknown>;
    if (
      typeof value.dishId !== "string" ||
      typeof value.name !== "string" ||
      typeof value.price !== "number" ||
      typeof value.quantity !== "number"
    ) {
      continue;
    }
    const lineTotal =
      typeof value.lineTotal === "number"
        ? value.lineTotal
        : value.price * value.quantity;
    items.push({
      dishId: value.dishId,
      name: value.name,
      price: value.price,
      quantity: value.quantity,
      lineTotal,
    });
  }
  return items;
}

export function listRecentOrders(
  db: Db,
  userId: string,
  limit = 5,
): RecentOrder[] {
  const rows = db
    .prepare(
      `SELECT o.id, o.restaurant_id, r.name AS restaurant_name, o.items,
              o.total, o.placed_at, o.cancelled_at, o.eta_minutes
       FROM orders o
       LEFT JOIN restaurants r ON r.id = o.restaurant_id
       WHERE o.user_id = ?
       ORDER BY o.placed_at DESC, o.rowid DESC
       LIMIT ?`,
    )
    .all(userId, limit) as RecentOrderRow[];
  return rows.map((row) => ({
    id: row.id,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurant_name,
    items: parseItems(row.items),
    total: row.total,
    placedAt: row.placed_at,
    cancelledAt: row.cancelled_at,
    etaMinutes: row.eta_minutes,
  }));
}
