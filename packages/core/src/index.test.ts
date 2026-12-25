import { describe, expect, it } from "vitest";
import {
  estimateEtaMinutes,
  haversineKm,
  isOpen,
  isWithinOpenHours,
  localMinuteOfDay,
  TRAVEL_SPEED_KMH,
} from "./index.js";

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

describe("search and menu helpers", () => {
  const pune = { lat: 18.5204, lng: 73.8567 };
  const mumbai = { lat: 19.076, lng: 72.8777 };

  it("uses a fixed travel speed of 20 km/h", () => {
    expect(TRAVEL_SPEED_KMH).toBe(20);
  });

  it("returns 0 km for the same point", () => {
    expect(haversineKm(pune, pune)).toBe(0);
  });

  it("returns the same distance in both directions", () => {
    expect(haversineKm(pune, mumbai)).toBeCloseTo(
      haversineKm(mumbai, pune),
      10,
    );
  });

  it("estimates ETA from prep time and distance", () => {
    expect(estimateEtaMinutes(10, 0)).toBe(10);
    expect(estimateEtaMinutes(10, 20)).toBe(70);
  });

  it("finds the local minute of day in Asia/Kolkata", () => {
    expect(
      localMinuteOfDay(new Date("2026-12-24T20:30:00Z"), "Asia/Kolkata"),
    ).toBe(120);
    expect(
      localMinuteOfDay(new Date("2026-12-24T06:30:00Z"), "Asia/Kolkata"),
    ).toBe(720);
  });

  it("checks same-day open hours", () => {
    expect(isWithinOpenHours(600, "10:00", "23:00")).toBe(true);
    expect(isWithinOpenHours(1380, "10:00", "23:00")).toBe(false);
    expect(isWithinOpenHours(1379, "10:00", "23:00")).toBe(true);
  });

  it("checks midnight-crossing open hours", () => {
    expect(isWithinOpenHours(1200, "18:00", "02:00")).toBe(true);
    expect(isWithinOpenHours(60, "18:00", "02:00")).toBe(true);
    expect(isWithinOpenHours(180, "18:00", "02:00")).toBe(false);
  });

  it("treats equal open and close times as closed", () => {
    expect(isWithinOpenHours(600, "10:00", "10:00")).toBe(false);
    expect(isWithinOpenHours(0, "10:00", "10:00")).toBe(false);
  });
});
