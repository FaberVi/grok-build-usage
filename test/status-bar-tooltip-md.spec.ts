/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import type { UsagePayload } from "../src/cursor-api-types";
import { buildStatusBarTooltipMarkdown, tooltipGap } from "../src/status-bar-tooltip-md";
import { usageEvent } from "./usage-event-fixture";

const stubBars = {
  markdown: () => "MD",
  html: () => "HTML",
  divider: () => "DIV",
};

function payload(): UsagePayload {
  return {
    includedRequests: { used: 10, limit: 100 },
    onDemand: { state: "disabled", onDemandEnabled: false, spendDollars: 0, limitDollars: null },
    poolUsage: null,
    grokBotUsage: null,
    resetsAt: "2026-12-20T00:00:00.000Z",
    planInfo: null,
  };
}

describe("tooltipGap", () => {
  it("renders a 1px-wide spacer with the requested height", () => {
    const html = tooltipGap(4);
    expect(html).toContain('width="1" height="4"');
    expect(html).toContain("data:image/svg+xml;base64,");
  });
});

describe("buildStatusBarTooltipMarkdown", () => {
  it("includes overview, footer command links and the reset countdown", () => {
    const md = buildStatusBarTooltipMarkdown(payload(), stubBars, {
      locale: "en",
      currency: "usd",
      lastEvents: [],
      lastDailySpend: [],
      usageDuration: "billingCycle",
      excludeZeroTokenModels: false,
      now: Date.UTC(2026, 11, 17),
    });
    expect(md.startsWith("### $(pulse)")).toBe(true);
    expect(md).toContain("(command:grokBuildUsage.openDashboard)");
    expect(md).toContain("(command:grokBuildUsage.refresh)");
    expect(md).toContain("Resets in 3 days");
  });

  it("escapes model labels in the breakdown table", () => {
    const md = buildStatusBarTooltipMarkdown(payload(), stubBars, {
      locale: "en",
      currency: "usd",
      lastEvents: [
        usageEvent({
          timestamp: Date.UTC(2026, 11, 16),
          model: "<b>evil</b>",
          kind: "Included",
          totalTokens: 10,
          inputTokens: 6,
          outputTokens: 4,
        }),
      ],
      lastDailySpend: [],
      usageDuration: "7d",
      excludeZeroTokenModels: false,
      now: Date.UTC(2026, 11, 17),
    });
    expect(md).toContain("&lt;b&gt;evil&lt;/b&gt;");
    expect(md).not.toContain("<b>evil</b>");
  });
});
