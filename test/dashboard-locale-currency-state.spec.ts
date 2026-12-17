/// <reference path="../types/bun-test.d.ts" />
import { afterEach, describe, expect, it } from "bun:test";
import * as vscode from "vscode";
import { getDashboardCurrency } from "../src/dashboard-currency-state";
import { DASHBOARD_CURRENCY_KEY, DASHBOARD_LOCALE_KEY } from "../src/dashboard-locale";
import { getDashboardLocale } from "../src/dashboard-locale-state";

function fakeContext(values: Map<string, unknown>): Parameters<typeof getDashboardLocale>[0] {
  return {
    globalState: {
      get: (key: string) => values.get(key),
      update: async () => undefined,
    },
  } as unknown as Parameters<typeof getDashboardLocale>[0];
}

const originalLanguage = vscode.env.language;

afterEach(() => {
  (vscode.env as { language: string }).language = originalLanguage;
});

describe("getDashboardLocale", () => {
  it("prefers a saved valid locale", () => {
    const values = new Map([[DASHBOARD_LOCALE_KEY, "it"]]);
    expect(getDashboardLocale(fakeContext(values))).toBe("it");
  });

  it("falls back to the editor language when nothing valid is saved", () => {
    (vscode.env as { language: string }).language = "it-IT";
    expect(getDashboardLocale(fakeContext(new Map()))).toBe("it");
    (vscode.env as { language: string }).language = "de-DE";
    expect(getDashboardLocale(fakeContext(new Map([[DASHBOARD_LOCALE_KEY, "fr"]])))).toBe("en");
  });
});

describe("getDashboardCurrency", () => {
  it("prefers a saved valid currency", () => {
    const values = new Map([[DASHBOARD_CURRENCY_KEY, "eur"]]);
    expect(getDashboardCurrency(fakeContext(values))).toBe("eur");
  });

  it("defaults to USD for missing or invalid saved values", () => {
    expect(getDashboardCurrency(fakeContext(new Map()))).toBe("usd");
    const values = new Map([[DASHBOARD_CURRENCY_KEY, "gbp"]]);
    expect(getDashboardCurrency(fakeContext(values))).toBe("usd");
  });
});
