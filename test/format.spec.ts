/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import { formatRequestCount, formatTokens } from "../src/format";

describe("formatRequestCount", () => {
  it("renders integers without decimals", () => {
    expect(formatRequestCount(0)).toBe("0");
    expect(formatRequestCount(2)).toBe("2");
    expect(formatRequestCount(100)).toBe("100");
  });

  it("keeps one decimal for fractional counts", () => {
    expect(formatRequestCount(1.5)).toBe("1.5");
    expect(formatRequestCount(1.94)).toBe("1.9");
    expect(formatRequestCount(1.96)).toBe("2");
  });

  it("falls back to 0 for non-finite input", () => {
    expect(formatRequestCount(Number.NaN)).toBe("0");
    expect(formatRequestCount(Number.POSITIVE_INFINITY)).toBe("0");
  });
});

describe("formatTokens", () => {
  it("renders plain numbers below one thousand", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(999)).toBe("999");
  });

  it("abbreviates thousands, millions and billions with one decimal", () => {
    expect(formatTokens(1000)).toBe("1.0K");
    expect(formatTokens(1500)).toBe("1.5K");
    expect(formatTokens(1_000_000)).toBe("1.0M");
    expect(formatTokens(2_500_000)).toBe("2.5M");
    expect(formatTokens(1_500_000_000)).toBe("1.5B");
  });
});
