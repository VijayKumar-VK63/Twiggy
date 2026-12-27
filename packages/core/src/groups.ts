export const MAX_GROUP_MEMBERS = 10;
export const MAX_ACTIVE_GROUPS_PER_HOST = 3;
export const GROUP_TTL_SECONDS = 86_400;
export const GROUP_INVITATION_TTL_SECONDS = 86_400;
export const GROUP_NAME_MAX_LENGTH = 80;
export const DEFAULT_GROUPS_LIST_LIMIT = 20;
export const MAX_GROUPS_LIST_LIMIT = 50;
export const MAX_GROUP_ITEMS_PER_MEMBER = 20;
export const MAX_GROUP_ITEMS = 50;
export const MAX_GROUP_ITEM_QUANTITY = 10;

export const GROUP_STATUSES = [
  "OPEN",
  "PLACED",
  "CANCELLED",
  "EXPIRED",
] as const;
export type GroupStatus = (typeof GROUP_STATUSES)[number];

export const GROUP_MEMBER_ROLES = ["HOST", "PARTICIPANT"] as const;
export type GroupMemberRole = (typeof GROUP_MEMBER_ROLES)[number];

export const GROUP_MEMBER_STATUSES = ["ACTIVE", "LEFT", "REMOVED"] as const;
export type GroupMemberStatus = (typeof GROUP_MEMBER_STATUSES)[number];

export function effectiveGroupStatus(
  status: GroupStatus,
  expiresAt: Date | string,
  now: Date,
): GroupStatus {
  if (status !== "OPEN") return status;
  const expiry =
    expiresAt instanceof Date ? expiresAt.getTime() : Date.parse(expiresAt);
  return Number.isFinite(expiry) && expiry <= now.getTime()
    ? "EXPIRED"
    : "OPEN";
}

export function groupMemberDisplayName(
  role: GroupMemberRole,
  userId: string,
): string {
  if (role === "HOST") return "Host";
  return `Member ${userId.slice(0, 6).toUpperCase()}`;
}

export type GroupContributionInput = {
  userId: string;
  dishId: string;
  dishName: string;
  unitPrice: number;
  quantity: number;
};

export type GroupAggregatedItem = {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
};

export function aggregateGroupContributions(
  lines: GroupContributionInput[],
): { items: GroupAggregatedItem[]; total: number } {
  const byDish = new Map<string, GroupAggregatedItem>();
  for (const line of lines) {
    const existing = byDish.get(line.dishId);
    if (existing) {
      existing.quantity += line.quantity;
      existing.lineTotal = existing.price * existing.quantity;
    } else {
      byDish.set(line.dishId, {
        dishId: line.dishId,
        name: line.dishName,
        price: line.unitPrice,
        quantity: line.quantity,
        lineTotal: line.unitPrice * line.quantity,
      });
    }
  }
  const items = [...byDish.values()].sort((a, b) =>
    a.dishId < b.dishId ? -1 : a.dishId > b.dishId ? 1 : 0,
  );
  const total = items.reduce((sum, item) => sum + item.lineTotal, 0);
  return { items, total };
}
