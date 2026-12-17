/// <reference path="../types/bun-test.d.ts" />
import { afterEach, describe, expect, it } from "bun:test";
import { billingCycleEndIso, fetchCurrentPeriodUsage } from "../src/cursor-period-usage";

describe("billingCycleEndIso", () => {
  it("returns null for a missing record or field", () => {
    expect(billingCycleEndIso(null)).toBeNull();
    expect(billingCycleEndIso({})).toBeNull();
  });

  it("accepts epoch milliseconds as a number", () => {
    const ms = Date.UTC(2026, 7, 2, 15, 37, 46);
    expect(billingCycleEndIso({ billingCycleEnd: ms })).toBe(new Date(ms).toISOString());
  });

  it("accepts epoch milliseconds and ISO strings", () => {
    const ms = Date.UTC(2026, 7, 2, 15, 37, 46);
    expect(billingCycleEndIso({ billingCycleEnd: String(ms) })).toBe(new Date(ms).toISOString());
    expect(billingCycleEndIso({ billingCycleEnd: "2026-08-02T15:37:46.000Z" })).toBe(
      "2026-08-02T15:37:46.000Z",
    );
  });

  it("rejects invalid or zero cycle ends", () => {
    expect(billingCycleEndIso({ billingCycleEnd: "not-a-date" })).toBeNull();
    expect(billingCycleEndIso({ billingCycleEnd: 0 })).toBeNull();
  });
});

describe("fetchCurrentPeriodUsage", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("returns the parsed record on success", async () => {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ billingCycleEnd: 123 }), { status: 200 });
    await expect(fetchCurrentPeriodUsage("token")).resolves.toEqual({ billingCycleEnd: 123 });
  });

  it("returns null on HTTP failure", async () => {
    globalThis.fetch = async () => new Response("nope", { status: 503 });
    await expect(fetchCurrentPeriodUsage("token")).resolves.toBeNull();
  });

  it("returns null on invalid JSON", async () => {
    globalThis.fetch = async () => new Response("<html>", { status: 200 });
    await expect(fetchCurrentPeriodUsage("token")).resolves.toBeNull();
  });
});
