import { randomBytes, randomUUID } from "node:crypto";
import {
  canCancelAt,
  checkDishForProfile,
  DEFAULT_GROUPS_LIST_LIMIT,
  estimateEtaMinutes,
  GROUP_INVITATION_TTL_SECONDS,
  GROUP_NAME_MAX_LENGTH,
  GROUP_TTL_SECONDS,
  haversineKm,
  HIGH_VALUE_THRESHOLD_RUPEES,
  localMinuteOfDay,
  MAX_ACTIVE_GROUPS_PER_HOST,
  MAX_GROUP_ITEM_QUANTITY,
  MAX_GROUP_ITEMS_PER_MEMBER,
  MAX_GROUPS_LIST_LIMIT,
  orderStatusAt,
  requiresHighValueAck,
  type GroupStatus,
  type OrderStatus,
} from "@twiggy/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { authenticate, hashToken, type UserRow } from "../auth.js";
import {
  getDishRow,
  getRestaurantRow,
  listDishRows,
  restaurantIsOpen,
  type DishRow,
  type RestaurantRow,
} from "../catalog.js";
import { CITY_CENTRES, type City } from "../cities.js";
import { GROUPS_PATH, GROUP_JOIN_PATH } from "../contract.js";
import type { Db } from "../db.js";
import {
  assertWithinItemCaps,
  basketPolicyError,
  computeGroupSnapshotHash,
  evaluateGroupBasket,
  expireGroups,
  getGroupRestaurant,
  getGroupRow,
  getMemberWithUser,
  getMembershipRow,
  groupBasketSnapshot,
  groupRestaurantSummary,
  groupSnapshot,
  groupSummary,
  listActiveMembers,
  listGroupCartLines,
  parseAllergens,
  profileForUser,
  remainingGroupSlotCount,
  toDishForGuard,
  type GroupCartLineRow,
  type GroupConfirmationRow,
  type GroupMemberWithUser,
  type GroupRow,
} from "../groups.js";
import { formatValidationError } from "../validation.js";

type RouteResult = { status: number; body: unknown };

type GroupOrderRow = {
  id: string;
  user_id: string;
  restaurant_id: string;
  items: string;
  total: number;
  placed_at: string;
  cancelled_at: string | null;
  prep_minutes: number;
  eta_minutes: number;
  group_id: string | null;
  idempotency_key: string | null;
  restaurant_name: string | null;
};

type GroupContributionRow = {
  user_id: string;
  display_name: string;
  dish_id: string;
  dish_name: string;
  quantity: number;
  unit_price: number;
};

const GROUP_CONFIRMATION_TTL_MS = 5 * 60 * 1000;

const createGroupSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["restaurantId"],
    properties: {
      restaurantId: { type: "string", minLength: 1, maxLength: 64 },
      name: { type: "string", minLength: 1, maxLength: GROUP_NAME_MAX_LENGTH },
      budget: { type: "integer", minimum: 0, maximum: 1_000_000 },
    },
  },
};

const listGroupsSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      limit: {
        type: "integer",
        minimum: 1,
        maximum: MAX_GROUPS_LIST_LIMIT,
        default: DEFAULT_GROUPS_LIST_LIMIT,
      },
    },
  },
};

const joinGroupSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["token"],
    properties: {
      token: {
        type: "string",
        minLength: 43,
        maxLength: 43,
        pattern: "^[A-Za-z0-9_-]{43}$",
      },
    },
  },
};

const addGroupItemSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["dishId"],
    properties: {
      dishId: { type: "string", minLength: 1, maxLength: 64 },
      quantity: {
        type: "integer",
        minimum: 1,
        maximum: MAX_GROUP_ITEM_QUANTITY,
      },
      expectedRevision: { type: "integer", minimum: 1 },
    },
  },
};

const setGroupItemSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["quantity"],
    properties: {
      quantity: {
        type: "integer",
        minimum: 0,
        maximum: MAX_GROUP_ITEM_QUANTITY,
      },
      expectedRevision: { type: "integer", minimum: 1 },
    },
  },
};

const groupCheckoutSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["confirmationId"],
    properties: {
      confirmationId: { type: "string", minLength: 1, maxLength: 64 },
      acknowledgeHighValue: { type: "boolean" },
      idempotencyKey: { type: "string", maxLength: 200 },
    },
  },
};

function transaction<T>(db: Db, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Transaction may already have been rolled back.
    }
    throw error;
  }
}

function send(reply: FastifyReply, result: RouteResult) {
  return reply.code(result.status).send(result.body);
}

