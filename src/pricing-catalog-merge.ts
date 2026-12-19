import type {
  ModelPricingCatalog,
  ModelPricingCatalogOverlay,
  ModelPricingEntry,
  ParsedPlanPricingInfo,
  PlanPricingInfo,
  TokenRatesPerMillion,
} from "./model-pricing-types";
import { applyScheduledNoteRates } from "./pricing-scheduled-rates";

export type MergeStats = {
  updated: number;
  added: number;
};

function normalizeDisplayName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function brandCatalogDisplayName(name: string): string {
  return name.replace(/^Cursor\s+/i, "");
}

export function brandCatalogProvider(provider: string): string {
  if (provider === "Cursor" || provider === "SpaceXSI") return "GrokBuild";
  return provider;
}

export function brandCatalogNotes(text: string | undefined): string | undefined {
  if (!text) return text;
  return text.replace(/\bCursor\b/g, "GrokBuild").replace(/GrokBuild Grok/g, "Grok");
}

function mergeRates(base: TokenRatesPerMillion, patch: TokenRatesPerMillion): TokenRatesPerMillion {
  return {
    input: patch.input ?? base.input,
    cacheWrite: patch.cacheWrite ?? base.cacheWrite,
    cacheRead: patch.cacheRead ?? base.cacheRead,
    output: patch.output ?? base.output,
    inputPlusCacheWrite: patch.inputPlusCacheWrite ?? base.inputPlusCacheWrite,
  };
}

function mergeModelEntry(base: ModelPricingEntry, patch: ModelPricingEntry): ModelPricingEntry {
  return {
    ...base,
    displayName: brandCatalogDisplayName(patch.displayName || base.displayName),
    provider: brandCatalogProvider(patch.provider || base.provider),
    pool: patch.pool || base.pool,
    rates: mergeRates(base.rates, patch.rates),
    hidden: patch.hidden ?? base.hidden,
    notes: brandCatalogNotes(patch.notes ?? base.notes),
    docsUrl: patch.docsUrl ?? base.docsUrl,
    aliases: base.aliases,
    // Overlay from docs updates rates/notes only; aliases and variants stay bundled.
    variants: base.variants,
  };
}

export function findModelIndexByDisplayName(
  models: ModelPricingEntry[],
  displayName: string,
): number {
  const target = normalizeDisplayName(displayName);
  return models.findIndex((entry) => normalizeDisplayName(entry.displayName) === target);
}

export function findModelIndexById(models: ModelPricingEntry[], id: string): number {
  return models.findIndex((entry) => entry.id === id);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function copyEntry(entry: ModelPricingEntry): ModelPricingEntry {
  return { ...entry, rates: { ...entry.rates } };
}

function applyScheduledRatesToCatalog(
  catalog: ModelPricingCatalog,
  asOf: string,
): ModelPricingCatalog {
  return {
    ...catalog,
    models: catalog.models.map((entry) => applyScheduledNoteRates(copyEntry(entry), asOf)),
  };
}

export function mergeCatalogs(
  base: ModelPricingCatalog,
  overlay?: ModelPricingCatalogOverlay | null,
  asOf: string = todayIsoDate(),
): ModelPricingCatalog {
  return mergeCatalogsWithStats(base, overlay, asOf).catalog;
}

function mergePlans(base: PlanPricingInfo[], overlay: ParsedPlanPricingInfo[]): PlanPricingInfo[] {
  const byId = new Map(overlay.map((plan) => [plan.id, plan]));
  const merged = base.map((plan) => {
    const patch = byId.get(plan.id);
    if (!patch) return plan;
    return {
      ...plan,
      name: patch.name || plan.name,
      priceMonthly: patch.priceMonthly ?? plan.priceMonthly,
      apiUsageIncluded: patch.apiUsageIncluded ?? plan.apiUsageIncluded,
    };
  });
  for (const plan of overlay) {
    if (!base.some((entry) => entry.id === plan.id)) {
      merged.push({
        id: plan.id,
        name: plan.name,
        priceMonthly: plan.priceMonthly,
        apiUsageIncluded: plan.apiUsageIncluded ?? 0,
      });
    }
  }
  return merged;
}

export function mergeCatalogsWithStats(
  base: ModelPricingCatalog,
  overlay?: ModelPricingCatalogOverlay | null,
  asOf: string = todayIsoDate(),
): { catalog: ModelPricingCatalog; stats: MergeStats } {
  if (!overlay) {
    return {
      catalog: applyScheduledRatesToCatalog(base, asOf),
      stats: { updated: 0, added: 0 },
    };
  }

  const models = base.models.map((entry) => ({ ...entry, rates: { ...entry.rates } }));
  let updated = 0;
  let added = 0;

  for (const patch of overlay.models ?? []) {
    const byId = findModelIndexById(models, patch.id);
    const byName = byId >= 0 ? -1 : findModelIndexByDisplayName(models, patch.displayName);
    const index = byId >= 0 ? byId : byName;

    if (index >= 0) {
      models[index] = mergeModelEntry(models[index]!, patch);
      updated += 1;
    } else {
      models.push({
        ...patch,
        displayName: brandCatalogDisplayName(patch.displayName),
        provider: brandCatalogProvider(patch.provider),
        notes: brandCatalogNotes(patch.notes),
        pool: patch.pool ?? "api",
        aliases: patch.aliases ?? [],
      });
      added += 1;
    }
  }

  const plans: PlanPricingInfo[] = overlay.plans?.length
    ? mergePlans(base.plans, overlay.plans)
    : base.plans;

  return {
    catalog: applyScheduledRatesToCatalog(
      {
        sourceUrl: overlay.sourceUrl ?? base.sourceUrl,
        lastUpdated: overlay.lastUpdated ?? base.lastUpdated,
        cursorTokenRatePerMillion:
          overlay.cursorTokenRatePerMillion ?? base.cursorTokenRatePerMillion,
        plans,
        models,
      },
      asOf,
    ),
    stats: { updated, added },
  };
}
