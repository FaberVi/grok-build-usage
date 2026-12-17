import { cursorHeaders, getCursorToken } from "./cursor-auth";
import { apiLog } from "./cursor-api-logger";
import type { AuthInfo, CursorHeaders, DailySpendRow, SetupCache, UsageEvent } from "./cursor-api-types";
import { asRecord, matchesTeamMember, MAX_USAGE_EVENT_PAGES, parseTimestamp, safeJson, toNumber, withTimeout } from "./cursor-api-utils";
import { ensureSetup } from "./cursor-setup";
import { normalizeUsageEventRequests, parseUsageEvent } from "./cursor-usage-parsing";

import { getBillingCycleCutoff } from "./cursor-api-utils";

export type FetchDailySpendOptions = {
  resetAtIso?: string | null;
  periodStartMs?: number;
  periodEndMs?: number;
};

function resolveDailySpendPeriod(opts?: FetchDailySpendOptions): { periodStartMs: number; periodEndMs: number } {
  const periodEndMs = opts?.periodEndMs ?? Date.now();
  if (opts?.periodStartMs !== undefined) {
    return { periodStartMs: opts.periodStartMs, periodEndMs };
  }
  if (opts?.resetAtIso) {
    return {
      periodStartMs: getBillingCycleCutoff(opts.resetAtIso, periodEndMs),
      periodEndMs,
    };
  }
  return {
    periodStartMs: periodEndMs - 31 * 86_400_000,
    periodEndMs,
  };
}

function parseDailySpendRow(row: unknown): DailySpendRow | null {
  const data = asRecord(row);
  if (!data) return null;

  const day = toNumber(data.day);
  const category = typeof data.category === "string" ? data.category : null;
  const spendCents = toNumber(data.spendCents);
  const totalTokens = toNumber(data.totalTokens);

  if (day === null || !category || spendCents === null || totalTokens === null) {
    return null;
  }

  return {
    day,
    category,
    spendCents,
    totalTokens,
  };
}

async function resolveDashboardUserId(
  auth: AuthInfo,
  headers: CursorHeaders,
  setup: SetupCache,
): Promise<number | null> {
  const directUserId = toNumber(auth.userId);
  if (directUserId !== null) {
    return directUserId;
  }

  if (!setup.isTeamMember || !setup.teamId) {
    return null;
  }

  const res = await fetch("https://cursor.com/api/dashboard/get-team-spend", withTimeout({
    method: "POST",
    headers,
    body: JSON.stringify({ teamId: setup.teamId }),
  }));
  if (!res.ok) {
    apiLog(`get-team-spend failed while resolving dashboard user id: ${res.status}`);
    return null;
  }

  const data = asRecord(await safeJson(res));
  if (!data) {
    apiLog("get-team-spend failed while resolving dashboard user id: invalid JSON");
    return null;
  }
  const members: unknown[] = Array.isArray(data.teamMemberSpend) ? data.teamMemberSpend : [];
  for (const member of members) {
    const record = asRecord(member);
    if (!record) continue;

    const memberUserId = toNumber(record.userId);
    if (memberUserId === null) continue;

    if (matchesTeamMember(record, auth)) {
      return memberUserId;
    }
  }

  apiLog(`Could not resolve dashboard user id from team spend (email=${auth.email}, userId=${auth.userId})`);
  return null;
}

export async function fetchDailySpendByCategory(
  opts?: FetchDailySpendOptions,
): Promise<DailySpendRow[]> {
  apiLog("--- Fetching daily spend by category ---");

  const auth = await getCursorToken();
  if (!auth) {
    apiLog("Failed to get auth token for daily spend");
    return [];
  }

  const headers = cursorHeaders(auth.sessionToken);
  const setup = await ensureSetup(auth.userId, auth.sessionToken, headers, auth.email);
  if (!setup?.isTeamMember || !setup.teamId) {
    apiLog("Skipping daily spend fetch: team setup unavailable");
    return [];
  }

  const dashboardUserId = await resolveDashboardUserId(auth, headers, setup);
  if (dashboardUserId === null) {
    apiLog("Skipping daily spend fetch: dashboard user id unavailable");
    return [];
  }

  const { periodStartMs, periodEndMs } = resolveDailySpendPeriod(opts);
  const res = await fetch("https://cursor.com/api/dashboard/get-daily-spend-by-category", withTimeout({
    method: "POST",
    headers,
    body: JSON.stringify({
      teamId: setup.teamId,
      userId: dashboardUserId,
      periodStartMs,
      periodEndMs,
      groupBy: 1,
      spendType: 1,
    }),
  }));

  if (!res.ok) {
    apiLog(`get-daily-spend-by-category failed: ${res.status}`);
    return [];
  }

  const data = asRecord(await safeJson(res));
  if (!data) {
    apiLog("get-daily-spend-by-category failed: invalid JSON");
    return [];
  }
  const rows: unknown[] = Array.isArray(data.dailySpend) ? data.dailySpend : [];
  const parsedRows: DailySpendRow[] = [];
  for (const row of rows) {
    const parsed = parseDailySpendRow(row);
    if (parsed) parsedRows.push(parsed);
  }
  apiLog(`Fetched ${parsedRows.length} daily spend rows`);
  return parsedRows;
}

