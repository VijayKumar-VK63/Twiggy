import { createHash } from "node:crypto";
import {
  aggregateGroupContributions,
  checkDishForProfile,
  groupMemberDisplayName,
  localMinuteOfDay,
  MAX_GROUP_ITEMS,
  MAX_GROUP_ITEMS_PER_MEMBER,
  MAX_GROUP_MEMBERS,
  type GroupMemberRole,
  type GroupMemberStatus,
  type GroupStatus,
  type GuardDish,
  type Profile,
} from "@twiggy/core";
import type { UserRow } from "./auth.js";
import {
  getRestaurantRow,
  restaurantIsOpen,
  type DishRow,
  type RestaurantRow,
} from "./catalog.js";
import type { Db } from "./db.js";

export type GroupRow = {
  id: string;
  host_id: string;
  restaurant_id: string;
  name: string | null;
  status: GroupStatus;
  revision: number;
  budget: number | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
};

export type GroupMemberRow = {
  group_id: string;
  user_id: string;
  role: GroupMemberRole;
  status: GroupMemberStatus;
  joined_at: string;
  left_at: string | null;
};

export type GroupMemberWithUser = GroupMemberRow & {
  diet: string;
  allergens: string;
  budget: number;
};

export type GroupInvitationRow = {
  id: string;
  group_id: string;
  token_digest: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
};

export type GroupCartLineRow = {
  group_id: string;
  user_id: string;
  dish_id: string;
  quantity: number;
  created_at: string;
  updated_at: string;
  dish_name: string;
  price: number;
  restaurant_id: string;
  diet: string;
  jain_friendly: number;
  allergens: string;
};

export type GroupConfirmationRow = {
  id: string;
  group_id: string;
  host_id: string;
  group_revision: number;
  snapshot_hash: string;
  total: number;
  requires_high_value_ack: number;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  order_id: string | null;
};

