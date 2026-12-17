/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import {
  aggregateChartSeries,
  billableSpendCents,
  buildDayBuckets,
  filterEventsForChartRange,
  formatChartDayLabel,
  isIncluded,
  matchesUsageFilter,
} from "../src/chart-series";
import type { UsageEvent } from "../src/cursor-api-types";
import { usageEvent } from "./usage-event-fixture";

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);

type EventOverrides = Partial<Omit<UsageEvent, "timestamp" | "model" | "kind" | "totalTokens">> & {
  timestamp?: number;
  model?: string;
  kind?: UsageEvent["kind"];
  totalTokens?: number;
};

function includedEvent(overrides: EventOverrides = {}): UsageEvent {
  return usageEvent({
    timestamp: NOW - DAY_MS,
    model: "model-a",
    kind: "Included",
    totalTokens: 100,
    inputTokens: 60,
    outputTokens: 40,
    isTokenBasedCall: true,
    tokenCostCents: 250,
    ...overrides,
  });
}

describe("chart series filters", () => {
  it("classifies included events and usage filters", () => {
    const included = includedEvent({});
    const onDemand = usageEvent({
      timestamp: NOW,
      model: "model-a",
      kind: "On-Demand",
      totalTokens: 10,
    });
    expect(isIncluded(included)).toBe(true);
    expect(isIncluded(onDemand)).toBe(false);
    expect(matchesUsageFilter(included, "included")).toBe(true);
    expect(matchesUsageFilter(onDemand, "included")).toBe(false);
    expect(matchesUsageFilter(onDemand, "ondemand")).toBe(true);
    expect(matchesUsageFilter(included, "all")).toBe(true);
  });

  it("zeroes included spend when quota-aware display is on", () => {
    const included = includedEvent({ spendCents: 500 });
    expect(billableSpendCents(included, true)).toBe(0);
    expect(billableSpendCents(included, false)).toBe(500);
  });
});

describe("buildDayBuckets", () => {
  it("starts buckets at the UTC midnight of the cutoff", () => {
    const cutoff = Date.UTC(2026, 11, 10, 15, 30);
    const days = buildDayBuckets(cutoff, NOW);
    expect(days[0]).toBe(Date.UTC(2026, 11, 10));
    expect(days[days.length - 1]).toBe(Date.UTC(2026, 11, 17));
    expect(days).toHaveLength(8);
  });

  it("extends the billing-cycle range to the day before reset", () => {
    const resetAtIso = new Date(Date.UTC(2026, 11, 20)).toISOString();
    const days = buildDayBuckets(Date.UTC(2026, 11, 17), NOW, "billingCycle", resetAtIso);
    expect(days[days.length - 1]).toBe(Date.UTC(2026, 11, 19));
  });
});

describe("filterEventsForChartRange", () => {
  it("drops events before the cutoff and outside the usage filter", () => {
    const recent = includedEvent({ timestamp: NOW - DAY_MS });
    const stale = includedEvent({ timestamp: NOW - 30 * DAY_MS });
    const onDemand = usageEvent({
      timestamp: NOW - DAY_MS,
      model: "model-a",
      kind: "On-Demand",
      totalTokens: 10,
    });
    const filtered = filterEventsForChartRange(
      [recent, stale, onDemand],
      "7d",
      null,
      "included",
      NOW,
    );
    expect(filtered).toEqual([recent]);
  });
});

describe("aggregateChartSeries", () => {
  it("aggregates per-day token totals per model sorted by total", () => {
    const yesterday = NOW - DAY_MS;
    const events = [
      includedEvent({ timestamp: yesterday, model: "model-a", inputTokens: 60, outputTokens: 40 }),
      includedEvent({ timestamp: NOW, model: "model-a", inputTokens: 10, outputTokens: 5 }),
      includedEvent({ timestamp: yesterday, model: "model-b", inputTokens: 300, outputTokens: 0 }),
    ];
    const series = aggregateChartSeries(events, [], "7d", null, "tokens", "all", NOW);
    expect(series.dayMs.length).toBe(series.labels.length);
    expect(series.datasets.map((d) => d.model)).toEqual(["model-b", "model-a"]);
    const modelA = series.datasets.find((d) => d.model === "model-a")!;
    const total = modelA.data.reduce((sum, v) => sum + (v ?? 0), 0);
    expect(total).toBe(115);
    // Included spend falls back to token cost under quota-aware display.
    const spendTotal = (modelA.spendByDay ?? []).reduce((sum, v) => sum + (v ?? 0), 0);
    expect(spendTotal).toBe(5);
  });

  it("formats day labels in UTC", () => {
    expect(formatChartDayLabel(Date.UTC(2026, 11, 17), "en-US")).toBe("Dec 17");
  });
});
