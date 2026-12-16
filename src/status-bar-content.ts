import * as vscode from "vscode";
import type { DailySpendRow, UsageEvent, UsagePayload } from "./cursor-api-types";
import { OPEN_DASHBOARD_COMMAND } from "./extension-commands";
import type { DashboardCurrency, DashboardLocale } from "./dashboard-locale";
import { formatOnDemandStatus } from "./currency-format";
import { isOnDemandVisible } from "./on-demand";
import { filterDashboardEvents } from "./dashboard-state";
import {
  type ModelBreakdownSortBy,
  type SortOrder,
} from "./model-breakdown";
import { formatStatusBarUsageText } from "./pool-usage";
import { OPEN_DURATION_SETTING_COMMAND } from "./tooltip";
import { isIncludedQuotaExhausted, shouldShowPremiumRequestsQuota } from "./usage-display";
import { buildStatusBarTooltipMarkdown } from "./status-bar-tooltip-md";
import { statusBarTooltipBarRenderer } from "./status-bar-progress";

export type StatusBarConfig = {
  minimalMode: boolean;
  usageDuration: string;
  modelBreakdownSortBy: ModelBreakdownSortBy;
  modelBreakdownSortOrder: SortOrder;
  excludeZeroTokenModels: boolean;
};

export type StatusBarContext = {
  statusBarItem: vscode.StatusBarItem;
  locale: DashboardLocale;
  currency: DashboardCurrency;
  config: StatusBarConfig;
  lastEvents: UsageEvent[] | null;
  lastDailySpend: DailySpendRow[] | null;
  getDashboardEventFilter: () => Parameters<typeof filterDashboardEvents>[1];
  /** True while updateUsage (including background event sync) is in flight. */
  refreshing: boolean;
  /** False while the local archive does not yet cover the billing cycle. */
  eventsComplete?: boolean;
};

function statusBarLeadingIcon(refreshing: boolean): string {
  return refreshing ? "$(loading~spin)" : "$(pulse)";
}

function formatOnDemandStatusBar(
  onDemand: UsagePayload["onDemand"],
  currency: DashboardCurrency,
  locale: DashboardLocale,
): string {
  return formatOnDemandStatus(onDemand, currency, locale);
}

export function updateStatusBar(data: UsagePayload, ctx: StatusBarContext): void {
  const { onDemand } = data;
  const { minimalMode } = ctx.config;
  const { locale, currency } = ctx;
  const showPremiumRequests = shouldShowPremiumRequestsQuota(data.planInfo, data.poolUsage);

  const quotaExhausted = isIncludedQuotaExhausted(data, showPremiumRequests);
  const onDemandVisible = isOnDemandVisible(onDemand);
  const icon = statusBarLeadingIcon(ctx.refreshing);

  if (minimalMode && quotaExhausted && onDemandVisible) {
    ctx.statusBarItem.text = `${icon} ${formatOnDemandStatusBar(onDemand, currency, locale)}`;
  } else {
    ctx.statusBarItem.text = `${icon} ${formatStatusBarUsageText(data, {
      onDemandVisible,
      showPremiumRequests,
      currency,
      locale,
    })}`;
  }

  const tooltip = new vscode.MarkdownString();
  tooltip.isTrusted = {
    enabledCommands: [
      OPEN_DASHBOARD_COMMAND,
      "grokBuildUsage.refresh",
      OPEN_DURATION_SETTING_COMMAND,
    ],
  };
  tooltip.supportThemeIcons = true;
  tooltip.supportHtml = true;

  const barW = 150;
  const md = buildStatusBarTooltipMarkdown(data, statusBarTooltipBarRenderer(barW), {
    locale,
    currency,
    lastEvents: ctx.lastEvents,
    lastDailySpend: ctx.lastDailySpend,
    usageDuration: ctx.config.usageDuration,
    excludeZeroTokenModels: ctx.config.excludeZeroTokenModels,
    eventsComplete: ctx.eventsComplete,
    barWidth: barW,
  });

  tooltip.appendMarkdown(md);
  ctx.statusBarItem.tooltip = tooltip;
}