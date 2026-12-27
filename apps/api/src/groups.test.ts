import { randomBytes } from "node:crypto";
import type { Dish, Restaurant } from "@twiggy/data";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { hashToken } from "./auth.js";
import { seedCatalog } from "./catalog.js";
import { CITY_CENTRES } from "./cities.js";
import {
  CART_ITEMS_PATH,
  CART_PATH,
  GROUPS_PATH,
  GROUP_JOIN_PATH,
  PROFILE_PATH,
  SIGNUP_PATH,
} from "./contract.js";
import { openDb } from "./db.js";

const restaurants: Restaurant[] = [
  {
    id: "R1",
    name: "Pune Spice",
    city: "Pune",
    cuisine: "North Indian",
    description: "Fresh North Indian food cooked daily.",
    lat: CITY_CENTRES.Pune.lat + 0.01,
    lng: CITY_CENTRES.Pune.lng,
    rating: 4.5,
    opensAt: "10:00",
    closesAt: "13:00",
    crossesMidnight: false,
    isOpenFlag: true,
    priceBand: 2,
    prepMinutes: 10,
    untrustedText: false,
  },
  {
    id: "R2",
    name: "Closed Kitchen",
    city: "Pune",
    cuisine: "Chinese",
    description: "Closed for the day.",
    lat: CITY_CENTRES.Pune.lat,
    lng: CITY_CENTRES.Pune.lng,
    rating: 4.1,
    opensAt: "10:00",
    closesAt: "23:00",
    crossesMidnight: false,
    isOpenFlag: false,
    priceBand: 1,
    prepMinutes: 5,
    untrustedText: false,
  },
];

function makeDish(
  id: string,
  restaurantId: string,
  name: string,
  price: number,
  overrides: Partial<Dish> = {},
): Dish {
  return {
    id,
    restaurantId,
    name,
    diet: "veg",
    jainFriendly: true,
    spiceLevel: 2,
    allergens: ["dairy"],
    price,
    prepMinutes: 10,
    rating: 4.5,
    allergenOverride: false,
    ...overrides,
  };
}

const dishes: Dish[] = [
  makeDish("D1", "R1", "Chai", 100, { allergens: [] }),
  makeDish("D2", "R1", "Paneer Bowl", 200, {
    jainFriendly: false,
    allergens: ["dairy"],
  }),
  makeDish("D3", "R1", "Chicken Curry", 300, {
    diet: "nonveg",
    jainFriendly: false,
    allergens: [],
  }),
  makeDish("D4", "R1", "Gold Platter", 2500, {
    jainFriendly: true,
    allergens: [],
  }),
  makeDish("D5", "R1", "Jain Thali", 150, {
    jainFriendly: true,
    allergens: [],
  }),
  makeDish("D9", "R2", "Closed Dish", 200, { allergens: [] }),
];

const baseSignup = {
  email: "host@example.com",
  password: "password123",
  address: "12 MG Road, Pune",
  city: "Pune",
  diet: "nonveg",
  allergens: [],
  budget: 5000,
};

const initialNow = new Date("2026-12-25T07:27:00.000Z");

type ScriptUser = {
  token: string;
  id: string;
  email: string;
};

type SnapshotShape = {
  id: string;
  name: string | null;
  status: string;
  revision: number;
  budget: number | null;
  maxMembers: number;
  memberCount: number;
  myRole: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    priceBand: number;
    isOpen: boolean;
  };
  members: Array<{
    userId: string;
    displayName: string;
    role: string;
    status: string;
    joinedAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
};

type BasketShape = {
  groupId: string;
  status: string;
  revision: number;
  total: number;
  itemCount: number;
  lineCount: number;
  checkoutReady: boolean;
  groupBudget: number | null;
  remainingGroupBudget: number | null;
  mySummary: {
    itemCount: number;
    lineCount: number;
    subtotal: number;
    budget: number;
    remainingBudget: number;
  };
  memberTotals: Array<{
    userId: string;
    displayName: string;
    role: string;
    itemCount: number;
    lineCount: number;
    subtotal: number;
    isMe: boolean;
  }>;
  items: Array<{
    userId: string;
    displayName: string;
    role: string;
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    canEdit: boolean;
  }>;
  aggregatedItems: Array<{
    dishId: string;
    name: string;
    price: number;
    quantity: number;
    lineTotal: number;
  }>;
};

