/// <reference path="../types/bun-test.d.ts" />
import { readFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "bun:test";
import {
  getBundledModelPricingCatalog,
  getModelPricingCatalog,
  getPricingRuntimeOnlyModels,
  invalidatePricingCatalogCache,
  setPricingCatalogOverlay,
} from "../src/model-pricing";
import { mergeCatalogsWithStats } from "../src/pricing-catalog-merge";
import { PricingCatalogStore } from "../src/pricing-catalog-store";
import {
  buildOverlayFromMarkdown,
  parseCursorModelsTable,
  parseCursorTokenRate,
  parseMarkdownPlans,
  parseMarkdownPricingTable,
  syncPricingCatalogFromMarkdown,
} from "../src/pricing-catalog-sync";

const fixturePath = join(import.meta.dir, "fixtures", "models-and-pricing.md");
const fixtureMarkdown = readFileSync(fixturePath, "utf8");

afterEach(() => {
  setPricingCatalogOverlay(null, null, null);
  invalidatePricingCatalogCache();
});

describe("pricing catalog sync parser", () => {
  it("parses model pricing rows from markdown", () => {
    const rows = parseMarkdownPricingTable(fixtureMarkdown);
    expect(rows.length).toBe(7);
    expect(rows[0]?.displayName).toBe("Claude Opus 5");
    expect(rows[0]?.rates.output).toBe(25);
    expect(rows[1]?.displayName).toBe("Claude Fable 5.1");
    expect(rows[1]?.rates.cacheRead).toBe(0.25);
    expect(rows[3]?.hidden).toBe(true);
    expect(rows[5]?.hidden).toBe(true);
  });

  it("parses Cursor Models base rows and skips Fast variants", () => {
    const rows = parseCursorModelsTable(fixtureMarkdown);
    expect(rows.map((row) => row.displayName)).toEqual(["Grok 4.7", "Grok 4.6", "Grok 4.5", "Composer 2.5"]);
    expect(rows[0]?.rates.input).toBe(2);
    expect(rows[0]?.rates.output).toBe(6);
  });

  it("parses Cursor models table under Included usage (X Subscription docs)", () => {
    const markdown = `### Cursor models

| Model | Provider | Input | Cache write | Cache read | Output | US data residency | Notes |
| Grok 4.7 500k | Cursor | $4 | - | $1 | $12 | Yes | - |
| Grok 4.7 500k (Fast) | Cursor | $6 | - | $1.5 | $18 | Yes | - |
`;
    const rows = parseCursorModelsTable(markdown);
    expect(rows.map((row) => row.displayName)).toEqual(["Grok 4.7 500k"]);
    expect(rows[0]?.rates.output).toBe(12);
  });

  it("bundles post-promo Muse Ember 1.1 rates and keeps Argon/GPT-6", () => {
    const catalog = getBundledModelPricingCatalog();
    expect(catalog.lastUpdated).toBe("2026-12-19");
    const argon = catalog.models.find((model) => model.id === "gemini-4-argon");
    expect(argon?.rates).toMatchObject({ input: 4, cacheRead: 0.2, output: 20 });
    expect(catalog.models.some((model) => model.id === "gpt-6-3-astra")).toBe(true);
    expect(catalog.models.find((model) => model.id === "muse-ember-1-1")?.rates).toEqual({
      input: 0.07,
      cacheRead: 0.002,
      output: 0.35,
    });
  });

  it("parses included and third-party bullet rates from current docs", () => {
    const markdown = `### Included models

- Composer 2.5 (SpaceXSI): input $0.5/M, cache write -, cache read $0.2/M, output $2.5/M
- Grok 4.7 (Fast) (SpaceXSI): input $4/M, cache write -, cache read $1/M, output $12/M

### Model pricing

- Gemini 4 Argon (Google): input $4/M, cache write -, cache read $0.2/M, output $20/M
- Muse Ember 1.1 (Meta): input free, cache write -, cache read free, output free

### Older models

- Kimi K3 (Moonshot): input $3/M, cache write -, cache read $0.3/M, output $15/M

The Grok Build Token Rate of $0.25 per million tokens.
`;
    expect(parseCursorModelsTable(markdown).map((row) => row.displayName)).toEqual(["Composer 2.5"]);
    expect(parseCursorModelsTable(markdown)[0]?.rates.input).toBe(0.5);
    expect(parseCursorModelsTable(markdown)[0]?.provider).toBe("SpaceXSI");
    const thirdParty = parseMarkdownPricingTable(markdown);
    expect(thirdParty.map((row) => row.displayName)).toEqual(["Gemini 4 Argon", "Muse Ember 1.1", "Kimi K3"]);
    expect(thirdParty[1]?.rates.input).toBe(0);
    expect(thirdParty[1]?.rates.output).toBe(0);
    expect(parseCursorTokenRate(markdown)).toBe(0.25);
  });

  it("parses plans and cursor token rate", () => {
    const plans = parseMarkdownPlans(fixtureMarkdown);
    expect(plans.map((plan) => plan.id)).toEqual(["start", "pro", "pro-plus"]);
    expect(plans[0]?.priceMonthly).toBe(649);
    expect(plans[0]?.apiUsageIncluded).toBe(0);
    expect(plans[1]?.apiUsageIncluded).toBeUndefined();
    expect(parseCursorTokenRate(fixtureMarkdown)).toBe(0.25);
  });

  it("preserves bundled apiUsageIncluded when plans table omits dollar amounts", () => {
    const bundled = getBundledModelPricingCatalog();
    const { overlay } = buildOverlayFromMarkdown(fixtureMarkdown, bundled);
    const { catalog } = mergeCatalogsWithStats(bundled, overlay);
    const pro = catalog.plans.find((plan) => plan.id === "pro");
    const proPlus = catalog.plans.find((plan) => plan.id === "pro-plus");
    expect(pro?.apiUsageIncluded).toBe(20);
    expect(proPlus?.apiUsageIncluded).toBe(70);
    expect(catalog.plans.find((plan) => plan.id === "start")?.apiUsageIncluded).toBe(0);
  });

  it("keeps introductory Carbon rates before the dated note and applies them on that day", () => {
    const markdown = `### Model pricing

| Model | Provider | Input | Cache write | Cache read | Output | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Gemini 4 Carbon | Google | $2 | - | $0.10 | $10 | Introductory pricing through November 30, 2026. From December 1, 2026: $4 input, $0.20 cache read, $20 output per 1M tokens |
`;
    const bundled = getBundledModelPricingCatalog();
    const before = buildOverlayFromMarkdown(markdown, bundled, "2026-11-30");
    const carbonBefore = before.overlay.models?.find((entry) => entry.id === "gemini-4-carbon");
    expect(carbonBefore?.rates).toEqual({ input: 2, cacheWrite: undefined, cacheRead: 0.1, output: 10 });

    const after = buildOverlayFromMarkdown(markdown, bundled, "2026-12-01");
    const carbonAfter = after.overlay.models?.find((entry) => entry.id === "gemini-4-carbon");
    expect(carbonAfter?.rates.input).toBe(4);
    expect(carbonAfter?.rates.cacheRead).toBe(0.2);
    expect(carbonAfter?.rates.output).toBe(20);
    expect(carbonAfter?.notes).toContain("From December 1, 2026");
    expect(after.overlay.lastUpdated).toBe("2026-12-01");
  });

  it("reads After-date promo notes that follow a free bullet", () => {
    const markdown = `### Model pricing

- Muse Ember 1.1 (Meta): input free, cache write -, cache read free, output free

Muse Ember 1.1 is free during Meta's promotional period through December 15, 2026 at 4:00 PM PST. After December 15, 2026 at 4:00 PM PST, it bills at $0.07 input, $0.002 cache read, and $0.35 output per million tokens.
`;
    const rows = parseMarkdownPricingTable(markdown);
    expect(rows[0]?.displayName).toBe("Muse Ember 1.1");
    expect(rows[0]?.rates.output).toBe(0);
    expect(rows[0]?.notes).toContain("After December 15, 2026");

    const bundled = getBundledModelPricingCatalog();
    const stillPromo = buildOverlayFromMarkdown(markdown, bundled, "2026-12-15");
    expect(stillPromo.overlay.models?.find((entry) => entry.id === "muse-ember-1-1")?.rates.output).toBe(0);

    const postPromo = buildOverlayFromMarkdown(markdown, bundled, "2026-12-16");
    expect(postPromo.overlay.models?.find((entry) => entry.id === "muse-ember-1-1")?.rates).toEqual({
      input: 0.07,
      cacheWrite: undefined,
      cacheRead: 0.002,
      output: 0.35,
    });
  });

  it("keeps Ember post-promo rates when live bullets still say free", () => {
    const markdown = `### Model pricing

- Muse Ember 1.1 (Meta): input free, cache write -, cache read free, output free
`;
    const bundled = getBundledModelPricingCatalog();
    const { overlay } = buildOverlayFromMarkdown(markdown, bundled, "2026-12-16");
    const ember = overlay.models?.find((entry) => entry.id === "muse-ember-1-1");
    expect(ember?.rates).toEqual({
      input: 0.07,
      cacheWrite: undefined,
      cacheRead: 0.002,
      output: 0.35,
    });

    const staleOverlay = {
      lastUpdated: "2026-12-12",
      models: [
        {
          id: "muse-ember-1-1",
          displayName: "Muse Ember 1.1",
          provider: "Meta",
          pool: "api" as const,
          rates: { input: 0, cacheRead: 0, output: 0 },
        },
      ],
    };
    const { catalog } = mergeCatalogsWithStats(bundled, staleOverlay, "2026-12-19");
    expect(catalog.models.find((entry) => entry.id === "muse-ember-1-1")?.rates).toEqual({
      input: 0.07,
      cacheRead: 0.002,
      output: 0.35,
    });
  });

  it("builds overlay and merges with bundled catalog", () => {
    const bundled = getBundledModelPricingCatalog();
    const { overlay, updated, added, runtimeOnlyModelIds } = buildOverlayFromMarkdown(
      fixtureMarkdown,
      bundled,
    );
    expect(updated).toBeGreaterThanOrEqual(5);
    expect(added).toBe(1);
    expect(runtimeOnlyModelIds).toEqual(["future-model-x"]);
    expect(overlay.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const { catalog, stats } = mergeCatalogsWithStats(bundled, overlay);
    expect(stats.updated).toBe(updated);
    const kimi = catalog.models.find((entry) => entry.id === "kimi-k3");
    expect(kimi?.hidden).toBe(true);
    expect(kimi?.rates.output).toBe(15);
    const grok46 = catalog.models.find((entry) => entry.id === "grok-4.6");
    expect(grok46?.pool).toBe("firstParty");
    expect(grok46?.rates.input).toBe(2);
  });

  it("brands a saved overlay that still uses Cursor names", () => {
    const bundled = getBundledModelPricingCatalog();
    const { catalog } = mergeCatalogsWithStats(bundled, {
      lastUpdated: "2026-11-01",
      models: [
        {
          id: "grok-4.6",
          displayName: "Cursor Grok 4.6",
          provider: "Cursor",
          pool: "firstParty",
          rates: { input: 2, cacheRead: 0.5, output: 6 },
          notes: "Does not consume Cursor Models. Uses Cursor Grok 4.7 as reference.",
        },
        {
          id: "cursor-only-new",
          displayName: "Cursor Example",
          provider: "Cursor",
          pool: "firstParty",
          rates: { input: 1, output: 2 },
          notes: "Cursor only",
        },
      ],
    });
    const grok = catalog.models.find((entry) => entry.id === "grok-4.6");
    expect(grok?.displayName).toBe("Grok 4.6");
    expect(grok?.provider).toBe("GrokBuild");
    expect(grok?.notes).toBe("Does not consume GrokBuild Models. Uses Grok 4.7 as reference.");
    const added = catalog.models.find((entry) => entry.id === "cursor-only-new");
    expect(added?.displayName).toBe("Example");
    expect(added?.provider).toBe("GrokBuild");
    expect(added?.notes).toBe("GrokBuild only");
  });

  it("applies runtime overlay without changing bundled aliases", () => {
    const bundled = getBundledModelPricingCatalog();
    const opus = bundled.models.find((entry) => entry.id === "claude-opus-5");
    expect(opus).toBeDefined();

    setPricingCatalogOverlay({
      lastUpdated: "2099-01-01",
      models: [
        {
          id: "claude-opus-5",
          displayName: "Claude Opus 5",
          provider: "Anthropic",
          pool: "api",
          rates: { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 42 },
        },
      ],
    });

    const merged = getModelPricingCatalog();
    expect(merged.lastUpdated).toBe("2099-01-01");
    expect(merged.models.find((entry) => entry.id === "claude-opus-5")?.rates.output).toBe(42);
    expect(merged.models.find((entry) => entry.id === "claude-opus-5")?.variants?.length).toBe(
      opus?.variants?.length,
    );
  });

  it("exposes runtime-only models until bundled catches up", () => {
    setPricingCatalogOverlay(
      {
        models: [
          {
            id: "future-model-x",
            displayName: "Future Model X",
            provider: "Example",
            pool: "api",
            rates: { input: 9, cacheRead: 0.9, output: 45 },
          },
        ],
      },
      Date.now(),
      ["future-model-x"],
    );

    expect(getPricingRuntimeOnlyModels()).toEqual([
      { id: "future-model-x", displayName: "Future Model X" },
    ]);

    setPricingCatalogOverlay(
      {
        models: [
          {
            id: "claude-opus-5",
            displayName: "Claude Opus 5",
            provider: "Anthropic",
            pool: "api",
            rates: { input: 5, output: 25 },
          },
        ],
      },
      Date.now(),
      [],
    );
    expect(getPricingRuntimeOnlyModels()).toEqual([]);
  });

  it("persists overlay via store", async () => {
    const dir = join(import.meta.dir, ".tmp-pricing-store");
    const store = new PricingCatalogStore(dir);
    store.clear();

    const result = await syncPricingCatalogFromMarkdown(fixtureMarkdown, store);
    expect(result.updated).toBeGreaterThanOrEqual(3);
    expect(result.added).toBe(1);
    expect(result.runtimeOnlyModelIds).toEqual(["future-model-x"]);
    const loaded = store.load();
    expect(loaded?.catalog.models?.length).toBeGreaterThanOrEqual(7);
    expect(loaded?.runtimeOnlyModelIds).toEqual(["future-model-x"]);
    store.clear();
  });
});
