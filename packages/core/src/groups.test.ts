import { describe, expect, it } from "vitest";
import {
  aggregateGroupContributions,
  effectiveGroupStatus,
  groupMemberDisplayName,
  MAX_ACTIVE_GROUPS_PER_HOST,
  MAX_GROUP_ITEM_QUANTITY,
  MAX_GROUP_ITEMS,
  MAX_GROUP_ITEMS_PER_MEMBER,
  MAX_GROUP_MEMBERS,
} from "./groups.js";

describe("group ordering helpers", () => {
  it("derives EXPIRED only for OPEN groups past expiry", () => {
    const now = new Date("2026-12-27T10:00:00.000Z");
    expect(effectiveGroupStatus("OPEN", "2026-12-27T10:00:01.000Z", now)).toBe(
      "OPEN",
    );
    expect(effectiveGroupStatus("OPEN", now, now)).toBe("EXPIRED");
    expect(
      effectiveGroupStatus("CANCELLED", "2026-12-20T10:00:00.000Z", now),
    ).toBe("CANCELLED");
    expect(effectiveGroupStatus("PLACED", "2026-12-20T10:00:00.000Z", now)).toBe(
      "PLACED",
    );
  });

  it("produces opaque display labels without user details", () => {
    expect(groupMemberDisplayName("HOST", "user-123456")).toBe("Host");
    expect(groupMemberDisplayName("PARTICIPANT", "abc123xyz")).toBe(
      "Member ABC123",
    );
  });

  it("aggregates contributions across members by dish", () => {
    const aggregated = aggregateGroupContributions([
      {
        userId: "u2",
        dishId: "D2",
        dishName: "Lassi",
        unitPrice: 60,
        quantity: 1,
      },
      {
        userId: "u1",
        dishId: "D1",
        dishName: "Chai",
        unitPrice: 100,
        quantity: 2,
      },
      {
        userId: "u2",
        dishId: "D1",
        dishName: "Chai",
        unitPrice: 100,
        quantity: 1,
      },
    ]);
    expect(aggregated).toEqual({
      items: [
        {
          dishId: "D1",
          name: "Chai",
          price: 100,
          quantity: 3,
          lineTotal: 300,
        },
        {
          dishId: "D2",
          name: "Lassi",
          price: 60,
          quantity: 1,
          lineTotal: 60,
        },
      ],
      total: 360,
    });
  });

  it("keeps group bounds aligned with the documented limits", () => {
    expect(MAX_GROUP_MEMBERS).toBe(10);
    expect(MAX_ACTIVE_GROUPS_PER_HOST).toBe(3);
    expect(MAX_GROUP_ITEMS_PER_MEMBER).toBe(20);
    expect(MAX_GROUP_ITEMS).toBe(50);
    expect(MAX_GROUP_ITEM_QUANTITY).toBe(10);
  });
});