function errorResult(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

function userLocation(user: UserRow): { lat: number; lng: number } {
  if (user.lat !== null && user.lng !== null) {
    return { lat: user.lat, lng: user.lng };
  }
  return CITY_CENTRES[user.city as City] ?? CITY_CENTRES.Pune;
}

function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

function parseOptionalRevision(
  raw: unknown,
): { ok: true; value: number | undefined } | { ok: false } {
  if (raw === undefined) return { ok: true, value: undefined };
  const value =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && /^[1-9]\d*$/.test(raw)
        ? Number(raw)
        : Number.NaN;
  if (!Number.isInteger(value) || value < 1) return { ok: false };
  return { ok: true, value };
}

function normalizeIdempotencyKey(
  bodyKey: unknown,
  headerKey: string | string[] | undefined,
): { key: string | null; tooLong: boolean } {
  const raw =
    typeof bodyKey === "string"
      ? bodyKey
      : Array.isArray(headerKey)
        ? headerKey[0]
        : headerKey;
  if (raw === undefined) return { key: null, tooLong: false };
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { key: null, tooLong: false };
  if (trimmed.length > 200) return { key: null, tooLong: true };
  return { key: trimmed, tooLong: false };
}

function parseOrderItems(raw: string) {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const GROUP_ORDER_SELECT = `
  SELECT o.id, o.user_id, o.restaurant_id, o.items, o.total,
         o.placed_at, o.cancelled_at, o.prep_minutes, o.eta_minutes,
         o.group_id, o.idempotency_key, r.name AS restaurant_name
  FROM orders o
  LEFT JOIN restaurants r ON r.id = o.restaurant_id
`;

function getGroupOrderByGroup(db: Db, groupId: string): GroupOrderRow | null {
  const row = db
    .prepare(`${GROUP_ORDER_SELECT} WHERE o.group_id = ?`)
    .get(groupId) as GroupOrderRow | undefined;
  return row ?? null;
}

function getGroupOrderByIdempotency(
  db: Db,
  userId: string,
  idempotencyKey: string,
): GroupOrderRow | null {
  const row = db
    .prepare(
      `${GROUP_ORDER_SELECT}
       WHERE o.user_id = ? AND o.idempotency_key = ? AND o.group_id IS NOT NULL`,
    )
    .get(userId, idempotencyKey) as GroupOrderRow | undefined;
  return row ?? null;
}

function toGroupOrderView(db: Db, row: GroupOrderRow, now: Date) {
  const contributions = db
    .prepare(
      `SELECT user_id, display_name, dish_id, dish_name, quantity, unit_price
       FROM group_order_contributions
       WHERE order_id = ?
       ORDER BY user_id, dish_id`,
    )
    .all(row.id) as GroupContributionRow[];
  const status: OrderStatus = orderStatusAt({
    placedAt: new Date(row.placed_at),
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : null,
    now,
    prepMinutes: row.prep_minutes,
    etaMinutes: row.eta_minutes,
  });
  return {
    id: row.id,
    groupId: row.group_id,
    restaurantId: row.restaurant_id,
    ...(row.restaurant_name ? { restaurantName: row.restaurant_name } : {}),
    items: parseOrderItems(row.items),
    contributions: contributions.map((contribution) => ({
      userId: contribution.user_id,
      displayName: contribution.display_name,
      dishId: contribution.dish_id,
      dishName: contribution.dish_name,
      quantity: contribution.quantity,
      unitPrice: contribution.unit_price,
      lineTotal: contribution.unit_price * contribution.quantity,
    })),
    total: row.total,
    status,
    placedAt: row.placed_at,
    etaMinutes: row.eta_minutes,
    cancelledAt: row.cancelled_at,
  };
}

type PreparedGroupCheckout = {
  policy: Extract<ReturnType<typeof evaluateGroupBasket>, { ok: true }>;
  restaurant: RestaurantRow;
  snapshotHash: string;
  etaMinutes: number;
  total: number;
  requiresHighValueAck: boolean;
};

function prepareGroupCheckout(
  db: Db,
  group: GroupRow,
  host: UserRow,
  now: Date,
): { ok: true; value: PreparedGroupCheckout } | { ok: false; result: RouteResult } {
  const lines = listGroupCartLines(db, group.id);
  const policy = evaluateGroupBasket(db, group, lines);
  if (!policy.ok) {
    const failure = basketPolicyError(policy.issue, host.id);
    return {
      ok: false,
      result: errorResult(failure.status, failure.error),
    };
  }
  const restaurant = getGroupRestaurant(db, group);
  if (!restaurant) {
    return { ok: false, result: errorResult(404, "restaurant not found") };
  }
  if (
    !restaurantIsOpen(
      restaurant,
      localMinuteOfDay(now, "Asia/Kolkata"),
    )
  ) {
    return { ok: false, result: errorResult(409, "restaurant closed") };
  }
  const snapshot = computeGroupSnapshotHash(db, group, now);
  const location = userLocation(host);
  const distanceKm = haversineKm(location, {
    lat: restaurant.lat,
    lng: restaurant.lng,
  });
  const etaMinutes = estimateEtaMinutes(
    restaurant.prep_minutes,
    distanceKm,
  );
  return {
    ok: true,
    value: {
      policy,
      restaurant,
      snapshotHash: snapshot.hash,
      etaMinutes,
      total: policy.total,
      requiresHighValueAck: requiresHighValueAck(policy.total),
    },
  };
}

function activeMembership(
  db: Db,
  groupId: string,
  userId: string,
): GroupMemberWithUser | null {
  const membership = getMemberWithUser(db, groupId, userId);
  if (!membership || membership.status !== "ACTIVE") return null;
  return membership;
}

function activeGroupAccess(
  db: Db,
  groupId: string,
  userId: string,
): { group: GroupRow; membership: GroupMemberWithUser } | null {
  const group = getGroupRow(db, groupId);
  if (!group) return null;
  const membership = activeMembership(db, groupId, userId);
  if (!membership) return null;
  return { group, membership };
}

function hostGroupAccess(
  db: Db,
  groupId: string,
  userId: string,
): { group: GroupRow; membership: GroupMemberWithUser } | RouteResult {
  const access = activeGroupAccess(db, groupId, userId);
  if (!access) return errorResult(404, "group not found");
  if (access.membership.role !== "HOST") {
    return errorResult(403, "forbidden");
  }
  return access;
}

function basketItemResponse(
  db: Db,
  groupId: string,
  viewer: UserRow,
  now: Date,
) {
  const group = getGroupRow(db, groupId);
  if (!group) return null;
  return groupBasketSnapshot(db, group, viewer, now);
}

function groupMenuRestaurant(
  restaurant: RestaurantRow,
  now: Date,
) {
  return groupRestaurantSummary(restaurant, now);
}

function groupMenuDish(row: DishRow) {
  return {
    id: row.id,
    name: row.name,
    diet: row.diet,
    jainFriendly: row.jain_friendly !== 0,
    spiceLevel: row.spice_level,
    allergens: parseAllergens(row.allergens),
    price: row.price,
    prepMinutes: row.prep_minutes,
    rating: row.rating,
  };
}

export function registerGroupRoutes(
  app: FastifyInstance,
  db: Db,
  clock: () => Date,
): void {
  app.post(
    GROUPS_PATH,
    { schema: createGroupSchema, attachValidation: true },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }
      const body = request.body as {
        restaurantId: string;
        name?: string;
        budget?: number;
      };
      const name = body.name === undefined ? null : body.name.trim();
      if (body.name !== undefined && name === "") {
        return reply
          .code(400)
          .send({ error: "name: must be at least 1 characters" });
      }
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const groupCount = db
          .prepare(
            `SELECT COUNT(*) AS count FROM groups
             WHERE host_id = ? AND status = 'OPEN'`,
          )
          .get(user.id) as { count: number };
        if (groupCount.count >= MAX_ACTIVE_GROUPS_PER_HOST) {
          return errorResult(409, "group limit reached");
        }
        const restaurant = getRestaurantRow(db, body.restaurantId);
        if (!restaurant) {
          return errorResult(404, "restaurant not found");
        }
        if (
          !restaurantIsOpen(
            restaurant,
            localMinuteOfDay(now, "Asia/Kolkata"),
          )
        ) {
          return errorResult(409, "restaurant closed");
        }
        const groupId = randomUUID();
        const nowIso = now.toISOString();
        const expiresAt = new Date(
          now.getTime() + GROUP_TTL_SECONDS * 1000,
        ).toISOString();
        db.prepare(
          `INSERT INTO groups (
             id, host_id, restaurant_id, name, status, revision, budget,
             created_at, updated_at, expires_at
           ) VALUES (?, ?, ?, ?, 'OPEN', 1, ?, ?, ?, ?)`,
        ).run(
          groupId,
          user.id,
          restaurant.id,
          name,
          body.budget ?? null,
          nowIso,
          nowIso,
          expiresAt,
        );
        db.prepare(
          `INSERT INTO group_members (
             group_id, user_id, role, status, joined_at, left_at
           ) VALUES (?, ?, 'HOST', 'ACTIVE', ?, NULL)`,
        ).run(groupId, user.id, nowIso);
        const group = getGroupRow(db, groupId);
        return {
          status: 201,
          body: group ? groupSnapshot(db, group, user.id, now) : null,
        };
      });
      return send(reply, result);
    },
  );

  app.get(
    GROUPS_PATH,
    {
      schema: listGroupsSchema,
      attachValidation: true,
      preValidation: async (request) => {
        const query = request.query as Record<string, unknown>;
        if (
          typeof query.limit === "string" &&
          /^\d{1,2}$/.test(query.limit)
        ) {
          query.limit = Number(query.limit);
        }
      },
    },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }
      const query = request.query as { limit?: number };
      const limit = query.limit ?? DEFAULT_GROUPS_LIST_LIMIT;
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const rows = db
          .prepare(
            `SELECT g.id, g.host_id, g.restaurant_id, g.name, g.status,
                    g.revision, g.budget, g.created_at, g.updated_at,
                    g.expires_at
             FROM groups g
             JOIN group_members gm
               ON gm.group_id = g.id AND gm.user_id = ? AND gm.status = 'ACTIVE'
             WHERE g.status = 'OPEN'
             ORDER BY g.updated_at DESC, g.id DESC
             LIMIT ?`,
          )
          .all(user.id, limit) as GroupRow[];
        return {
          status: 200,
          body: {
            groups: rows
              .map((row) => groupSummary(db, row, user.id, now))
              .filter((summary) => summary !== null),
          },
        };
      });
      return send(reply, result);
    },
  );

  app.post(
    GROUP_JOIN_PATH,
    { schema: joinGroupSchema, attachValidation: true },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }
      const body = request.body as { token: string };
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const invitation = db
          .prepare(
            `SELECT id, group_id, token_digest, created_at, expires_at,
                    revoked_at
             FROM group_invitations
             WHERE token_digest = ?`,
          )
          .get(hashToken(body.token)) as
          | {
              id: string;
              group_id: string;
              token_digest: string;
              created_at: string;
              expires_at: string;
              revoked_at: string | null;
            }
          | undefined;
        if (
          !invitation ||
          invitation.revoked_at !== null ||
          Date.parse(invitation.expires_at) <= now.getTime()
        ) {
          return errorResult(404, "invitation is invalid or expired");
        }
        const group = getGroupRow(db, invitation.group_id);
        if (!group || group.status !== "OPEN") {
          return errorResult(404, "invitation is invalid or expired");
        }
        const existing = getMembershipRow(db, group.id, user.id);
        if (existing?.status === "ACTIVE") {
          return {
            status: 200,
            body: groupSnapshot(db, group, user.id, now),
          };
        }
        if (existing?.status === "REMOVED") {
          return errorResult(403, "forbidden");
        }
        if (remainingGroupSlotCount(db, group.id) <= 0) {
          return errorResult(409, "group full");
        }
        const nowIso = now.toISOString();
        if (existing) {
          db.prepare(
            `UPDATE group_members
             SET status = 'ACTIVE', left_at = NULL, joined_at = ?
             WHERE group_id = ? AND user_id = ?`,
          ).run(nowIso, group.id, user.id);
        } else {
          db.prepare(
            `INSERT INTO group_members (
               group_id, user_id, role, status, joined_at, left_at
             ) VALUES (?, ?, 'PARTICIPANT', 'ACTIVE', ?, NULL)`,
          ).run(group.id, user.id, nowIso);
        }
        db.prepare(
          `UPDATE groups SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(nowIso, group.id);
        const updated = getGroupRow(db, group.id)!;
        return {
          status: 200,
          body: groupSnapshot(db, updated, user.id, now),
        };
      });
      return send(reply, result);
    },
  );

  app.get(`${GROUPS_PATH}/:groupId`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const group = getGroupRow(db, groupId);
      if (!group) return errorResult(404, "group not found");
      const snapshot = groupSnapshot(db, group, user.id, now);
      if (!snapshot) return errorResult(404, "group not found");
      return { status: 200, body: snapshot };
    });
    return send(reply, result);
  });

  app.post(
    `${GROUPS_PATH}/:groupId/invitations`,
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      const { groupId } = request.params as { groupId: string };
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const access = hostGroupAccess(db, groupId, user.id);
        if ("status" in access) return access;
        if (access.group.status !== "OPEN") {
          return errorResult(409, "group closed");
        }
        const token = generateToken();
        const invitationId = randomUUID();
        const createdIso = now.toISOString();
        const expiresAt = new Date(
          Math.min(
            now.getTime() + GROUP_INVITATION_TTL_SECONDS * 1000,
            Date.parse(access.group.expires_at),
          ),
        ).toISOString();
        if (Date.parse(expiresAt) <= now.getTime()) {
          return errorResult(409, "group closed");
        }
        db.prepare(
          `UPDATE group_invitations SET revoked_at = ?
           WHERE group_id = ? AND revoked_at IS NULL AND expires_at > ?`,
        ).run(createdIso, groupId, createdIso);
        db.prepare(
          `INSERT INTO group_invitations (
             id, group_id, token_digest, created_at, expires_at, revoked_at
           ) VALUES (?, ?, ?, ?, ?, NULL)`,
        ).run(
          invitationId,
          groupId,
          hashToken(token),
          createdIso,
          expiresAt,
        );
        db.prepare(
          `UPDATE groups SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(createdIso, groupId);
        return {
          status: 201,
          body: {
            invitation: {
              id: invitationId,
              groupId,
              createdAt: createdIso,
              expiresAt,
              sharePath: `/groups/join#${token}`,
            },
            token,
          },
        };
      });
      return send(reply, result);
    },
  );

  app.post(
    `${GROUPS_PATH}/:groupId/invitations/revoke`,
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      const { groupId } = request.params as { groupId: string };
      const body = (request.body ?? {}) as { invitationId?: unknown };
      if (
        body.invitationId !== undefined &&
        (typeof body.invitationId !== "string" ||
          body.invitationId.length < 1 ||
          body.invitationId.length > 64)
      ) {
        return reply
          .code(400)
          .send({ error: "invitationId: must be a string" });
      }
      const invitationId =
        typeof body.invitationId === "string" ? body.invitationId : undefined;
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const access = hostGroupAccess(db, groupId, user.id);
        if ("status" in access) return access;
        if (access.group.status !== "OPEN") {
          return errorResult(409, "group closed");
        }
        const nowIso = now.toISOString();
        let revokedCount = 0;
        if (invitationId !== undefined) {
          const existing = db
            .prepare(
              `SELECT id FROM group_invitations
               WHERE id = ? AND group_id = ? AND revoked_at IS NULL
                 AND expires_at > ?`,
            )
            .get(invitationId, groupId, nowIso) as
            | { id: string }
            | undefined;
          if (!existing) {
            return errorResult(404, "invitation not found");
          }
          db.prepare(
            `UPDATE group_invitations SET revoked_at = ? WHERE id = ?`,
          ).run(nowIso, invitationId);
          revokedCount = 1;
        } else {
          const changes = db
            .prepare(
              `UPDATE group_invitations SET revoked_at = ?
               WHERE group_id = ? AND revoked_at IS NULL
                 AND expires_at > ?`,
            )
            .run(nowIso, groupId, nowIso) as { changes?: number | bigint };
          revokedCount = Number(changes.changes ?? 0);
        }
        let revision = access.group.revision;
        if (revokedCount > 0) {
          db.prepare(
            `UPDATE groups SET revision = revision + 1, updated_at = ?
             WHERE id = ?`,
          ).run(nowIso, groupId);
          revision += 1;
        }
        return {
          status: 200,
          body: { groupId, revision, revokedCount },
        };
      });
      return send(reply, result);
    },
  );

  app.post(`${GROUPS_PATH}/:groupId/leave`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = activeGroupAccess(db, groupId, user.id);
      if (!access) return errorResult(404, "group not found");
      if (access.membership.role === "HOST") {
        return errorResult(409, "host cannot leave");
      }
      if (access.group.status !== "OPEN") {
        return errorResult(409, "group closed");
      }
      const nowIso = now.toISOString();
      db.prepare(
        `UPDATE group_members
         SET status = 'LEFT', left_at = ?
         WHERE group_id = ? AND user_id = ?`,
      ).run(nowIso, groupId, user.id);
      db.prepare(
        "DELETE FROM group_cart_items WHERE group_id = ? AND user_id = ?",
      ).run(groupId, user.id);
      db.prepare(
        `UPDATE groups SET revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      ).run(nowIso, groupId);
      return {
        status: 200,
        body: {
          groupId,
          status: "LEFT",
          revision: access.group.revision + 1,
        },
      };
    });
    return send(reply, result);
  });

  app.post(
    `${GROUPS_PATH}/:groupId/members/:memberId/remove`,
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      const { groupId, memberId } = request.params as {
        groupId: string;
        memberId: string;
      };
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const access = hostGroupAccess(db, groupId, user.id);
        if ("status" in access) return access;
        if (access.group.status !== "OPEN") {
          return errorResult(409, "group closed");
        }
        const target = getMembershipRow(db, groupId, memberId);
        if (target?.role === "HOST" || memberId === access.group.host_id) {
          return errorResult(400, "cannot remove host");
        }
        if (!target || target.status !== "ACTIVE") {
          return errorResult(404, "member not found");
        }
        const nowIso = now.toISOString();
        db.prepare(
          `UPDATE group_members
           SET status = 'REMOVED', left_at = ?
           WHERE group_id = ? AND user_id = ?`,
        ).run(nowIso, groupId, memberId);
        db.prepare(
          "DELETE FROM group_cart_items WHERE group_id = ? AND user_id = ?",
        ).run(groupId, memberId);
        db.prepare(
          `UPDATE groups SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(nowIso, groupId);
        const updated = getGroupRow(db, groupId)!;
        return {
          status: 200,
          body: groupSnapshot(db, updated, user.id, now),
        };
      });
      return send(reply, result);
    },
  );

  app.post(`${GROUPS_PATH}/:groupId/cancel`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = hostGroupAccess(db, groupId, user.id);
      if ("status" in access) return access;
      if (access.group.status !== "OPEN") {
        return errorResult(409, "group closed");
      }
      const nowIso = now.toISOString();
      db.prepare(
        `UPDATE groups
         SET status = 'CANCELLED', revision = revision + 1, updated_at = ?
         WHERE id = ?`,
      ).run(nowIso, groupId);
      db.prepare(
        `UPDATE group_invitations SET revoked_at = ?
         WHERE group_id = ? AND revoked_at IS NULL`,
      ).run(nowIso, groupId);
      const updated = getGroupRow(db, groupId)!;
      return {
        status: 200,
        body: groupSnapshot(db, updated, user.id, now),
      };
    });
    return send(reply, result);
  });

  app.get(`${GROUPS_PATH}/:groupId/menu`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = activeGroupAccess(db, groupId, user.id);
      if (!access) return errorResult(404, "group not found");
      const restaurant = getGroupRestaurant(db, access.group);
      if (!restaurant) {
        return errorResult(404, "restaurant not found");
      }
      const profile = profileForUser(user);
      const dishes = listDishRows(db, restaurant.id)
        .filter((dish) =>
          checkDishForProfile(profile, toDishForGuard(dish)).ok,
        )
        .map(groupMenuDish)
        .sort((a, b) =>
          a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1,
        );
      return {
        status: 200,
        body: {
          group: {
            id: access.group.id,
            status: access.group.status,
            revision: access.group.revision,
          },
          restaurant: groupMenuRestaurant(restaurant, now),
          dishes,
        },
      };
    });
    return send(reply, result);
  });

  app.get(`${GROUPS_PATH}/:groupId/items`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = activeGroupAccess(db, groupId, user.id);
      if (!access) return errorResult(404, "group not found");
      const basket = basketItemResponse(db, groupId, user, now);
      if (!basket) return errorResult(404, "group not found");
      return { status: 200, body: basket };
    });
    return send(reply, result);
  });

  app.post(
    `${GROUPS_PATH}/:groupId/items`,
    { schema: addGroupItemSchema, attachValidation: true },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }
      const { groupId } = request.params as { groupId: string };
      const body = request.body as {
        dishId: string;
        quantity?: number;
        expectedRevision?: number;
      };
      const quantity = body.quantity ?? 1;
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const access = activeGroupAccess(db, groupId, user.id);
        if (!access) return errorResult(404, "group not found");
        if (access.group.status !== "OPEN") {
          return errorResult(409, "group closed");
        }
        if (
          body.expectedRevision !== undefined &&
          body.expectedRevision !== access.group.revision
        ) {
          return {
            status: 409,
            body: {
              error: "revision conflict",
              currentRevision: access.group.revision,
            },
          };
        }
        const dish = getDishRow(db, body.dishId);
        if (!dish) return errorResult(404, "dish not found");
        if (dish.restaurant_id !== access.group.restaurant_id) {
          return errorResult(409, "dish is not available for this group");
        }
        const existing = db
          .prepare(
            `SELECT quantity FROM group_cart_items
             WHERE group_id = ? AND user_id = ? AND dish_id = ?`,
          )
          .get(groupId, user.id, dish.id) as { quantity: number } | undefined;
        const finalQuantity = (existing?.quantity ?? 0) + quantity;
        if (finalQuantity > MAX_GROUP_ITEM_QUANTITY) {
          return errorResult(
            400,
            `quantity: must be at most ${MAX_GROUP_ITEM_QUANTITY}`,
          );
        }
        const capsError = assertWithinItemCaps(
          db,
          groupId,
          user.id,
          existing === undefined,
        );
        if (capsError) return errorResult(409, capsError);
        const dishCheck = checkDishForProfile(
          profileForUser(user),
          toDishForGuard(dish),
        );
        if (!dishCheck.ok) {
          return errorResult(409, `dish not allowed: ${dishCheck.detail}`);
        }
        const restaurant = getGroupRestaurant(db, access.group);
        if (
          !restaurant ||
          !restaurantIsOpen(
            restaurant,
            localMinuteOfDay(now, "Asia/Kolkata"),
          )
        ) {
          return errorResult(409, "restaurant closed");
        }
        const lines = listGroupCartLines(db, groupId);
        const currentTotal = lines.reduce(
          (sum, line) => sum + line.price * line.quantity,
          0,
        );
        const memberTotal = lines
          .filter((line) => line.user_id === user.id)
          .reduce((sum, line) => sum + line.price * line.quantity, 0);
        if (memberTotal + dish.price * quantity > user.budget) {
          return errorResult(409, "member budget exceeded");
        }
        if (
          access.group.budget !== null &&
          currentTotal + dish.price * quantity > access.group.budget
        ) {
          return errorResult(409, "group budget exceeded");
        }
        const nowIso = now.toISOString();
        if (existing) {
          db.prepare(
            `UPDATE group_cart_items
             SET quantity = ?, updated_at = ?
             WHERE group_id = ? AND user_id = ? AND dish_id = ?`,
          ).run(finalQuantity, nowIso, groupId, user.id, dish.id);
        } else {
          db.prepare(
            `INSERT INTO group_cart_items (
               group_id, user_id, dish_id, quantity, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(groupId, user.id, dish.id, finalQuantity, nowIso, nowIso);
        }
        db.prepare(
          `UPDATE groups SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(nowIso, groupId);
        const basket = basketItemResponse(db, groupId, user, now);
        return { status: 200, body: basket };
      });
      return send(reply, result);
    },
  );

  app.put(
    `${GROUPS_PATH}/:groupId/items/:dishId`,
    { schema: setGroupItemSchema, attachValidation: true },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }
      const { groupId, dishId } = request.params as {
        groupId: string;
        dishId: string;
      };
      const body = request.body as {
        quantity: number;
        expectedRevision?: number;
      };
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const access = activeGroupAccess(db, groupId, user.id);
        if (!access) return errorResult(404, "group not found");
        if (access.group.status !== "OPEN") {
          return errorResult(409, "group closed");
        }
        if (
          body.expectedRevision !== undefined &&
          body.expectedRevision !== access.group.revision
        ) {
          return {
            status: 409,
            body: {
              error: "revision conflict",
              currentRevision: access.group.revision,
            },
          };
        }
        const existing = db
          .prepare(
            `SELECT quantity FROM group_cart_items
             WHERE group_id = ? AND user_id = ? AND dish_id = ?`,
          )
          .get(groupId, user.id, dishId) as { quantity: number } | undefined;
        if (!existing) {
          return errorResult(404, "dish not in group basket");
        }
        if (body.quantity === existing.quantity) {
          const basket = basketItemResponse(db, groupId, user, now);
          return { status: 200, body: basket };
        }
        const nowIso = now.toISOString();
        if (body.quantity === 0) {
          db.prepare(
            `DELETE FROM group_cart_items
             WHERE group_id = ? AND user_id = ? AND dish_id = ?`,
          ).run(groupId, user.id, dishId);
          db.prepare(
            `UPDATE groups SET revision = revision + 1, updated_at = ?
             WHERE id = ?`,
          ).run(nowIso, groupId);
          return {
            status: 200,
            body: basketItemResponse(db, groupId, user, now),
          };
        }
        if (body.quantity > existing.quantity) {
          const dish = getDishRow(db, dishId);
          if (!dish) return errorResult(404, "dish not found");
          if (dish.restaurant_id !== access.group.restaurant_id) {
            return errorResult(409, "dish is not available for this group");
          }
          const dishCheck = checkDishForProfile(
            profileForUser(user),
            toDishForGuard(dish),
          );
          if (!dishCheck.ok) {
            return errorResult(409, `dish not allowed: ${dishCheck.detail}`);
          }
          const restaurant = getGroupRestaurant(db, access.group);
          if (
            !restaurant ||
            !restaurantIsOpen(
              restaurant,
              localMinuteOfDay(now, "Asia/Kolkata"),
            )
          ) {
            return errorResult(409, "restaurant closed");
          }
          const lines = listGroupCartLines(db, groupId);
          const delta = body.quantity - existing.quantity;
          const currentTotal = lines.reduce(
            (sum, line) => sum + line.price * line.quantity,
            0,
          );
          const memberTotal = lines
            .filter((line) => line.user_id === user.id)
            .reduce((sum, line) => sum + line.price * line.quantity, 0);
          if (memberTotal + dish.price * delta > user.budget) {
            return errorResult(409, "member budget exceeded");
          }
          if (
            access.group.budget !== null &&
            currentTotal + dish.price * delta > access.group.budget
          ) {
            return errorResult(409, "group budget exceeded");
          }
        }
        db.prepare(
          `UPDATE group_cart_items
           SET quantity = ?, updated_at = ?
           WHERE group_id = ? AND user_id = ? AND dish_id = ?`,
        ).run(body.quantity, nowIso, groupId, user.id, dishId);
        db.prepare(
          `UPDATE groups SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(nowIso, groupId);
        return {
          status: 200,
          body: basketItemResponse(db, groupId, user, now),
        };
      });
      return send(reply, result);
    },
  );

  app.delete(
    `${GROUPS_PATH}/:groupId/items/:dishId`,
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      const revision = parseOptionalRevision(
        (request.query as { expectedRevision?: unknown }).expectedRevision,
      );
      if (!revision.ok) {
        return reply
          .code(400)
          .send({ error: "expectedRevision: must be a positive integer" });
      }
      const { groupId, dishId } = request.params as {
        groupId: string;
        dishId: string;
      };
      const now = clock();
      const result = transaction(db, (): RouteResult => {
        expireGroups(db, now);
        const access = activeGroupAccess(db, groupId, user.id);
        if (!access) return errorResult(404, "group not found");
        if (access.group.status !== "OPEN") {
          return errorResult(409, "group closed");
        }
        if (
          revision.value !== undefined &&
          revision.value !== access.group.revision
        ) {
          return {
            status: 409,
            body: {
              error: "revision conflict",
              currentRevision: access.group.revision,
            },
          };
        }
        const existing = db
          .prepare(
            `SELECT quantity FROM group_cart_items
             WHERE group_id = ? AND user_id = ? AND dish_id = ?`,
          )
          .get(groupId, user.id, dishId) as { quantity: number } | undefined;
        if (!existing) {
          return errorResult(404, "dish not in group basket");
        }
        const nowIso = now.toISOString();
        db.prepare(
          `DELETE FROM group_cart_items
           WHERE group_id = ? AND user_id = ? AND dish_id = ?`,
        ).run(groupId, user.id, dishId);
        db.prepare(
          `UPDATE groups SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(nowIso, groupId);
        return {
          status: 200,
          body: basketItemResponse(db, groupId, user, now),
        };
      });
      return send(reply, result);
    },
  );

  app.delete(`${GROUPS_PATH}/:groupId/items`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const revision = parseOptionalRevision(
      (request.query as { expectedRevision?: unknown }).expectedRevision,
    );
    if (!revision.ok) {
      return reply
        .code(400)
        .send({ error: "expectedRevision: must be a positive integer" });
    }
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = activeGroupAccess(db, groupId, user.id);
      if (!access) return errorResult(404, "group not found");
      if (access.group.status !== "OPEN") {
        return errorResult(409, "group closed");
      }
      if (
        revision.value !== undefined &&
        revision.value !== access.group.revision
      ) {
        return {
          status: 409,
          body: {
            error: "revision conflict",
            currentRevision: access.group.revision,
          },
        };
      }
      const changes = db
        .prepare(
          "DELETE FROM group_cart_items WHERE group_id = ? AND user_id = ?",
        )
        .run(groupId, user.id) as { changes?: number | bigint };
      const deleted = Number(changes.changes ?? 0);
      if (deleted > 0) {
        db.prepare(
          `UPDATE groups SET revision = revision + 1, updated_at = ?
           WHERE id = ?`,
        ).run(now.toISOString(), groupId);
      }
      return {
        status: 200,
        body: basketItemResponse(db, groupId, user, now),
      };
    });
    return send(reply, result);
  });

  app.post(`${GROUPS_PATH}/:groupId/preview`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = hostGroupAccess(db, groupId, user.id);
      if ("status" in access) return access;
      if (access.group.status !== "OPEN") {
        return errorResult(409, "group closed");
      }
      const prepared = prepareGroupCheckout(db, access.group, user, now);
      if (!prepared.ok) return prepared.result;
      const { policy, restaurant, snapshotHash, etaMinutes, total } =
        prepared.value;
      const confirmationId = generateToken();
      const createdAt = now.toISOString();
      const expiresAt = new Date(
        Math.min(
          now.getTime() + GROUP_CONFIRMATION_TTL_MS,
          Date.parse(access.group.expires_at),
        ),
      ).toISOString();
      if (Date.parse(expiresAt) <= now.getTime()) {
        return errorResult(409, "group closed");
      }
      db.prepare(
        `INSERT INTO group_confirmations (
           id, group_id, host_id, group_revision, snapshot_hash, total,
           requires_high_value_ack, created_at, expires_at, used_at, order_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      ).run(
        confirmationId,
        groupId,
        user.id,
        access.group.revision,
        snapshotHash,
        total,
        prepared.value.requiresHighValueAck ? 1 : 0,
        createdAt,
        expiresAt,
      );
      return {
        status: 200,
        body: {
          confirmationId,
          expiresAt,
          groupId,
          groupRevision: access.group.revision,
          restaurantId: restaurant.id,
          restaurantName: restaurant.name,
          items: policy.aggregatedItems.map((item) => ({
            dishId: item.dishId,
            name: item.name,
            price: item.price,
            quantity: item.quantity,
            lineTotal: item.lineTotal,
          })),
          contributions: policy.contributions,
          total,
          budget: access.group.budget,
          requiresHighValueAck: prepared.value.requiresHighValueAck,
          etaMinutes,
          simulated: true,
        },
      };
    });
    return send(reply, result);
  });

  app.post(
    `${GROUPS_PATH}/:groupId/checkout`,
    { schema: groupCheckoutSchema, attachValidation: true },
    async (request, reply) => {
      const user = authenticate(db, request.headers.authorization);
      if (!user) return reply.code(401).send({ error: "unauthorized" });
      if (request.validationError) {
        return reply
          .code(400)
          .send({ error: formatValidationError(request.validationError) });
      }
      const { groupId } = request.params as { groupId: string };
      const body = request.body as {
        confirmationId: string;
        acknowledgeHighValue?: boolean;
        idempotencyKey?: string;
      };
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
      const now = clock();
      let result: RouteResult;
      try {
        result = transaction(db, (): RouteResult => {
          expireGroups(db, now);
          const access = hostGroupAccess(db, groupId, user.id);
          if ("status" in access) return access;
          if (idempotencyKey) {
            const existing = getGroupOrderByIdempotency(
              db,
              user.id,
              idempotencyKey,
            );
            if (existing && existing.group_id === groupId) {
              return {
                status: 200,
                body: {
                  order: toGroupOrderView(db, existing, now),
                  idempotent: true,
                },
              };
            }
            if (existing) {
              return errorResult(409, "idempotencyKey already used");
            }
          }
          if (access.group.status !== "OPEN") {
            return errorResult(409, "group closed");
          }
          const confirmation = db
            .prepare(
              `SELECT id, group_id, host_id, group_revision, snapshot_hash,
                      total, requires_high_value_ack, created_at, expires_at,
                      used_at, order_id
               FROM group_confirmations
               WHERE id = ? AND group_id = ? AND host_id = ?`,
            )
            .get(body.confirmationId, groupId, user.id) as
            | GroupConfirmationRow
            | undefined;
          if (!confirmation) {
            return errorResult(404, "confirmation not found");
          }
          if (confirmation.used_at !== null) {
            return errorResult(409, "confirmation already used");
          }
          if (Date.parse(confirmation.expires_at) <= now.getTime()) {
            return errorResult(409, "confirmation expired");
          }
          const prepared = prepareGroupCheckout(db, access.group, user, now);
          if (!prepared.ok) return prepared.result;
          if (
            access.group.revision !== confirmation.group_revision ||
            prepared.value.snapshotHash !== confirmation.snapshot_hash
          ) {
            return errorResult(409, "group changed since preview");
          }
          if (
            prepared.value.requiresHighValueAck &&
            body.acknowledgeHighValue !== true
          ) {
            return errorResult(
              400,
              `acknowledgeHighValue: must be true for orders over ${HIGH_VALUE_THRESHOLD_RUPEES} rupees`,
            );
          }
          const { policy, restaurant, etaMinutes, total } = prepared.value;
          const orderId = randomUUID();
          const placedAt = now.toISOString();
          db.prepare(
            `INSERT INTO orders (
               id, user_id, restaurant_id, items, total, placed_at,
               cancelled_at, prep_minutes, eta_minutes, confirmation_id,
               idempotency_key, group_id
             ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, ?)`,
          ).run(
            orderId,
            user.id,
            restaurant.id,
            JSON.stringify(policy.aggregatedItems),
            total,
            placedAt,
            restaurant.prep_minutes,
            etaMinutes,
            idempotencyKey,
            groupId,
          );
          db.prepare(
            `UPDATE group_confirmations
             SET used_at = ?, order_id = ?
             WHERE id = ? AND used_at IS NULL`,
          ).run(placedAt, orderId, confirmation.id);
          const insertContribution = db.prepare(
            `INSERT INTO group_order_contributions (
               order_id, user_id, display_name, dish_id, dish_name,
               quantity, unit_price, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          );
          for (const contribution of policy.contributions) {
            insertContribution.run(
              orderId,
              contribution.userId,
              contribution.displayName,
              contribution.dishId,
              contribution.dishName,
              contribution.quantity,
              contribution.unitPrice,
              placedAt,
            );
          }
          db.prepare("DELETE FROM group_cart_items WHERE group_id = ?").run(
            groupId,
          );
          db.prepare(
            `UPDATE groups
             SET status = 'PLACED', revision = revision + 1, updated_at = ?
             WHERE id = ?`,
          ).run(placedAt, groupId);
          db.prepare(
            `UPDATE group_invitations SET revoked_at = ?
             WHERE group_id = ? AND revoked_at IS NULL`,
          ).run(placedAt, groupId);
          const order = getGroupOrderByGroup(db, groupId);
          return {
            status: 201,
            body: { order: order ? toGroupOrderView(db, order, now) : null },
          };
        });
      } catch (error) {
        if (
          idempotencyKey &&
          error instanceof Error &&
          error.message.includes("UNIQUE constraint failed") &&
          error.message.includes("idempotency_key")
        ) {
          const existing = getGroupOrderByIdempotency(
            db,
            user.id,
            idempotencyKey,
          );
          if (existing && existing.group_id === groupId) {
            return reply.code(200).send({
              order: toGroupOrderView(db, existing, now),
              idempotent: true,
            });
          }
          return reply
            .code(409)
            .send({ error: "idempotencyKey already used" });
        }
        throw error;
      }
      return send(reply, result);
    },
  );

  app.get(`${GROUPS_PATH}/:groupId/order`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = activeGroupAccess(db, groupId, user.id);
      if (!access) return errorResult(404, "group not found");
      const order = getGroupOrderByGroup(db, groupId);
      if (!order) return errorResult(404, "order not found");
      return { status: 200, body: toGroupOrderView(db, order, now) };
    });
    return send(reply, result);
  });

  app.post(`${GROUPS_PATH}/:groupId/order/cancel`, async (request, reply) => {
    const user = authenticate(db, request.headers.authorization);
    if (!user) return reply.code(401).send({ error: "unauthorized" });
    const { groupId } = request.params as { groupId: string };
    const now = clock();
    const result = transaction(db, (): RouteResult => {
      expireGroups(db, now);
      const access = hostGroupAccess(db, groupId, user.id);
      if ("status" in access) return access;
      const order = getGroupOrderByGroup(db, groupId);
      if (!order) return errorResult(404, "order not found");
      const view = toGroupOrderView(db, order, now);
      if (!canCancelAt(view.status as OrderStatus)) {
        return errorResult(409, "order cannot be cancelled");
      }
      db.prepare(
        "UPDATE orders SET cancelled_at = ? WHERE id = ? AND group_id = ?",
      ).run(now.toISOString(), order.id, groupId);
      const updated = getGroupOrderByGroup(db, groupId);
      return {
        status: 200,
        body: updated ? toGroupOrderView(db, updated, now) : view,
      };
    });
    return send(reply, result);
  });
}
