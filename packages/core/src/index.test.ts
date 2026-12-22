import { describe, expect, it } from "vitest";
import { isOpen } from "./index.js";

function at(hour: number, minute: number): Date {
  return new Date(2026, 0, 15, hour, minute, 0, 0);
}

describe("isOpen", () => {
  const hours = { open: "09:00", close: "17:00" };

  it("is open inside hours", () => {
    expect(isOpen(at(12, 0), hours)).toBe(true);
  });

  it("is closed before open", () => {
    expect(isOpen(at(8, 59), hours)).toBe(false);
  });

  it("is closed after close", () => {
    expect(isOpen(at(17, 1), hours)).toBe(false);
  });

  it("is open at exactly open time", () => {
    expect(isOpen(at(9, 0), hours)).toBe(true);
  });

  it("is closed at exactly close time", () => {
    expect(isOpen(at(17, 0), hours)).toBe(false);
  });
});