export type FetchUsageEventsOptions = {
  maxPages?: number;
  lookbackDays?: number;
  /** Absolute API start. When set, lookbackDays is ignored. */
  startDateMs?: number;
};

export type FetchUsageEventsResult = {
  events: UsageEvent[];
  /** True when the lookback window was retrieved without auth/HTTP failure or page-cap truncation. */
  complete: boolean;
  /** True when the fetch stopped early and more events may remain. */
  truncated: boolean;
  /** True when the raw page length covers `totalUsageEventsCount` from the first page. */
  totalCovered: boolean;
  /** Human-readable reason when `complete` is false or the fetch could not run. */
  failureReason: string | null;
};

// Pages are independent requests (page + pageSize). Page 1 still goes first
// alone because its totalUsageEventsCount bounds how many pages exist; the
// rest can be fetched a few at a time.
const USAGE_EVENTS_FETCH_CONCURRENCY = 6;

export async function fetchUsageEvents(opts: FetchUsageEventsOptions = {}): Promise<FetchUsageEventsResult> {
  apiLog("--- Fetching usage events ---");

  const auth = await getCursorToken();
  if (!auth) {
    apiLog("Failed to get auth token for events");
    return {
      events: [],
      complete: false,
      truncated: false,
      totalCovered: false,
      failureReason: "GrokBuild authentication token not available",
    };
  }

  const headers = cursorHeaders(auth.sessionToken);
  const setup = await ensureSetup(auth.userId, auth.sessionToken, headers, auth.email);
  if (!setup) {
    apiLog("Failed to get extension setup for events");
    return {
      events: [],
      complete: false,
      truncated: false,
      totalCovered: false,
      failureReason: "Extension setup unavailable (Stripe and summary both failed)",
    };
  }
  const teamId = setup.teamId ?? 0;

  const endDate = Date.now();
  const lookbackDays = opts.lookbackDays ?? 31;
  const maxPages = opts.maxPages ?? MAX_USAGE_EVENT_PAGES;
  const startDate = Number.isFinite(opts.startDateMs)
    ? opts.startDateMs!
    : endDate - lookbackDays * 86_400_000;
  const pageSize = 500;
  const allEvents: UsageEvent[] = [];
  let complete = true;
  let truncated = false;
  let failureReason: string | null = null;
  let fetchedRaw = 0;
  let reportedTotal: number | null = null;
  let stoppedOnShortPage = false;
  let hitPageCap = false;
  let pagesConsumed = 0;
  let droppedInvalidTimestamp = 0;

  type PageFetch =
    | { ok: true; events: unknown[]; totalCount: number | null }
    | { ok: false; failureReason: string };

  async function fetchPage(page: number): Promise<PageFetch> {
    const requestPage = () =>
      fetch("https://cursor.com/api/dashboard/get-filtered-usage-events", withTimeout({
        method: "POST",
        headers,
        body: JSON.stringify({
          teamId,
          startDate: String(startDate),
          endDate: String(endDate),
          page,
          pageSize,
        }),
      }));
    let res = await requestPage();
    if (res.status === 429) {
      // Concurrent page fetches can burst the API rate limit: one retry after
      // a short pause before declaring the fetch incomplete.
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      res = await requestPage();
    }
    if (!res.ok) {
      apiLog(`get-filtered-usage-events failed: ${res.status}`);
      return {
        ok: false,
        failureReason: `HTTP ${res.status} from get-filtered-usage-events (page ${page})`,
      };
    }
    const dataRecord = asRecord(await safeJson(res));
    if (!dataRecord) {
      apiLog("get-filtered-usage-events failed: invalid JSON");
      return { ok: false, failureReason: "Invalid JSON from get-filtered-usage-events" };
    }
    const events: unknown[] = Array.isArray(dataRecord.usageEventsDisplay)
      ? dataRecord.usageEventsDisplay
      : [];
    return { ok: true, events, totalCount: toNumber(dataRecord.totalUsageEventsCount) };
  }

  /** Consume one fetched page in order; false when sequential consumption stops here. */
  function appendPage(page: number, events: unknown[]): boolean {
    pagesConsumed += 1;
    fetchedRaw += events.length;
    for (const event of events) {
      const parsed = parseUsageEvent(event);
      if (parsed) {
        allEvents.push(parsed);
      } else {
        const record = asRecord(event);
        if (record && parseTimestamp(record.timestamp) <= 0) droppedInvalidTimestamp += 1;
      }
    }
    if (events.length < pageSize) {
      stoppedOnShortPage = true;
      return false;
    }
    if (reportedTotal !== null && fetchedRaw >= reportedTotal) return false;
    if (page >= maxPages) {
      hitPageCap = true;
      return false;
    }
    return true;
  }

  async function fetchPagesConcurrently(fromPage: number, toPage: number): Promise<PageFetch[]> {
    const results: PageFetch[] = new Array(toPage - fromPage + 1);
    let nextPage = fromPage;
    const worker = async (): Promise<void> => {
      while (nextPage <= toPage) {
        const page = nextPage;
        nextPage += 1;
        results[page - fromPage] = await fetchPage(page);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(USAGE_EVENTS_FETCH_CONCURRENCY, results.length) }, () =>
        worker(),
      ),
    );
    return results;
  }

  const firstPage = await fetchPage(1);
  if (!firstPage.ok) {
    complete = false;
    failureReason = firstPage.failureReason;
  } else {
    reportedTotal = firstPage.totalCount;
    apiLog(`Total usage events available: ${reportedTotal ?? "unknown"}`);
    if (appendPage(1, firstPage.events)) {
      if (reportedTotal !== null) {
        // The reported total bounds the page count: fetch the remaining pages
        // a few at a time instead of one round-trip at a time. Each page takes
        // seconds against the real API and a full window is 200+ pages, so the
        // sequential walk dominated the history-sync wall-clock time.
        const lastPage = Math.min(maxPages, Math.ceil(reportedTotal / pageSize));
        if (lastPage > 1) {
          const results = await fetchPagesConcurrently(2, lastPage);
          for (let i = 0; i < results.length; i++) {
            const result = results[i]!;
            if (!result.ok) {
              complete = false;
              failureReason = result.failureReason;
              break;
            }
            if (!appendPage(i + 2, result.events)) break;
          }
        }
      } else {
        // Unknown total: a short page is the only end-of-stream signal, so
        // keep the sequential walk (stops at the first short page).
        for (let page = 2; page <= maxPages; page++) {
          const result = await fetchPage(page);
          if (!result.ok) {
            complete = false;
            failureReason = result.failureReason;
            break;
          }
          if (!appendPage(page, result.events)) break;
        }
      }
    }
  }

  const totalCovered = reportedTotal !== null && fetchedRaw >= reportedTotal;
  if (stoppedOnShortPage && reportedTotal !== null && !totalCovered) {
    complete = false;
    truncated = true;
    failureReason = `Page ended early (${fetchedRaw} of ${reportedTotal} events reported)`;
    apiLog(
      `Usage events page ended early (${fetchedRaw} of ${reportedTotal} reported)`,
    );
  }
  if (hitPageCap && !totalCovered) {
    complete = false;
    truncated = true;
    failureReason = `Stopped after ${maxPages} page(s) (${fetchedRaw} events fetched)`;
    apiLog(`Stopped usage events fetch after ${maxPages} page(s)`);
  }

  if (droppedInvalidTimestamp > 0) {
    apiLog(`Dropped ${droppedInvalidTimestamp} usage events with invalid timestamps`);
  }
  apiLog(`Fetched ${allEvents.length} usage events across ${pagesConsumed} page(s)`);
  return {
    events: allEvents.map(normalizeUsageEventRequests),
    complete,
    truncated,
    totalCovered,
    failureReason,
  };
}
