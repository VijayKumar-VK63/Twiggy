import { describe, expect, it } from "vitest";
import { checkReply } from "./genie/replyGuard.js";

const cart = {
  total: 621,
  items: [
    {
      name: "Paneer Bowl",
      quantity: 2,
      price: 210,
      lineTotal: 420,
    },
    {
      name: "Naan",
      quantity: 1,
      price: 201,
      lineTotal: 201,
    },
  ],
};

describe("replyGuard", () => {
  it("replaces a reply with a wrong rupee amount and logs the mismatch count", () => {
    const logs: Array<{ mismatchCount: number }> = [];
    const reply = checkReply("Your total is ₹207.", cart, 600, (details) => {
      logs.push(details);
    });
    expect(reply).toBe(
      "Your cart has 2 item(s), total ₹621.\nPaneer Bowl × 2\nNaan × 1",
    );
    expect(logs).toEqual([{ mismatchCount: 1 }]);
  });

  it("leaves a reply with only correct amounts unchanged", () => {
    const reply = "Your total is ₹621, within your ₹600 budget.";
    expect(checkReply(reply, cart, 600, () => undefined)).toBe(reply);
  });

  it("leaves a reply quoting a cart line price unchanged", () => {
    const reply = "Paneer Bowl is ₹210 each and Naan is ₹201.";
    expect(checkReply(reply, cart, 600, () => undefined)).toBe(reply);
  });

  it("caps replacement lines at ten items", () => {
    const many = {
      total: 20,
      items: Array.from({ length: 12 }, (_, index) => ({
        name: `Dish ${index + 1}`,
        quantity: 1,
        price: 2,
        lineTotal: 2,
      })),
    };
    const reply = checkReply("Your total is ₹999.", many, 600, () => undefined);
    expect(reply.split("\n")).toHaveLength(11);
    expect(reply).toContain("Your cart has 12 item(s), total ₹20.");
  });

  it("allows verified historical order amounts when provided", () => {
    const reply = "Your last order was ₹140.\n- Dal Tadka x 1: ₹140";
    expect(checkReply(reply, { total: 0, items: [] }, 600, () => undefined)).not.toBe(
      reply,
    );
    expect(
      checkReply(reply, { total: 0, items: [] }, 600, () => undefined, [140]),
    ).toBe(reply);
  });
});