export type GroupContributionSnapshot = {
  userId: string;
  displayName: string;
  role: GroupMemberRole;
  dishId: string;
  dishName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export function parseAllergens(raw: string): string[] {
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

export function profileForUser(user: {
  diet: string;
  allergens: string;
  budget: number;
}): Profile {
  return {
    diet: user.diet as Profile["diet"],
    allergens: parseAllergens(user.allergens),
    budget: user.budget,
  };
}

export function expireGroups(db: Db, now: Date): void {
  const nowIso = now.toISOString();
  db.prepare(
    `UPDATE groups
     SET status = 'EXPIRED', revision = revision + 1, updated_at = ?
     WHERE status = 'OPEN' AND expires_at <= ?`,
  ).run(nowIso, nowIso);
}

export function getGroupRow(db: Db, id: string): GroupRow | null {
  const row = db
    .prepare(
      `SELECT id, host_id, restaurant_id, name, status, revision, budget,
              created_at, updated_at, expires_at
       FROM groups
       WHERE id = ?`,
    )
    .get(id) as GroupRow | undefined;
  return row ?? null;
}

export function getMembershipRow(
  db: Db,
  groupId: string,
  userId: string,
): GroupMemberRow | null {
  const row = db
    .prepare(
      `SELECT group_id, user_id, role, status, joined_at, left_at
       FROM group_members
       WHERE group_id = ? AND user_id = ?`,
    )
    .get(groupId, userId) as GroupMemberRow | undefined;
  return row ?? null;
}

export function listActiveMembers(
  db: Db,
  groupId: string,
): GroupMemberWithUser[] {
  return db
    .prepare(
      `SELECT gm.group_id, gm.user_id, gm.role, gm.status, gm.joined_at,
              gm.left_at, u.diet, u.allergens, u.budget
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? AND gm.status = 'ACTIVE'
       ORDER BY gm.joined_at,
                CASE gm.role WHEN 'HOST' THEN 0 ELSE 1 END,
                gm.user_id`,
    )
    .all(groupId) as GroupMemberWithUser[];
}

export function getMemberWithUser(
  db: Db,
  groupId: string,
  userId: string,
): GroupMemberWithUser | null {
  const row = db
    .prepare(
      `SELECT gm.group_id, gm.user_id, gm.role, gm.status, gm.joined_at,
              gm.left_at, u.diet, u.allergens, u.budget
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ? AND gm.user_id = ?`,
    )
    .get(groupId, userId) as GroupMemberWithUser | undefined;
  return row ?? null;
}

export function listGroupCartLines(
  db: Db,
  groupId: string,
): GroupCartLineRow[] {
  return db
    .prepare(
      `SELECT gci.group_id, gci.user_id, gci.dish_id, gci.quantity,
              gci.created_at, gci.updated_at, d.name AS dish_name,
              d.price, d.restaurant_id, d.diet, d.jain_friendly, d.allergens
       FROM group_cart_items gci
       JOIN dishes d ON d.id = gci.dish_id
       JOIN group_members gm
         ON gm.group_id = gci.group_id AND gm.user_id = gci.user_id
       WHERE gci.group_id = ? AND gm.status = 'ACTIVE'
       ORDER BY gci.user_id, gci.dish_id`,
    )
    .all(groupId) as GroupCartLineRow[];
}

export function getGroupRestaurant(
  db: Db,
  group: GroupRow,
): RestaurantRow | null {
  return getRestaurantRow(db, group.restaurant_id);
}

export function groupRestaurantSummary(
  restaurant: RestaurantRow,
  now: Date,
) {
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    rating: restaurant.rating,
    priceBand: restaurant.price_band,
    isOpen: restaurantIsOpen(
      restaurant,
      localMinuteOfDay(now, "Asia/Kolkata"),
    ),
  };
}

export function groupSnapshot(
  db: Db,
  group: GroupRow,
  viewerId: string,
  now: Date,
) {
  const membership = getMembershipRow(db, group.id, viewerId);
  if (!membership || membership.status !== "ACTIVE") return null;
  const restaurant = getGroupRestaurant(db, group);
  if (!restaurant) return null;
  const members = listActiveMembers(db, group.id);
  return {
    id: group.id,
    name: group.name,
    status: group.status,
    revision: group.revision,
    budget: group.budget,
    maxMembers: MAX_GROUP_MEMBERS,
    memberCount: members.length,
    myRole: membership.role,
    restaurant: groupRestaurantSummary(restaurant, now),
    createdAt: group.created_at,
    updatedAt: group.updated_at,
    expiresAt: group.expires_at,
    members: members.map((member) => ({
      userId: member.user_id,
      displayName: groupMemberDisplayName(member.role, member.user_id),
      role: member.role,
      status: member.status,
      joinedAt: member.joined_at,
    })),
  };
}

export function groupSummary(
  db: Db,
  group: GroupRow,
  viewerId: string,
  now: Date,
) {
  const snapshot = groupSnapshot(db, group, viewerId, now);
  if (!snapshot) return null;
  const { members: _members, ...summary } = snapshot;
  return summary;
}

export type BasketPolicyIssue =
  | { kind: "dish-missing"; dishId: string }
  | { kind: "member-missing"; userId: string }
  | { kind: "dish-not-allowed"; userId: string; dishId: string }
  | { kind: "member-budget"; userId: string }
  | { kind: "group-budget" }
  | { kind: "empty" };

export type GroupBasketPolicy =
  | {
      ok: true;
      lines: GroupCartLineRow[];
      contributions: GroupContributionSnapshot[];
      members: GroupMemberWithUser[];
      total: number;
      aggregatedItems: ReturnType<typeof aggregateGroupContributions>["items"];
    }
  | { ok: false; issue: BasketPolicyIssue };

export function evaluateGroupBasket(
  db: Db,
  group: GroupRow,
  lines: GroupCartLineRow[] = listGroupCartLines(db, group.id),
): GroupBasketPolicy {
  if (lines.length === 0) {
    return { ok: false, issue: { kind: "empty" } };
  }
  const members = listActiveMembers(db, group.id);
  const byUser = new Map(members.map((member) => [member.user_id, member]));
  const contributions: GroupContributionSnapshot[] = [];
  const memberSubtotals = new Map<string, number>();
  for (const line of lines) {
    const member = byUser.get(line.user_id);
    if (!member) {
      return {
        ok: false,
        issue: { kind: "member-missing", userId: line.user_id },
      };
    }
    if (line.restaurant_id !== group.restaurant_id) {
      return {
        ok: false,
        issue: { kind: "dish-missing", dishId: line.dish_id },
      };
    }
    const dishCheck = checkDishForProfile(profileForUser(member), {
      diet: line.diet as GuardDish["diet"],
      jainFriendly: line.jain_friendly !== 0,
      allergens: parseAllergens(line.allergens),
    });
    if (!dishCheck.ok) {
      return {
        ok: false,
        issue: {
          kind: "dish-not-allowed",
          userId: line.user_id,
          dishId: line.dish_id,
        },
      };
    }
    const lineTotal = line.price * line.quantity;
    memberSubtotals.set(
      line.user_id,
      (memberSubtotals.get(line.user_id) ?? 0) + lineTotal,
    );
    contributions.push({
      userId: line.user_id,
      displayName: groupMemberDisplayName(member.role, member.user_id),
      role: member.role,
      dishId: line.dish_id,
      dishName: line.dish_name,
      quantity: line.quantity,
      unitPrice: line.price,
      lineTotal,
    });
  }
  for (const [userId, subtotal] of memberSubtotals) {
    const member = byUser.get(userId);
    if (member && subtotal > member.budget) {
      return { ok: false, issue: { kind: "member-budget", userId } };
    }
  }
  const aggregated = aggregateGroupContributions(
    lines.map((line) => ({
      userId: line.user_id,
      dishId: line.dish_id,
      dishName: line.dish_name,
      unitPrice: line.price,
      quantity: line.quantity,
    })),
  );
  if (group.budget !== null && aggregated.total > group.budget) {
    return { ok: false, issue: { kind: "group-budget" } };
  }
  return {
    ok: true,
    lines,
    contributions,
    members,
    total: aggregated.total,
    aggregatedItems: aggregated.items,
  };
}

export function basketPolicyError(
  issue: BasketPolicyIssue,
  viewerId: string,
): { status: number; error: string } {
  switch (issue.kind) {
    case "empty":
      return { status: 409, error: "group basket is empty" };
    case "dish-missing":
      return { status: 409, error: "group basket has an unavailable dish" };
    case "member-missing":
      return { status: 409, error: "group membership changed" };
    case "dish-not-allowed":
      return issue.userId === viewerId
        ? { status: 409, error: "group basket has a dish not allowed for you" }
        : {
            status: 409,
            error: "group basket contains a dish not allowed for a member",
          };
    case "member-budget":
      return issue.userId === viewerId
        ? { status: 409, error: "member budget exceeded" }
        : {
            status: 409,
            error: "group basket exceeds a member's budget",
          };
    case "group-budget":
      return { status: 409, error: "group budget exceeded" };
  }
}

export function computeGroupSnapshotHash(
  db: Db,
  group: GroupRow,
  now: Date,
): { hash: string; total: number } {
  const lines = listGroupCartLines(db, group.id);
  const members = listActiveMembers(db, group.id);
  const restaurant = getGroupRestaurant(db, group);
  const payload = {
    format: "group_v1",
    groupId: group.id,
    hostId: group.host_id,
    restaurantId: group.restaurant_id,
    groupRevision: group.revision,
    groupBudget: group.budget,
    restaurantIsOpen: restaurant
      ? restaurantIsOpen(
          restaurant,
          localMinuteOfDay(now, "Asia/Kolkata"),
        )
      : false,
    members: members
      .map((member) => ({
        userId: member.user_id,
        role: member.role,
        diet: member.diet,
        allergens: parseAllergens(member.allergens).sort(),
        budget: member.budget,
      }))
      .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0)),
    lines: lines
      .map((line) => ({
        userId: line.user_id,
        dishId: line.dish_id,
        dishName: line.dish_name,
        quantity: line.quantity,
        price: line.price,
      }))
      .sort((a, b) =>
        a.userId < b.userId
          ? -1
          : a.userId > b.userId
            ? 1
            : a.dishId < b.dishId
              ? -1
              : a.dishId > b.dishId
                ? 1
                : 0,
      ),
  };
  const total = lines.reduce(
    (sum, line) => sum + line.price * line.quantity,
    0,
  );
  return {
    hash: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
    total,
  };
}

