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

export type UsualDish = {
  dishId: string;
  name: string;
  restaurantId: string;
  restaurantName: string | null;
  orderCount: number;
  lastQuantity: number;
  lastOrderedAt: string;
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

export function deriveUsualDishes(
  orders: RecentOrder[],
  minOrders = 2,
): UsualDish[] {
  const grouped = new Map<
    string,
    {
      dishId: string;
      name: string;
      restaurantId: string;
      restaurantName: string | null;
      orderIds: Set<string>;
      lastQuantity: number;
      lastOrderedAt: string;
    }
  >();

  for (const order of orders) {
    if (order.cancelledAt !== null) continue;
    for (const item of order.items) {
      const existing = grouped.get(item.dishId);
      if (!existing) {
        grouped.set(item.dishId, {
          dishId: item.dishId,
          name: item.name,
          restaurantId: order.restaurantId,
          restaurantName: order.restaurantName,
          orderIds: new Set([order.id]),
          lastQuantity: item.quantity,
          lastOrderedAt: order.placedAt,
        });
        continue;
      }
      existing.orderIds.add(order.id);
      if (order.placedAt >= existing.lastOrderedAt) {
        existing.lastOrderedAt = order.placedAt;
        existing.lastQuantity = item.quantity;
        existing.name = item.name;
        existing.restaurantId = order.restaurantId;
        existing.restaurantName = order.restaurantName;
      }
    }
  }

  return [...grouped.values()]
    .map((entry) => ({
      dishId: entry.dishId,
      name: entry.name,
      restaurantId: entry.restaurantId,
      restaurantName: entry.restaurantName,
      orderCount: entry.orderIds.size,
      lastQuantity: entry.lastQuantity,
      lastOrderedAt: entry.lastOrderedAt,
    }))
    .filter((entry) => entry.orderCount >= minOrders)
    .sort(
      (a, b) =>
        b.orderCount - a.orderCount ||
        b.lastOrderedAt.localeCompare(a.lastOrderedAt) ||
        a.name.localeCompare(b.name),
    );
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