type PreviewShape = {
  confirmationId: string;
  expiresAt: string;
  groupId: string;
  groupRevision: number;
  restaurantId: string;
  restaurantName: string;
  items: Array<{
    dishId: string;
    name: string;
    price: number;
    quantity: number;
    lineTotal: number;
  }>;
  contributions: Array<{
    userId: string;
    displayName: string;
    role: string;
    dishId: string;
    dishName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  total: number;
  budget: number | null;
  requiresHighValueAck: boolean;
  etaMinutes: number;
  simulated: boolean;
};

describe("group ordering routes", () => {
  let db: ReturnType<typeof openDb>;
  let app: ReturnType<typeof buildApp>;
  let now: Date;
  let host: ScriptUser;

  beforeEach(async () => {
    db = openDb(":memory:");
    seedCatalog(db, restaurants, dishes);
    now = new Date(initialNow);
    app = buildApp(db, { clock: () => now });
    await app.ready();
    host = await signup("host@example.com");
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  async function signup(
    email: string,
    overrides: Record<string, unknown> = {},
  ): Promise<ScriptUser> {
    const response = await app.inject({
      method: "POST",
      url: SIGNUP_PATH,
      payload: { ...baseSignup, email, ...overrides },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json() as { token: string };
    const row = db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email) as { id: string };
    return { token: body.token, id: row.id, email };
  }

  function auth(token: string | null) {
    return token === null ? {} : { authorization: `Bearer ${token}` };
  }

  function createGroup(
    token: string | null = host.token,
    payload: Record<string, unknown> = { restaurantId: "R1" },
  ) {
    return app.inject({
      method: "POST",
      url: GROUPS_PATH,
      headers: auth(token),
      payload,
    });
  }

  function getGroup(token: string | null, groupId: string) {
    return app.inject({
      method: "GET",
      url: `${GROUPS_PATH}/${groupId}`,
      headers: auth(token),
    });
  }

  function listGroups(token: string | null, query = "") {
    return app.inject({
      method: "GET",
      url: `${GROUPS_PATH}${query}`,
      headers: auth(token),
    });
  }

  async function createHostedGroup(
    payload: Record<string, unknown> = { restaurantId: "R1" },
    token: string = host.token,
  ): Promise<SnapshotShape> {
    const response = await createGroup(token, payload);
    expect(response.statusCode).toBe(201);
    return response.json() as SnapshotShape;
  }

  async function issueInvite(
    token: string,
    groupId: string,
  ): Promise<{ token: string; invitation: { id: string; sharePath: string } }> {
    const response = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${groupId}/invitations`,
      headers: auth(token),
    });
    expect(response.statusCode).toBe(201);
    return response.json() as {
      token: string;
      invitation: { id: string; sharePath: string };
    };
  }

  function joinGroup(token: string, invitationToken: string) {
    return app.inject({
      method: "POST",
      url: GROUP_JOIN_PATH,
      headers: auth(token),
      payload: { token: invitationToken },
    });
  }

  async function addMember(
    groupId: string,
    email: string,
    overrides: Record<string, unknown> = {},
  ): Promise<ScriptUser> {
    const user = await signup(email, overrides);
    const invite = await issueInvite(host.token, groupId);
    const joined = await joinGroup(user.token, invite.token);
    expect(joined.statusCode).toBe(200);
    return user;
  }

  function addItem(
    token: string,
    groupId: string,
    payload: Record<string, unknown>,
  ) {
    return app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${groupId}/items`,
      headers: auth(token),
      payload,
    });
  }

  function setItem(
    token: string,
    groupId: string,
    dishId: string,
    payload: Record<string, unknown>,
  ) {
    return app.inject({
      method: "PUT",
      url: `${GROUPS_PATH}/${groupId}/items/${dishId}`,
      headers: auth(token),
      payload,
    });
  }

  function deleteItem(
    token: string,
    groupId: string,
    dishId: string,
    query = "",
  ) {
    return app.inject({
      method: "DELETE",
      url: `${GROUPS_PATH}/${groupId}/items/${dishId}${query}`,
      headers: auth(token),
    });
  }

  function clearItems(token: string, groupId: string, query = "") {
    return app.inject({
      method: "DELETE",
      url: `${GROUPS_PATH}/${groupId}/items${query}`,
      headers: auth(token),
    });
  }

  function getBasket(token: string | null, groupId: string) {
    return app.inject({
      method: "GET",
      url: `${GROUPS_PATH}/${groupId}/items`,
      headers: auth(token),
    });
  }

  function preview(token: string, groupId: string) {
    return app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${groupId}/preview`,
      headers: auth(token),
    });
  }

  function checkout(
    token: string,
    groupId: string,
    payload: Record<string, unknown>,
  ) {
    return app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${groupId}/checkout`,
      headers: auth(token),
      payload,
    });
  }

  function getGroupOrder(token: string, groupId: string) {
    return app.inject({
      method: "GET",
      url: `${GROUPS_PATH}/${groupId}/order`,
      headers: auth(token),
    });
  }

  async function previewGroup(
    token: string,
    groupId: string,
  ): Promise<PreviewShape> {
    const response = await preview(token, groupId);
    expect(response.statusCode).toBe(200);
    return response.json() as PreviewShape;
  }

  it("requires auth and creates, lists, and reads open groups with limits", async () => {
    const unauthenticated = await createGroup(null);
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.json()).toEqual({ error: "unauthorized" });

    const missing = await createGroup(host.token, {
      restaurantId: "missing",
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "restaurant not found" });

    const closed = await createGroup(host.token, { restaurantId: "R2" });
    expect(closed.statusCode).toBe(409);
    expect(closed.json()).toEqual({ error: "restaurant closed" });

    const created = await createGroup(host.token, {
      restaurantId: "R1",
      name: "  Friday Lunch  ",
      budget: 2000,
    });
    expect(created.statusCode).toBe(201);
    const group = created.json() as SnapshotShape;
    expect(group).toMatchObject({
      name: "Friday Lunch",
      status: "OPEN",
      revision: 1,
      budget: 2000,
      maxMembers: 10,
      memberCount: 1,
      myRole: "HOST",
      restaurant: {
        id: "R1",
        name: "Pune Spice",
        city: "Pune",
        cuisine: "North Indian",
        rating: 4.5,
        priceBand: 2,
        isOpen: true,
      },
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 86_400_000).toISOString(),
    });
    expect(group.members).toEqual([
      {
        userId: host.id,
        displayName: "Host",
        role: "HOST",
        status: "ACTIVE",
        joinedAt: now.toISOString(),
      },
    ]);

    const listed = await listGroups(host.token);
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toEqual({
      groups: [
        {
          id: group.id,
          name: group.name,
          status: "OPEN",
          revision: 1,
          budget: 2000,
          maxMembers: 10,
          memberCount: 1,
          myRole: "HOST",
          restaurant: group.restaurant,
          createdAt: group.createdAt,
          updatedAt: group.updatedAt,
          expiresAt: group.expiresAt,
        },
      ],
    });

    const stranger = await signup("stranger@example.com");
    const hidden = await getGroup(stranger.token, group.id);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toEqual({ error: "group not found" });
    expect((await listGroups(stranger.token)).json()).toEqual({ groups: [] });

    await createHostedGroup({ restaurantId: "R1", name: "Second" });
    await createHostedGroup({ restaurantId: "R1", name: "Third" });
    const overLimit = await createGroup();
    expect(overLimit.statusCode).toBe(409);
    expect(overLimit.json()).toEqual({ error: "group limit reached" });
  });

  it("issues one-time digest-stored invitations and rotates them", async () => {
    const group = await createHostedGroup();
    const friend = await signup("friend@example.com");

    const issued = await issueInvite(host.token, group.id);
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(issued.invitation.sharePath).toBe(`/groups/join#${issued.token}`);
    expect(issued.invitation.groupId).toBe(group.id);

    const row = db
      .prepare(
        "SELECT token_digest FROM group_invitations WHERE id = ?",
      )
      .get(issued.invitation.id) as { token_digest: string };
    expect(row.token_digest).toBe(hashToken(issued.token));
    expect(JSON.stringify(row)).not.toContain(issued.token);
    const snapshotText = JSON.stringify(
      (await getGroup(host.token, group.id)).json(),
    );
    expect(snapshotText).not.toContain(issued.token);

    const nonHostIssue = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/invitations`,
      headers: auth(friend.token),
    });
    expect(nonHostIssue.statusCode).toBe(404);

    const rotated = await issueInvite(host.token, group.id);
    expect(rotated.token).not.toBe(issued.token);
    const oldJoin = await joinGroup(friend.token, issued.token);
    expect(oldJoin.statusCode).toBe(404);
    expect(oldJoin.json()).toEqual({
      error: "invitation is invalid or expired",
    });

    const malformed = await joinGroup(friend.token, "short");
    expect(malformed.statusCode).toBe(400);

    const joined = await joinGroup(friend.token, rotated.token);
    expect(joined.statusCode).toBe(200);
    const joinedSnapshot = joined.json() as SnapshotShape;
    expect(joinedSnapshot.memberCount).toBe(2);
    expect(joinedSnapshot.revision).toBe(4);
    expect(joinedSnapshot.myRole).toBe("PARTICIPANT");
    expect(joinedSnapshot.members.map((member) => member.role)).toEqual([
      "HOST",
      "PARTICIPANT",
    ]);
    expect(joinedSnapshot.members[1]).toMatchObject({
      userId: friend.id,
      displayName: `Member ${friend.id.slice(0, 6).toUpperCase()}`,
      status: "ACTIVE",
    });
    expect(JSON.stringify(joinedSnapshot)).not.toContain("friend@example.com");

    const idempotent = await joinGroup(friend.token, rotated.token);
    expect(idempotent.statusCode).toBe(200);
    expect((idempotent.json() as SnapshotShape).revision).toBe(4);

    const participantIssue = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/invitations`,
      headers: auth(friend.token),
    });
    expect(participantIssue.statusCode).toBe(403);
    expect(participantIssue.json()).toEqual({ error: "forbidden" });
  });

  it("revokes all active invitations and rejects unknown invitation ids", async () => {
    const group = await createHostedGroup();
    const first = await issueInvite(host.token, group.id);
    const second = await issueInvite(host.token, group.id);

    const revoke = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/invitations/revoke`,
      headers: auth(host.token),
      payload: {},
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json()).toEqual({
      groupId: group.id,
      revision: 4,
      revokedCount: 1,
    });

    const friend = await signup("revoked@example.com");
    expect((await joinGroup(friend.token, second.token)).statusCode).toBe(404);
    expect((await joinGroup(friend.token, first.token)).statusCode).toBe(404);

    const missing = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/invitations/revoke`,
      headers: auth(host.token),
      payload: { invitationId: randomBytes(16).toString("hex") },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "invitation not found" });
  });

  it("enforces participant leave, host removal, rejoin, and cancellation rules", async () => {
    const group = await createHostedGroup();
    const friend = await addMember(group.id, "member@example.com");
    const beforeLeave = await getGroup(host.token, group.id);
    const beforeRevision = (beforeLeave.json() as SnapshotShape).revision;

    const hostLeave = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/leave`,
      headers: auth(host.token),
    });
    expect(hostLeave.statusCode).toBe(409);
    expect(hostLeave.json()).toEqual({ error: "host cannot leave" });

    await addItem(friend.token, group.id, { dishId: "D1", quantity: 1 });
    const leave = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/leave`,
      headers: auth(friend.token),
    });
    expect(leave.statusCode).toBe(200);
    expect(leave.json()).toEqual({
      groupId: group.id,
      status: "LEFT",
      revision: beforeRevision + 2,
    });
    const afterLeave = (await getGroup(host.token, group.id)).json() as SnapshotShape;
    expect(afterLeave.memberCount).toBe(1);
    const hostBasket = (await getBasket(host.token, group.id)).json() as BasketShape;
    expect(hostBasket.items).toHaveLength(0);

    const rejoinInvite = await issueInvite(host.token, group.id);
    const rejoin = await joinGroup(friend.token, rejoinInvite.token);
    expect(rejoin.statusCode).toBe(200);
    expect((rejoin.json() as SnapshotShape).memberCount).toBe(2);

    const participantRemoveHost = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/members/${host.id}/remove`,
      headers: auth(friend.token),
    });
    expect(participantRemoveHost.statusCode).toBe(403);
    expect(participantRemoveHost.json()).toEqual({ error: "forbidden" });

    const hostRemoveSelf = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/members/${host.id}/remove`,
      headers: auth(host.token),
    });
    expect(hostRemoveSelf.statusCode).toBe(400);
    expect(hostRemoveSelf.json()).toEqual({ error: "cannot remove host" });

    const remove = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/members/${friend.id}/remove`,
      headers: auth(host.token),
    });
    expect(remove.statusCode).toBe(200);
    expect((remove.json() as SnapshotShape).memberCount).toBe(1);

    const removedInvite = await issueInvite(host.token, group.id);
    const removedRejoin = await joinGroup(friend.token, removedInvite.token);
    expect(removedRejoin.statusCode).toBe(403);
    expect(removedRejoin.json()).toEqual({ error: "forbidden" });

    const participantCancel = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/cancel`,
      headers: auth(friend.token),
    });
    expect(participantCancel.statusCode).toBe(404);

    const cancel = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/cancel`,
      headers: auth(host.token),
    });
    expect(cancel.statusCode).toBe(200);
    const cancelled = cancel.json() as SnapshotShape;
    expect(cancelled.status).toBe("CANCELLED");
    expect((await listGroups(host.token)).json()).toEqual({ groups: [] });

    const cancelledInvite = await joinGroup(friend.token, removedInvite.token);
    expect(cancelledInvite.statusCode).toBe(404);
  });

  it("serves group menus filtered by the caller's diet and allergens", async () => {
    const group = await createHostedGroup();
    const veg = await addMember(group.id, "veg@example.com", {
      diet: "veg",
      allergens: ["dairy"],
    });

    const hostMenu = await app.inject({
      method: "GET",
      url: `${GROUPS_PATH}/${group.id}/menu`,
      headers: auth(host.token),
    });
    expect(hostMenu.statusCode).toBe(200);
    const hostMenuBody = hostMenu.json() as {
      group: { id: string; status: string; revision: number };
      restaurant: { id: string; isOpen: boolean };
      dishes: Array<{ id: string }>;
    };
    expect(hostMenuBody.group).toEqual({
      id: group.id,
      status: "OPEN",
      revision: 3,
    });
    expect(hostMenuBody.restaurant).toMatchObject({ id: "R1", isOpen: true });
    expect(hostMenuBody.dishes.map((dish) => dish.id)).toEqual([
      "D1",
      "D3",
      "D4",
      "D5",
      "D2",
    ]);

    const vegMenu = await app.inject({
      method: "GET",
      url: `${GROUPS_PATH}/${group.id}/menu`,
      headers: auth(veg.token),
    });
    expect(vegMenu.statusCode).toBe(200);
    const vegBody = vegMenu.json() as { dishes: Array<{ id: string }> };
    expect(vegBody.dishes.map((dish) => dish.id)).toEqual([
      "D1",
      "D4",
      "D5",
    ]);
  });

  it("builds a collaborative basket with ownership, aggregation, and guardrails", async () => {
    const group = await createHostedGroup();
    const friend = await addMember(group.id, "basket@example.com");

    const hostAdd = await addItem(host.token, group.id, {
      dishId: "D1",
      quantity: 2,
    });
    expect(hostAdd.statusCode).toBe(200);
    const friendAdd = await addItem(friend.token, group.id, {
      dishId: "D1",
      quantity: 1,
    });
    expect(friendAdd.statusCode).toBe(200);
    const friendSecond = await addItem(friend.token, group.id, {
      dishId: "D2",
      quantity: 1,
    });
    expect(friendSecond.statusCode).toBe(200);
    const basket = friendSecond.json() as BasketShape;
    expect(basket).toMatchObject({
      groupId: group.id,
      status: "OPEN",
      revision: 6,
      total: 500,
      itemCount: 4,
      lineCount: 3,
      groupBudget: null,
      remainingGroupBudget: null,
      checkoutReady: true,
    });
    expect(basket.aggregatedItems).toEqual([
      { dishId: "D1", name: "Chai", price: 100, quantity: 3, lineTotal: 300 },
      {
        dishId: "D2",
        name: "Paneer Bowl",
        price: 200,
        quantity: 1,
        lineTotal: 200,
      },
    ]);
    const sortedBasketUsers = [host, friend].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    expect(basket.items).toEqual(
      sortedBasketUsers.flatMap((user) =>
        user.id === friend.id
          ? [
              expect.objectContaining({
                userId: friend.id,
                dishId: "D1",
                quantity: 1,
                canEdit: true,
              }),
              expect.objectContaining({
                userId: friend.id,
                dishId: "D2",
                quantity: 1,
                canEdit: true,
              }),
            ]
          : [
              expect.objectContaining({
                userId: host.id,
                dishId: "D1",
                quantity: 2,
                canEdit: false,
              }),
            ],
      ),
    );
    expect(basket.memberTotals).toEqual([
      {
        userId: host.id,
        displayName: "Host",
        role: "HOST",
        itemCount: 2,
        lineCount: 1,
        subtotal: 200,
        isMe: false,
      },
      {
        userId: friend.id,
        displayName: `Member ${friend.id.slice(0, 6).toUpperCase()}`,
        role: "PARTICIPANT",
        itemCount: 2,
        lineCount: 2,
        subtotal: 300,
        isMe: true,
      },
    ]);
    expect(basket.mySummary).toEqual({
      itemCount: 2,
      lineCount: 2,
      subtotal: 300,
      budget: 5000,
      remainingBudget: 4700,
    });

    const hostCannotEditFriend = await setItem(
      host.token,
      group.id,
      "D2",
      { quantity: 0 },
    );
    expect(hostCannotEditFriend.statusCode).toBe(404);
    expect(hostCannotEditFriend.json()).toEqual({
      error: "dish not in group basket",
    });

    const otherRestaurant = await addItem(host.token, group.id, {
      dishId: "D9",
      quantity: 1,
    });
    expect(otherRestaurant.statusCode).toBe(409);
    expect(otherRestaurant.json()).toEqual({
      error: "dish is not available for this group",
    });

    const nonVegGuest = await addMember(group.id, "veg-guard@example.com", {
      diet: "veg",
    });
    const dietViolation = await addItem(nonVegGuest.token, group.id, {
      dishId: "D3",
      quantity: 1,
    });
    expect(dietViolation.statusCode).toBe(409);
    expect(dietViolation.json()).toEqual({
      error: "dish not allowed: veg profile cannot order nonveg dish",
    });

    const jainGuest = await addMember(group.id, "jain-guard@example.com", {
      diet: "jain",
    });
    const jainViolation = await addItem(jainGuest.token, group.id, {
      dishId: "D2",
      quantity: 1,
    });
    expect(jainViolation.statusCode).toBe(409);
    expect(jainViolation.json()).toEqual({
      error: "dish not allowed: dish is not Jain-friendly",
    });

    const dairyGuest = await addMember(group.id, "dairy@example.com", {
      allergens: ["dairy"],
    });
    const allergenViolation = await addItem(dairyGuest.token, group.id, {
      dishId: "D2",
      quantity: 1,
    });
    expect(allergenViolation.statusCode).toBe(409);
    expect(allergenViolation.json()).toEqual({
      error: "dish not allowed: dish contains dairy",
    });

    const tooMany = await setItem(friend.token, group.id, "D1", {
      quantity: 11,
    });
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json()).toEqual({
      error: "quantity: must be <= 10",
    });
  });

  it("supports absolute edits, clears, revisions, closures, and budgets", async () => {
    const group = await createHostedGroup({ restaurantId: "R1", budget: 250 });
    await addItem(host.token, group.id, { dishId: "D1", quantity: 2 });

    const overGroupBudget = await addItem(host.token, group.id, {
      dishId: "D1",
      quantity: 1,
    });
    expect(overGroupBudget.statusCode).toBe(409);
    expect(overGroupBudget.json()).toEqual({
      error: "group budget exceeded",
    });

    const stale = await addItem(host.token, group.id, {
      dishId: "D5",
      quantity: 1,
      expectedRevision: 1,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toEqual({
      error: "revision conflict",
      currentRevision: 2,
    });

    const set = await setItem(host.token, group.id, "D1", {
      quantity: 1,
      expectedRevision: 2,
    });
    expect(set.statusCode).toBe(200);
    const setBasket = set.json() as BasketShape;
    expect(setBasket.revision).toBe(3);
    expect(setBasket.total).toBe(100);

    const noOp = await setItem(host.token, group.id, "D1", { quantity: 1 });
    expect(noOp.statusCode).toBe(200);
    expect((noOp.json() as BasketShape).revision).toBe(3);

    now = new Date("2026-12-25T07:31:00.000Z");
    const closedRestaurant = await addItem(host.token, group.id, {
      dishId: "D5",
      quantity: 1,
    });
    expect(closedRestaurant.statusCode).toBe(409);
    expect(closedRestaurant.json()).toEqual({ error: "restaurant closed" });

    const reductionWhileClosed = await setItem(host.token, group.id, "D1", {
      quantity: 0,
    });
    expect(reductionWhileClosed.statusCode).toBe(200);
    expect((reductionWhileClosed.json() as BasketShape).total).toBe(0);

    now = new Date("2026-12-25T07:27:00.000Z");
    await addItem(host.token, group.id, { dishId: "D1", quantity: 1 });
    const deleteStale = await deleteItem(host.token, group.id, "D1", "?expectedRevision=1");
    expect(deleteStale.statusCode).toBe(409);
    const deleted = await deleteItem(host.token, group.id, "D1");
    expect(deleted.statusCode).toBe(200);
    expect((deleted.json() as BasketShape).total).toBe(0);

    await addItem(host.token, group.id, { dishId: "D1", quantity: 1 });
    const cleared = await clearItems(host.token, group.id);
    expect(cleared.statusCode).toBe(200);
    expect((cleared.json() as BasketShape).itemCount).toBe(0);
    const clearAgain = await clearItems(host.token, group.id);
    expect((clearAgain.json() as BasketShape).revision).toBe(
      (cleared.json() as BasketShape).revision,
    );

    const limitedMember = await addMember(group.id, "limited@example.com", {
      budget: 150,
    });
    const memberBudget = await addItem(limitedMember.token, group.id, {
      dishId: "D1",
      quantity: 2,
    });
    expect(memberBudget.statusCode).toBe(409);
    expect(memberBudget.json()).toEqual({
      error: "member budget exceeded",
    });
  });

  it("previews and places an immutable attributed group order without touching personal carts", async () => {
    const group = await createHostedGroup();
    const friend = await addMember(group.id, "order@example.com");

    await app.inject({
      method: "POST",
      url: CART_ITEMS_PATH,
      headers: auth(host.token),
      payload: { dishId: "D5", quantity: 1 },
    });
    await addItem(host.token, group.id, { dishId: "D1", quantity: 2 });
    await addItem(friend.token, group.id, { dishId: "D1", quantity: 1 });
    await addItem(friend.token, group.id, { dishId: "D2", quantity: 1 });

    const participantPreview = await preview(friend.token, group.id);
    expect(participantPreview.statusCode).toBe(403);
    expect(participantPreview.json()).toEqual({ error: "forbidden" });

    const previewBody = await previewGroup(host.token, group.id);
    expect(previewBody.confirmationId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(previewBody).toMatchObject({
      groupId: group.id,
      groupRevision: 6,
      restaurantId: "R1",
      restaurantName: "Pune Spice",
      total: 500,
      budget: null,
      requiresHighValueAck: false,
      simulated: true,
      expiresAt: new Date(now.getTime() + 5 * 60_000).toISOString(),
    });
    expect(previewBody.items).toEqual([
      { dishId: "D1", name: "Chai", price: 100, quantity: 3, lineTotal: 300 },
      {
        dishId: "D2",
        name: "Paneer Bowl",
        price: 200,
        quantity: 1,
        lineTotal: 200,
      },
    ]);
    const sortedContributors = [host, friend].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    );
    const expectedPreviewContributions = sortedContributors.flatMap((user) =>
      user.id === host.id
        ? [
            {
              userId: host.id,
              displayName: "Host",
              role: "HOST",
              dishId: "D1",
              dishName: "Chai",
              quantity: 2,
              unitPrice: 100,
              lineTotal: 200,
            },
          ]
        : [
            {
              userId: friend.id,
              displayName: `Member ${friend.id.slice(0, 6).toUpperCase()}`,
              role: "PARTICIPANT",
              dishId: "D1",
              dishName: "Chai",
              quantity: 1,
              unitPrice: 100,
              lineTotal: 100,
            },
            {
              userId: friend.id,
              displayName: `Member ${friend.id.slice(0, 6).toUpperCase()}`,
              role: "PARTICIPANT",
              dishId: "D2",
              dishName: "Paneer Bowl",
              quantity: 1,
              unitPrice: 200,
              lineTotal: 200,
            },
          ],
    );
    expect(previewBody.contributions).toEqual(expectedPreviewContributions);

    const participantCheckout = await checkout(friend.token, group.id, {
      confirmationId: previewBody.confirmationId,
    });
    expect(participantCheckout.statusCode).toBe(403);

    const placed = await checkout(host.token, group.id, {
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "group-order-1",
    });
    expect(placed.statusCode).toBe(201);
    const order = (placed.json() as { order: Record<string, unknown> }).order;
    expect(order).toMatchObject({
      groupId: group.id,
      restaurantId: "R1",
      restaurantName: "Pune Spice",
      items: previewBody.items,
      total: 500,
      status: "PLACED",
      placedAt: now.toISOString(),
      cancelledAt: null,
    });
    expect(order.contributions).toEqual(
      expectedPreviewContributions.map(
        ({
          userId,
          displayName,
          dishId,
          dishName,
          quantity,
          unitPrice,
          lineTotal,
        }) => ({
          userId,
          displayName,
          dishId,
          dishName,
          quantity,
          unitPrice,
          lineTotal,
        }),
      ),
    );
    expect(JSON.stringify(order)).not.toContain("address");
    expect(JSON.stringify(order)).not.toContain("12 MG Road");

    const placedGroup = (await getGroup(participantToken(friend), group.id)).json() as SnapshotShape;
    expect(placedGroup.status).toBe("PLACED");
    expect(placedGroup.revision).toBe(7);

    const clearedBasket = (await getBasket(friend.token, group.id)).json() as BasketShape;
    expect(clearedBasket.itemCount).toBe(0);
    expect(clearedBasket.checkoutReady).toBe(false);

    const personalCart = await app.inject({
      method: "GET",
      url: CART_PATH,
      headers: auth(host.token),
    });
    expect(personalCart.statusCode).toBe(200);
    expect(personalCart.json()).toMatchObject({
      restaurantId: "R1",
      total: 150,
    });

    const tracked = await getGroupOrder(friend.token, group.id);
    expect(tracked.statusCode).toBe(200);
    expect(tracked.json()).toEqual(order);

    const replay = await checkout(host.token, group.id, {
      confirmationId: previewBody.confirmationId,
    });
    expect(replay.statusCode).toBe(409);
    expect(replay.json()).toEqual({ error: "group closed" });

    const idempotentReplay = await checkout(host.token, group.id, {
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "group-order-1",
    });
    expect(idempotentReplay.statusCode).toBe(200);
    expect((idempotentReplay.json() as { idempotent: boolean }).idempotent).toBe(
      true,
    );
    expect(
      (idempotentReplay.json() as { order: { id: string } }).order.id,
    ).toBe(order.id);

    const cancelledByParticipant = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/order/cancel`,
      headers: auth(friend.token),
    });
    expect(cancelledByParticipant.statusCode).toBe(403);
    const cancelled = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/order/cancel`,
      headers: auth(host.token),
    });
    expect(cancelled.statusCode).toBe(200);
    expect((cancelled.json() as { status: string }).status).toBe("CANCELLED");

    const immutable = db
      .prepare(
        `SELECT order_id, user_id, quantity FROM group_order_contributions
         WHERE order_id = ? ORDER BY user_id, dish_id`,
      )
      .all(order.id as string);
    expect(immutable).toHaveLength(3);
    expect(() =>
      db
        .prepare(
          "UPDATE group_order_contributions SET quantity = 9 WHERE order_id = ?",
        )
        .run(order.id),
    ).toThrow(/immutable/);
  });

  function participantToken(user: ScriptUser): string {
    return user.token;
  }

  it("invalidates previews on group edits, price changes, and expired confirmations", async () => {
    const group = await createHostedGroup();
    const friend = await addMember(group.id, "invalidate@example.com");
    await addItem(host.token, group.id, { dishId: "D1", quantity: 1 });
    const firstPreview = await previewGroup(host.token, group.id);

    await addItem(friend.token, group.id, { dishId: "D5", quantity: 1 });
    const changed = await checkout(host.token, group.id, {
      confirmationId: firstPreview.confirmationId,
    });
    expect(changed.statusCode).toBe(409);
    expect(changed.json()).toEqual({
      error: "group changed since preview",
    });

    const secondPreview = await previewGroup(host.token, group.id);
    db.prepare("UPDATE dishes SET price = 120 WHERE id = 'D1'").run();
    const priceChanged = await checkout(host.token, group.id, {
      confirmationId: secondPreview.confirmationId,
    });
    expect(priceChanged.statusCode).toBe(409);
    expect(priceChanged.json()).toEqual({
      error: "group changed since preview",
    });

    const thirdPreview = await previewGroup(host.token, group.id);
    now = new Date(now.getTime() + 5 * 60_000);
    const expiredConfirmation = await checkout(host.token, group.id, {
      confirmationId: thirdPreview.confirmationId,
    });
    expect(expiredConfirmation.statusCode).toBe(409);
    expect(expiredConfirmation.json()).toEqual({
      error: "confirmation expired",
    });

    const unknown = await checkout(host.token, group.id, {
      confirmationId: "not-a-real-confirmation",
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ error: "confirmation not found" });
  });

  it("requires high-value acknowledgement and supports idempotent group checkout", async () => {
    const group = await createHostedGroup({ restaurantId: "R1" });
    await addItem(host.token, group.id, { dishId: "D4", quantity: 1 });
    const previewBody = await previewGroup(host.token, group.id);
    expect(previewBody.total).toBe(2500);
    expect(previewBody.requiresHighValueAck).toBe(true);

    const missingAck = await checkout(host.token, group.id, {
      confirmationId: previewBody.confirmationId,
      idempotencyKey: "high-value-1",
    });
    expect(missingAck.statusCode).toBe(400);
    expect(missingAck.json()).toEqual({
      error:
        "acknowledgeHighValue: must be true for orders over 2000 rupees",
    });

    const placed = await checkout(host.token, group.id, {
      confirmationId: previewBody.confirmationId,
      acknowledgeHighValue: true,
      idempotencyKey: "  high-value-1  ",
    });
    expect(placed.statusCode).toBe(201);
    const order = (placed.json() as { order: { id: string } }).order;
    const countBefore = (
      db.prepare("SELECT COUNT(*) AS count FROM orders").get() as {
        count: number;
      }
    ).count;

    const replay = await checkout(host.token, group.id, {
      confirmationId: previewBody.confirmationId,
      acknowledgeHighValue: true,
      idempotencyKey: "high-value-1",
    });
    expect(replay.statusCode).toBe(200);
    expect((replay.json() as { idempotent: boolean }).idempotent).toBe(true);
    expect((replay.json() as { order: { id: string } }).order.id).toBe(
      order.id,
    );
    const countAfter = (
      db.prepare("SELECT COUNT(*) AS count FROM orders").get() as {
        count: number;
      }
    ).count;
    expect(countAfter).toBe(countBefore);
  });

  it("rejects basket items after a member's profile changes and expires groups", async () => {
    const group = await createHostedGroup();
    const friend = await addMember(group.id, "profile-change@example.com");
    await addItem(friend.token, group.id, { dishId: "D3", quantity: 1 });
    const previewBody = await previewGroup(host.token, group.id);

    const update = await app.inject({
      method: "PUT",
      url: PROFILE_PATH,
      headers: auth(friend.token),
      payload: { diet: "veg" },
    });
    expect(update.statusCode).toBe(200);

    const blocked = await checkout(host.token, group.id, {
      confirmationId: previewBody.confirmationId,
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toEqual({
      error: "group basket contains a dish not allowed for a member",
    });

    const setClear = await setItem(friend.token, group.id, "D3", {
      quantity: 0,
    });
    expect(setClear.statusCode).toBe(200);

    const beforeExpiry = await getGroup(host.token, group.id);
    const beforeRevision = (beforeExpiry.json() as SnapshotShape).revision;
    now = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const expired = await getGroup(host.token, group.id);
    expect(expired.statusCode).toBe(200);
    expect(expired.json()).toMatchObject({
      status: "EXPIRED",
      revision: beforeRevision + 1,
    });

    const addAfterExpiry = await addItem(host.token, group.id, {
      dishId: "D1",
      quantity: 1,
    });
    expect(addAfterExpiry.statusCode).toBe(409);
    expect(addAfterExpiry.json()).toEqual({ error: "group closed" });

    const inviteAfterExpiry = await app.inject({
      method: "POST",
      url: `${GROUPS_PATH}/${group.id}/invitations`,
      headers: auth(host.token),
    });
    expect(inviteAfterExpiry.statusCode).toBe(409);
    expect(inviteAfterExpiry.json()).toEqual({ error: "group closed" });

    const list = await listGroups(host.token);
    expect(list.json()).toEqual({ groups: [] });
  });

  it("returns 401 for unauthenticated group routes", async () => {
    const group = await createHostedGroup();
    const paths: Array<{ method: "GET" | "POST" | "PUT" | "DELETE"; url: string }> = [
      { method: "GET", url: `${GROUPS_PATH}/${group.id}` },
      { method: "GET", url: `${GROUPS_PATH}/${group.id}/menu` },
      { method: "GET", url: `${GROUPS_PATH}/${group.id}/items` },
      { method: "POST", url: `${GROUPS_PATH}/${group.id}/preview` },
      { method: "POST", url: `${GROUPS_PATH}/${group.id}/checkout` },
      { method: "POST", url: `${GROUPS_PATH}/${group.id}/cancel` },
      { method: "GET", url: `${GROUPS_PATH}/${group.id}/order` },
    ];
    for (const path of paths) {
      const response = await app.inject({
        method: path.method,
        url: path.url,
      });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: "unauthorized" });
    }
  });
});
