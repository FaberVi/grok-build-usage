import { apiLog } from "./cursor-api-logger";
import type { CursorHeaders, SetupCache, UsagePayload } from "./cursor-api-types";
import { asRecord, matchesTeamMember, safeJson, toNumber, withTimeout } from "./cursor-api-utils";
import { buildPlanInfo } from "./plan-labels";
import { getCachedSetup, storeSetupCache } from "./cursor-setup-cache";
import { extractUsageFromSummary, extractUsageTotals } from "./cursor-usage-parsing";

export function withPlanInfo(payload: UsagePayload, setup: SetupCache): UsagePayload {
  return { ...payload, planInfo: setup.planInfo };
}

function readPlanFields(stripe: unknown, summary: unknown): {
  limitType: string | null;
  membershipType: string | null;
  individualMembershipType: string | null;
  teamMembershipType: string | null;
  isYearlyPlan: boolean;
} {
  const stripeRec = asRecord(stripe);
  const summaryRec = asRecord(summary);
  return {
    limitType: typeof summaryRec?.limitType === "string" ? summaryRec.limitType : null,
    membershipType:
      typeof summaryRec?.membershipType === "string"
        ? summaryRec.membershipType
        : typeof stripeRec?.membershipType === "string"
          ? stripeRec.membershipType
          : null,
    individualMembershipType:
      typeof stripeRec?.individualMembershipType === "string"
        ? stripeRec.individualMembershipType
        : null,
    teamMembershipType:
      typeof stripeRec?.teamMembershipType === "string" ? stripeRec.teamMembershipType : null,
    isYearlyPlan: stripeRec?.isYearlyPlan === true,
  };
}

async function findCurrentTeamMember(
  headers: CursorHeaders,
  teamId: number,
  userId: string,
  email: string | null,
): Promise<Record<string, unknown> | null> {
  const res = await fetch("https://cursor.com/api/dashboard/get-team-spend", withTimeout({
    method: "POST",
    headers,
    body: JSON.stringify({ teamId }),
  }));
  if (!res.ok) {
    apiLog(`get-team-spend for plan info skipped: ${res.status}`);
    return null;
  }

  const dataRecord = asRecord(await safeJson(res));
  if (!dataRecord) {
    apiLog("get-team-spend for plan info skipped: invalid JSON");
    return null;
  }
  const members: unknown[] = Array.isArray(dataRecord.teamMemberSpend) ? dataRecord.teamMemberSpend : [];
  const me = members.find((member) => {
    const record = asRecord(member);
    return record ? matchesTeamMember(record, { email, userId }) : false;
  });
  return me ? (asRecord(me) ?? null) : null;
}

export async function ensureSetup(
  userId: string,
  sessionToken: string,
  headers: CursorHeaders,
  email: string | null = null,
): Promise<SetupCache | null> {
  const cached = getCachedSetup(sessionToken);
  if (cached) {
    return cached;
  }

  apiLog("Running one-time setup (stripe + usage + usage-summary)...");
  const [stripeSettled, usageSettled, summarySettled] = await Promise.allSettled([
    fetch("https://cursor.com/api/auth/stripe", withTimeout({ headers })),
    fetch(`https://cursor.com/api/usage?user=${userId}`, withTimeout({ headers })),
    fetch("https://cursor.com/api/usage-summary", withTimeout({ headers })),
  ]);
  // A timed-out or network-failed fetch must degrade like a non-OK response
  // (null below), not reject the whole setup: the other two responses can
  // still carry enough data.
  const describeRejection = (label: string, settled: PromiseSettledResult<Response>): string =>
    settled.status === "rejected" ? `${label} fetch failed: ${String(settled.reason)}` : "";
  for (const [label, settled] of [
    ["Stripe", stripeSettled],
    ["Usage", usageSettled],
    ["Summary", summarySettled],
  ] as const) {
    const detail = describeRejection(label, settled);
    if (detail) apiLog(detail);
  }
  const stripeRes = stripeSettled.status === "fulfilled" ? stripeSettled.value : null;
  const usageRes = usageSettled.status === "fulfilled" ? usageSettled.value : null;
  const summaryRes = summarySettled.status === "fulfilled" ? summarySettled.value : null;

  apiLog(
    `Setup: Stripe ${stripeRes?.status ?? "failed"}, Usage ${usageRes?.status ?? "failed"}, Summary ${summaryRes?.status ?? "failed"}`,
  );

  const stripe = stripeRes?.ok ? await safeJson(stripeRes) : null;
  const usage = usageRes?.ok ? await safeJson(usageRes) : null;
  const summary = summaryRes?.ok ? await safeJson(summaryRes) : null;
  if (!stripe && !usage && !summary) {
    apiLog("Setup skipped: Stripe, Usage, and Summary all failed");
    return null;
  }
  // Stripe+summary both failed but legacy usage answered: fall through and
  // build a minimal degraded setup (personal, unknown limits) instead of
  // null, so event fetching can still run with teamId 0. Only the
  // everything-failed case above returns null.
  const stripeRecord = asRecord(stripe);
  const totals = extractUsageTotals(usage);
  const summaryPayload = extractUsageFromSummary(summary, Boolean(stripeRecord?.isOnBillableAuto));
  const summaryLimit = summaryPayload?.includedRequests.limit ?? 0;
  const teamId = toNumber(stripeRecord?.teamId) ?? undefined;
  const isTeamMember = !!(stripeRecord?.isTeamMember && teamId !== undefined);
  const planFields = readPlanFields(stripe, summary);
  const teamMember =
    isTeamMember && teamId
      ? await findCurrentTeamMember(headers, teamId, userId, email)
      : null;

  if (teamMember) {
    apiLog(
      `Team member plan keys: billingTier=${String(teamMember.billingTier ?? "n/a")}, role=${String(teamMember.role ?? "n/a")}`,
    );
  }

  const setup: SetupCache = {
    isTeamMember,
    teamId,
    maxRequestUsage:
      summaryLimit > 0
        ? summaryLimit
        : totals.limit > 0
          ? totals.limit
          : 0,
    onDemandEnabled: Boolean(stripeRecord?.isOnBillableAuto),
    stripeRecord,
    planInfo: buildPlanInfo({
      isTeamMember,
      limitType: planFields.limitType,
      membershipType: planFields.membershipType,
      individualMembershipType: planFields.individualMembershipType,
      teamMembershipType: planFields.teamMembershipType,
      billingTier: typeof teamMember?.billingTier === "string" ? teamMember.billingTier : null,
      role: typeof teamMember?.role === "string" ? teamMember.role : null,
      includedLimit: summaryLimit > 0 ? summaryLimit : null,
      isYearlyPlan: planFields.isYearlyPlan,
    }),
  };
  if (stripe) {
    storeSetupCache(setup, sessionToken);
    apiLog(
      `Setup cached: team=${setup.isTeamMember}, teamId=${setup.teamId}, maxReq=${setup.maxRequestUsage}, onDemandEnabled=${setup.onDemandEnabled}, plan=${setup.planInfo?.displayName ?? "unknown"}`,
    );
  } else {
    apiLog(
      `Setup uncached (no Stripe): maxReq=${setup.maxRequestUsage}, plan=${setup.planInfo?.displayName ?? "unknown"}`,
    );
  }

  return setup;
}