export function groupBasketSnapshot(
  db: Db,
  group: GroupRow,
  viewer: UserRow,
  now: Date,
) {
  const membership = getMembershipRow(db, group.id, viewer.id);
  if (!membership || membership.status !== "ACTIVE") return null;
  const restaurant = getGroupRestaurant(db, group);
  if (!restaurant) return null;
  const lines = listGroupCartLines(db, group.id);
  const activeMembers = listActiveMembers(db, group.id);
  const memberById = new Map(activeMembers.map((m) => [m.user_id, m]));
  const policy = evaluateGroupBasket(db, group, lines);
  const aggregated = aggregateGroupContributions(
    lines.map((line) => ({
      userId: line.user_id,
      dishId: line.dish_id,
      dishName: line.dish_name,
      unitPrice: line.price,
      quantity: line.quantity,
    })),
  );
  const items = lines
    .map((line) => {
      const member = memberById.get(line.user_id);
      const role: GroupMemberRole = member?.role ?? "PARTICIPANT";
      return {
        userId: line.user_id,
        displayName: groupMemberDisplayName(role, line.user_id),
        role,
        dishId: line.dish_id,
        dishName: line.dish_name,
        unitPrice: line.price,
        quantity: line.quantity,
        lineTotal: line.price * line.quantity,
        canEdit: line.user_id === viewer.id,
      };
    })
    .sort((a, b) =>
      a.userId < b.userId
        ? -1
        : a.userId > b.userId
          ? 1
          : a.dishId < b.dishId
            ? -1
            : a.dishId > b.dishId
              ? 1
              : 0,
    );
  const memberTotals = activeMembers.map((member) => {
    const memberLines = lines.filter((line) => line.user_id === member.user_id);
    return {
      userId: member.user_id,
      displayName: groupMemberDisplayName(member.role, member.user_id),
      role: member.role,
      itemCount: memberLines.reduce((sum, line) => sum + line.quantity, 0),
      lineCount: memberLines.length,
      subtotal: memberLines.reduce(
        (sum, line) => sum + line.price * line.quantity,
        0,
      ),
      isMe: member.user_id === viewer.id,
    };
  });
  const myLines = lines.filter((line) => line.user_id === viewer.id);
  const mySubtotal = myLines.reduce(
    (sum, line) => sum + line.price * line.quantity,
    0,
  );
  const groupOpen =
    group.status === "OPEN" &&
    Date.parse(group.expires_at) > now.getTime();
  const checkoutReady =
    groupOpen &&
    policy.ok &&
    restaurantIsOpen(restaurant, localMinuteOfDay(now, "Asia/Kolkata"));

  return {
    groupId: group.id,
    status: group.status,
    revision: group.revision,
    restaurant: groupRestaurantSummary(restaurant, now),
    groupBudget: group.budget,
    remainingGroupBudget:
      group.budget === null ? null : group.budget - aggregated.total,
    total: aggregated.total,
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    lineCount: lines.length,
    checkoutReady,
    mySummary: {
      itemCount: myLines.reduce((sum, line) => sum + line.quantity, 0),
      lineCount: myLines.length,
      subtotal: mySubtotal,
      budget: viewer.budget,
      remainingBudget: viewer.budget - mySubtotal,
    },
    memberTotals,
    items,
    aggregatedItems: aggregated.items,
  };
}

