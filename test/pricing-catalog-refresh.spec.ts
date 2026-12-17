/// <reference path="../types/bun-test.d.ts" />
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { PricingCatalogStore } from "../src/pricing-catalog-store";

type SyncResultLike = {
  updated: number;
  added: number;
  syncedAt: number;
  warnings: string[];
  runtimeOnlyModelIds?: string[];
};

const overlayCalls: unknown[][] = [];
let syncCalls = 0;
let syncImpl: (store: unknown) => Promise<SyncResultLike> = async () => ({
  updated: 2,
  added: 1,
  syncedAt: 123,
  warnings: [],
  runtimeOnlyModelIds: [],
});

mock.module("../src/model-pricing", () => ({
  setPricingCatalogOverlay: (...args: unknown[]) => {
    overlayCalls.push(args);
  },
}));

mock.module("../src/pricing-catalog-sync", () => ({
  syncPricingCatalog: async (store: unknown) => {
    syncCalls += 1;
    return syncImpl(store);
  },
}));

const {
  initPricingCatalogRefresh,
  refreshPricingCatalog,
  teardownPricingCatalogRefresh,
} = await import("../src/pricing-catalog-refresh");

let storageDir: string;
let postStateCalls = 0;

function setup(): PricingCatalogStore {
  const store = new PricingCatalogStore(storageDir);
  store.save({
    syncedAt: Date.now(),
    sourceUrl: "https://example.invalid/pricing",
    catalog: { models: [] },
  } as never);
  initPricingCatalogRefresh(
    store,
    () => null as never,
    () => {},
    () => {
      postStateCalls += 1;
    },
  );
  return store;
}

beforeEach(() => {
  storageDir = mkdtempSync(join(tmpdir(), "pricing-refresh-"));
  overlayCalls.length = 0;
  syncCalls = 0;
  postStateCalls = 0;
  syncImpl = async () => ({
    updated: 2,
    added: 1,
    syncedAt: 123,
    warnings: [],
    runtimeOnlyModelIds: [],
  });
});

afterEach(() => {
  teardownPricingCatalogRefresh();
  rmSync(storageDir, { recursive: true, force: true });
});

describe("pricing catalog refresh", () => {
  it("loads the saved overlay on init", () => {
    setup();
    expect(overlayCalls).toHaveLength(1);
    expect(overlayCalls[0]![0]).toEqual({ models: [] });
  });

  it("dedupes concurrent refreshes into one sync", async () => {
    setup();
    let release!: (v: SyncResultLike) => void;
    syncImpl = () =>
      new Promise<SyncResultLike>((resolve) => {
        release = resolve;
      });
    const first = refreshPricingCatalog();
    const second = refreshPricingCatalog();
    release({ updated: 1, added: 0, syncedAt: 42, warnings: [] });
    const [r1, r2] = await Promise.all([first, second]);
    expect(syncCalls).toBe(1);
    expect(r1).toBe(r2);
    expect(r1.updated).toBe(1);
    // init overlay + one post-sync overlay application.
    expect(overlayCalls).toHaveLength(2);
    expect(postStateCalls).toBe(1);
  });

  it("does not apply overlay or post state when torn down mid-sync", async () => {
    setup();
    let release!: (v: SyncResultLike) => void;
    syncImpl = () =>
      new Promise<SyncResultLike>((resolve) => {
        release = resolve;
      });
    const pending = refreshPricingCatalog();
    teardownPricingCatalogRefresh();
    release({ updated: 9, added: 9, syncedAt: 999, warnings: [] });
    await pending;
    // Only the init-time overlay application happened.
    expect(overlayCalls).toHaveLength(1);
    expect(postStateCalls).toBe(0);
  });

  it("rejects refresh after teardown", async () => {
    setup();
    teardownPricingCatalogRefresh();
    await expect(refreshPricingCatalog()).rejects.toThrow("Extension not initialized");
  });
});
