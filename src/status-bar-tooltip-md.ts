import type { DailySpendRow, UsageEvent, UsagePayload } from "./cursor-api-types";
import { OPEN_DASHBOARD_COMMAND } from "./extension-commands";
import type { DashboardCurrency, DashboardLocale } from "./dashboard-locale";
import { resolveConfiguredUsageDuration } from "./usage-duration-resolve";
import { formatRequestCount, formatTokens } from "./format";
import { formatResetCountdown, t } from "./i18n";
import {
  aggregateByModel,
  filterZeroTokenModels,
  formatDollarsFromCents,
  type UsageDuration,
} from "./model-breakdown";
import { formatModelLabel } from "./model-labels";
import { escapeHtml } from "./status-bar-progress-core";
import { buildUsageByModelHeadingMarkdown, buildUsageOverviewMarkdown } from "./tooltip";
import { shouldShowPremiumRequestsQuota } from "./usage-display";

type ProgressBarRenderer = {
  markdown: (ratio: number) => string;
  html: (ratio: number) => string;
  segmentedHtml?: (segments: Array<{ ratio: number; opacity: number }>) => string;
  divider: () => string;
};

/** Same pixel gap above and below the model disclosure. Image size is kept by the tooltip sanitizer. */
export function tooltipGap(height: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="${height}"/>`;
  const src = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  return `<div><img src="${src}" width="1" height="${height}" alt="" /></div>`;
}

function buildModelBreakdownTableMarkdown(
  rows: Array<{ model: string; totalTokens: number; requests: number; spendCents: number }>,
  tableWidth: number,
  locale: DashboardLocale,
  currency: DashboardCurrency,
): string {
  if (rows.length === 0) {
    return `*${t(locale, "noUsageInPeriod")}*\n\n`;
  }

  const lines = [
    `<table width="${tableWidth}" cellspacing="0" cellpadding="0">`,
    `  <tr>`,
    `    <th align="left" width="45%">${t(locale, "colModel")}</th>`,
    `    <th align="right" width="15%">${t(locale, "colRequests")}</th>`,
    `    <th align="right" width="20%">${t(locale, "colTokens")}</th>`,
    `    <th align="right" width="20%">${t(locale, "colSpend")}</th>`,
    `  </tr>`,
  ];

  for (const row of rows) {
    lines.push(
      `  <tr>` +
        `<td align="left">${escapeHtml(formatModelLabel(row.model))}</td>` +
        `<td align="right">${formatRequestCount(row.requests)}</td>` +
        `<td align="right">${formatTokens(row.totalTokens)}</td>` +
        `<td align="right">${formatDollarsFromCents(row.spendCents, currency, locale)}</td>` +
        `</tr>`,
    );
  }

  const totalRequests = rows.reduce((sum, row) => sum + row.requests, 0);
  const totalTokens = rows.reduce((sum, row) => sum + row.totalTokens, 0);
  const totalSpendCents = rows.reduce((sum, row) => sum + row.spendCents, 0);
  lines.push(
    `  <tr>` +
      `<td align="left"><strong>${t(locale, "total")}</strong></td>` +
      `<td align="right"><strong>${formatRequestCount(totalRequests)}</strong></td>` +
      `<td align="right"><strong>${formatTokens(totalTokens)}</strong></td>` +
      `<td align="right"><strong>${formatDollarsFromCents(totalSpendCents, currency, locale)}</strong></td>` +
      `</tr>`,
  );

  lines.push(`</table>`, ``);
  return lines.join("\n");
}

export type BuildStatusBarTooltipOptions = {
  locale: DashboardLocale;
  currency: DashboardCurrency;
  lastEvents: UsageEvent[] | null;
  lastDailySpend: DailySpendRow[] | null;
  usageDuration: string;
  excludeZeroTokenModels: boolean;
  eventsComplete?: boolean;
  now?: number;
  barWidth?: number;
  includeFooterLinks?: boolean;
};

/** Markdown/HTML fragment shown in the status-bar tooltip (no VS Code wrapper). */
export function buildStatusBarTooltipMarkdown(
  data: UsagePayload,
  bars: ProgressBarRenderer,
  options: BuildStatusBarTooltipOptions,
): string {
  const { includedRequests, onDemand } = data;
  const {
    locale,
    currency,
    lastEvents,
    lastDailySpend,
    usageDuration: usageDurationConfig,
    excludeZeroTokenModels,
    eventsComplete,
    now = Date.now(),
    barWidth = 150,
    includeFooterLinks = true,
  } = options;

  const showPremiumRequests = shouldShowPremiumRequestsQuota(data.planInfo, data.poolUsage);

  let md = `### $(pulse) ${t(locale, "title")}\n\n`;
  md += buildUsageOverviewMarkdown(
    {
      includedRequests,
      onDemand,
      poolUsage: data.poolUsage,
      grokBotUsage: data.grokBotUsage,
      resetsAt: data.resetsAt,
    },
    bars,
    locale,
    now,
    lastEvents ?? [],
    currency,
    showPremiumRequests,
    eventsComplete === false,
  );
  md += `\n`;

  if (lastEvents && lastEvents.length > 0) {
    const usageDuration: UsageDuration = resolveConfiguredUsageDuration(
      usageDurationConfig,
      Boolean(data.resetsAt),
    );
    const models = aggregateByModel(
      lastEvents,
      lastDailySpend ?? [],
      usageDuration,
      data.resetsAt,
      now,
      "requests",
      "desc",
    );
    const filteredModels = filterZeroTokenModels(models, excludeZeroTokenModels);
    const modelTableWidth = barWidth * 2 + 2;
    const gap = tooltipGap(4);
    md += `<hr>\n${gap}\n`;
    md += `<details style="margin:0">\n<summary>${escapeHtml(t(locale, "showUsageByModel"))}</summary>\n\n`;
    md += buildUsageByModelHeadingMarkdown(usageDuration, locale);
    md += buildModelBreakdownTableMarkdown(filteredModels, modelTableWidth, locale, currency);
    md += `</details>\n${gap}\n<hr>\n`;
  }

  if (data.resetsAt) {
    if (!lastEvents || lastEvents.length === 0) {
      md += `<hr>\n`;
    }
    md += `${tooltipGap(8)}\n<span>${formatResetCountdown(data.resetsAt, locale, now)}</span>\n${tooltipGap(8)}\n`;
  }

  if (includeFooterLinks) {
    md += `<hr>\n\n`;
    md += `[${t(locale, "openDashboard")}](command:${OPEN_DASHBOARD_COMMAND}) | [${t(locale, "refresh")}](command:grokBuildUsage.refresh)`;
  }

  return md;
}