export function remainingGroupSlotCount(
  db: Db,
  groupId: string,
): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM group_members
       WHERE group_id = ? AND status = 'ACTIVE'`,
    )
    .get(groupId) as { count: number };
  return MAX_GROUP_MEMBERS - row.count;
}

export function groupMemberLineCount(
  db: Db,
  groupId: string,
  userId: string,
): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM group_cart_items
       WHERE group_id = ? AND user_id = ?`,
    )
    .get(groupId, userId) as { count: number };
  return row.count;
}

export function groupLineCount(db: Db, groupId: string): number {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM group_cart_items WHERE group_id = ?")
    .get(groupId) as { count: number };
  return row.count;
}

export function assertWithinItemCaps(
  db: Db,
  groupId: string,
  userId: string,
  addingNewLine: boolean,
): string | null {
  if (
    addingNewLine &&
    groupMemberLineCount(db, groupId, userId) >= MAX_GROUP_ITEMS_PER_MEMBER
  ) {
    return `group basket allows at most ${MAX_GROUP_ITEMS_PER_MEMBER} items per member`;
  }
  if (addingNewLine && groupLineCount(db, groupId) >= MAX_GROUP_ITEMS) {
    return `group basket allows at most ${MAX_GROUP_ITEMS} items`;
  }
  return null;
}


export function toDishForGuard(dish: DishRow): GuardDish {
  return {
    diet: dish.diet as GuardDish["diet"],
    jainFriendly: dish.jain_friendly !== 0,
    allergens: parseAllergens(dish.allergens),
  };
}
