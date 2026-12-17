/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import { startOfUtcDay } from "../src/utc-day";

describe("startOfUtcDay", () => {
  it("truncates to UTC midnight", () => {
    expect(startOfUtcDay(Date.UTC(2026, 11, 17, 15, 30, 45, 123))).toBe(Date.UTC(2026, 11, 17));
  });

  it("keeps an exact UTC midnight unchanged", () => {
    const midnight = Date.UTC(2026, 0, 1);
    expect(startOfUtcDay(midnight)).toBe(midnight);
  });

  it("keeps the last millisecond of the day in the same bucket", () => {
    const day = Date.UTC(2026, 5, 15);
    expect(startOfUtcDay(day + 86_399_999)).toBe(day);
    expect(startOfUtcDay(day + 86_400_000)).toBe(day + 86_400_000);
  });

  it("is idempotent", () => {
    const ts = Date.UTC(2026, 3, 9, 23, 59, 59);
    expect(startOfUtcDay(startOfUtcDay(ts))).toBe(startOfUtcDay(ts));
  });
});
