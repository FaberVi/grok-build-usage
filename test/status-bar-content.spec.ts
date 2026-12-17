/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import type { UsagePayload } from "../src/cursor-api-types";
import { OPEN_DASHBOARD_COMMAND } from "../src/extension-commands";
import { updateStatusBar, type StatusBarContext } from "../src/status-bar-content";
import { OPEN_DURATION_SETTING_COMMAND } from "../src/tooltip";

function fakeItem() {
  return { text: "", tooltip: null } as unknown as StatusBarContext["statusBarItem"];
}

function payload(overrides: Partial<UsagePayload> = {}): UsagePayload {
  return {
    includedRequests: { used: 10, limit: 100 },
    onDemand: { state: "disabled", onDemandEnabled: false, spendDollars: 0, limitDollars: null },
    poolUsage: null,
    grokBotUsage: null,
    resetsAt: null,
    planInfo: null,
    ...overrides,
  };
}

function context(item: StatusBarContext["statusBarItem"], overrides: Partial<StatusBarContext> = {}): StatusBarContext {
  return {
    statusBarItem: item,
    locale: "en",
    currency: "usd",
    config: {
      minimalMode: false,
      usageDuration: "billingCycle",
      modelBreakdownSortBy: "requests",
      modelBreakdownSortOrder: "desc",
      excludeZeroTokenModels: false,
    },
    lastEvents: [],
    lastDailySpend: [],
    getDashboardEventFilter: () => null,
    refreshing: false,
    ...overrides,
  };
}

describe("updateStatusBar", () => {
  it("shows the pulse icon when idle and the spinner while refreshing", () => {
    const item = fakeItem();
    updateStatusBar(payload(), context(item));
    expect(item.text.startsWith("$(pulse) ")).toBe(true);

    updateStatusBar(payload(), context(item, { refreshing: true }));
    expect(item.text.startsWith("$(loading~spin) ")).toBe(true);
  });

  it("marks the tooltip trusted only for the extension commands", () => {
    const item = fakeItem();
    updateStatusBar(payload(), context(item));
    const tooltip = item.tooltip as unknown as {
      isTrusted: { enabledCommands: string[] };
      supportHtml: boolean;
      supportThemeIcons: boolean;
    };
    expect(tooltip.isTrusted.enabledCommands).toContain(OPEN_DASHBOARD_COMMAND);
    expect(tooltip.isTrusted.enabledCommands).toContain("grokBuildUsage.refresh");
    expect(tooltip.isTrusted.enabledCommands).toContain(OPEN_DURATION_SETTING_COMMAND);
    expect(tooltip.supportHtml).toBe(true);
    expect(tooltip.supportThemeIcons).toBe(true);
  });

  it("shows only on-demand status in minimal mode when the quota is exhausted", () => {
    const item = fakeItem();
    updateStatusBar(
      payload({
        includedRequests: { used: 100, limit: 100 },
        onDemand: { state: "limited", onDemandEnabled: true, spendDollars: 5, limitDollars: 20 },
      }),
      context(item, { config: { ...context(item).config, minimalMode: true } }),
    );
    expect(item.text).toContain("$5.00/$20.00");
  });
});
