/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import { getBillingCycleCutoff } from "../src/cursor-api-utils";
import {
  EVENT_HISTORY_SYNC_OVERLAP_MS,
  EVENT_RETENTION_DAYS,
  eventRetentionCutoffMs,
  eventRetentionLookbackDays,
  incrementalSyncStartMs,
  readEventHistoryCoverage,
} from "../src/usage-refresh-fetch";

const DAY_MS = 86_400_000;

describe("event retention cutoff", () => {
  const now = Date.UTC(2026, 6, 15);

  it("uses 60 days when the reset time is missing or invalid", () => {
    const expected = now - EVENT_RETENTION_DAYS * DAY_MS;
    expect(eventRetentionCutoffMs(now, null)).toBe(expected);
    expect(eventRetentionCutoffMs(now, "not-a-date")).toBe(expected);
    expect(expected).not.toBe(now - 31 * DAY_MS);
  });

  it("keeps the 60-day mark when the billing cycle started inside that window", () => {
    const resetsAt = new Date(Date.UTC(2026, 7, 1)).toISOString();
    const cycleStart = getBillingCycleCutoff(resetsAt, now);
    expect(cycleStart).toBeGreaterThan(now - EVENT_RETENTION_DAYS * DAY_MS);
    expect(eventRetentionCutoffMs(now, resetsAt)).toBe(now - EVENT_RETENTION_DAYS * DAY_MS);
  });

  it("keeps a billing cycle that started before the 60-day mark", () => {
    const resetsAt = new Date(Date.UTC(2026, 4, 15)).toISOString();
    const cycleStart = getBillingCycleCutoff(resetsAt, now);
    expect(cycleStart).toBeLessThan(now - EVENT_RETENTION_DAYS * DAY_MS);
    expect(eventRetentionCutoffMs(now, resetsAt)).toBe(cycleStart);
  });

  it("rounds the download window up so its start is not after the cutoff", () => {
    const sixty = now - 60 * DAY_MS;
    expect(eventRetentionLookbackDays(now, sixty)).toBe(60);
    expect(now - 60 * DAY_MS).toBeLessThanOrEqual(sixty);

    const cutoff = now - 90 * DAY_MS - 1;
    const days = eventRetentionLookbackDays(now, cutoff);
    expect(now - days * DAY_MS).toBeLessThanOrEqual(cutoff);
  });
});

describe("incrementalSyncStartMs", () => {
  const now = Date.UTC(2026, 11, 17);
  const cutoff = now - 60 * DAY_MS;

  it("requires a full sync without coverage", () => {
    expect(incrementalSyncStartMs(null, cutoff, now)).toBeNull();
  });

  it("requires a full sync when coverage starts after the cutoff", () => {
    expect(incrementalSyncStartMs({ startMs: cutoff + 1, endMs: now }, cutoff, now)).toBeNull();
  });

  it("starts the head range at the coverage end minus the overlap", () => {
    const endMs = now - 10 * DAY_MS;
    const coverage = { startMs: cutoff - DAY_MS, endMs };
    expect(incrementalSyncStartMs(coverage, cutoff, now)).toBe(
      endMs - EVENT_HISTORY_SYNC_OVERLAP_MS,
    );
  });

  it("never starts before the retention cutoff", () => {
    const coverage = { startMs: cutoff - DAY_MS, endMs: cutoff + DAY_MS };
    expect(incrementalSyncStartMs(coverage, cutoff, now)).toBe(cutoff);
  });

  it("clamps a future coverage end to now", () => {
    const coverage = { startMs: cutoff - DAY_MS, endMs: now + 10 * DAY_MS };
    expect(incrementalSyncStartMs(coverage, cutoff, now)).toBe(now);
  });
});

describe("readEventHistoryCoverage", () => {
  const memento = (value: unknown) => ({ get: () => value }) as never;

  it("round-trips a valid coverage value", () => {
    expect(readEventHistoryCoverage(memento({ startMs: 10, endMs: 20 }))).toEqual({
      startMs: 10,
      endMs: 20,
    });
  });

  it("rejects missing or malformed coverage values", () => {
    expect(readEventHistoryCoverage(memento(undefined))).toBeNull();
    expect(readEventHistoryCoverage(memento({ startMs: Number.NaN, endMs: 20 }))).toBeNull();
    expect(readEventHistoryCoverage(memento({ startMs: 30, endMs: 20 }))).toBeNull();
    expect(readEventHistoryCoverage(memento("coverage"))).toBeNull();
  });
});
