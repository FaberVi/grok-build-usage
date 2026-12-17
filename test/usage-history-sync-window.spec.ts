/// <reference path="../types/bun-test.d.ts" />
import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { UsageEvent } from "../src/cursor-api-types";

type FetchResult = {
  events: UsageEvent[];
  complete: boolean;
  truncated: boolean;
  totalCovered: boolean;
  failureReason: string | null;
};

const fetchCalls: Array<{ startDateMs?: number; lookbackDays?: number }> = [];
const syncSince: number[] = [];
const coverageUpdates: Array<{ startMs: number; endMs: number }> = [];
let fetchResultOverride: FetchResult | null = null;
let storedCoverage: { startMs: number; endMs: number } | undefined;

const sampleEvent = (): UsageEvent =>
  ({
    timestamp: Date.now(),
    model: "default",
    kind: "Included",
    totalTokens: 1,
    requests: 1,
    spendCents: 0,
    maxMode: false,
    inputTokens: 1,
    outputTokens: 0,
    cacheWriteTokens: 0,
    cacheReadTokens: 0,
    tokenCostCents: 0,
    cursorTokenFee: 0,
    isTokenBasedCall: true,
    isHeadless: false,
    isChargeable: true,
    conversationId: null,
  }) satisfies UsageEvent;

mock.module("../src/cursor-api", () => ({
  enrichUsageFromEvents: (data: unknown) => data,
  fetchDailySpendByCategory: async () => [],
  fetchUsageData: async () => null,
  fetchUsageEvents: async (opts: { startDateMs?: number; lookbackDays?: number }): Promise<FetchResult> => {
    fetchCalls.push(opts);
    if (fetchResultOverride) return fetchResultOverride;
    return {
      events: [sampleEvent()],
      complete: true,
      truncated: false,
      totalCovered: true,
      failureReason: null,
    };
  },
}));

const { runEventHistorySync, EVENT_HISTORY_SYNC_OVERLAP_MS } =
  await import("../src/usage-refresh-fetch");

function makeState() {
  return {
    lastData: null,
    lastError: null,
    lastErrorDetail: null,
    lastFetchTime: 0,
    lastEvents: null,
    lastDailySpend: null,
    lastWarnings: [],
    lastEventsComplete: false,
    quickFetchTruncated: false,
    fullHistoryAttempted: false,
    fullHistorySynced: false,
    eventHistorySyncInProgress: false,
  };
}

function makeHost() {
  return {
    log: () => {},
    publishState: () => {},
    locale: () => "en" as const,
    loadStoredEvents: async () => [],
    refreshConversationTitles: async () => 0,
    ensureEventStore: async () => ({
      purgeEventsBefore: () => 0,
      syncEventsFromApi: (_events: UsageEvent[], sinceMs: number) => {
        syncSince.push(sinceMs);
      },
      upsertEvents: () => {},
      flushPersist: () => {},
    }),
    statusBarItem: () => ({}),
    statusBarContext: () => ({}),
    globalState: () => ({
      get: (_key: string) => storedCoverage,
      update: async (_key: string, value: { startMs: number; endMs: number }) => {
        coverageUpdates.push(value);
        storedCoverage = value;
      },
    }),
  } as never;
}

describe("full history sync window", () => {
  beforeEach(() => {
    fetchCalls.length = 0;
    syncSince.length = 0;
    coverageUpdates.length = 0;
    fetchResultOverride = null;
    storedCoverage = undefined;
  });

  it("requests events from the same cutoff it deletes from", async () => {
    await runEventHistorySync(makeState(), makeHost());

    expect(fetchCalls).toHaveLength(1);
    expect(typeof fetchCalls[0]!.startDateMs).toBe("number");
    expect(fetchCalls[0]!.lookbackDays).toBeUndefined();
    expect(syncSince).toEqual([fetchCalls[0]!.startDateMs]);
  });

  it("persists coverage after a complete full sync", async () => {
    await runEventHistorySync(makeState(), makeHost());

    expect(coverageUpdates).toHaveLength(1);
    expect(coverageUpdates[0]!.startMs).toBe(fetchCalls[0]!.startDateMs!);
    expect(coverageUpdates[0]!.endMs).toBeGreaterThanOrEqual(fetchCalls[0]!.startDateMs!);
    expect(coverageUpdates[0]!.endMs).toBeLessThanOrEqual(Date.now());
  });

  it("syncs only the missing head range when coverage exists", async () => {
    const now = Date.now();
    const coverage = { startMs: now - 61 * 86_400_000, endMs: now - 10 * 86_400_000 };
    storedCoverage = coverage;

    await runEventHistorySync(makeState(), makeHost());

    const expectedStart = coverage.endMs - EVENT_HISTORY_SYNC_OVERLAP_MS;
    expect(fetchCalls[0]!.startDateMs).toBe(expectedStart);
    // Replace only the fetched head range; the covered archive stays intact.
    expect(syncSince).toEqual([expectedStart]);
    expect(coverageUpdates).toHaveLength(1);
    expect(coverageUpdates[0]!.startMs).toBe(coverage.startMs);
    expect(coverageUpdates[0]!.endMs).toBeGreaterThan(coverage.endMs);
  });

  it("falls back to a full sync when coverage starts after the cutoff", async () => {
    const now = Date.now();
    storedCoverage = { startMs: now - 86_400_000, endMs: now };

    await runEventHistorySync(makeState(), makeHost());

    expect(fetchCalls[0]!.startDateMs).toBeLessThan(now - 59 * 86_400_000);
    expect(syncSince).toEqual([fetchCalls[0]!.startDateMs]);
    expect(coverageUpdates[0]!.startMs).toBe(fetchCalls[0]!.startDateMs!);
  });

  it("does not persist coverage when the incremental sync is truncated", async () => {
    const now = Date.now();
    storedCoverage = { startMs: now - 61 * 86_400_000, endMs: now - 10 * 86_400_000 };
    fetchResultOverride = {
      events: [sampleEvent()],
      complete: false,
      truncated: true,
      totalCovered: false,
      failureReason: "Stopped after 300 page(s) (150000 events fetched)",
    };
    const state = makeState();

    await runEventHistorySync(state, makeHost());

    expect(coverageUpdates).toHaveLength(0);
    expect(state.fullHistorySynced).toBe(false);
    expect(state.lastWarnings.some((w: { message: string }) => w.message.includes("Partial"))).toBe(
      true,
    );
  });
});
