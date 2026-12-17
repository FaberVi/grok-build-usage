/// <reference path="../types/bun-test.d.ts" />
import { afterEach, describe, expect, it } from "bun:test";
import {
  formatMoney,
  formatMoneyFromCents,
  formatOnDemandSpend,
  formatOnDemandStatus,
} from "../src/currency-format";
import { DEFAULT_EUR_USD_RATE } from "../src/dashboard-locale";
import { setEurPerUsd } from "../src/eur-usd-rate";
import type { OnDemandUsage } from "../src/on-demand-types";

afterEach(() => {
  setEurPerUsd(DEFAULT_EUR_USD_RATE);
});

describe("formatMoney", () => {
  it("formats USD with two fraction digits in en-US", () => {
    expect(formatMoney(1.5, "usd", "en")).toBe("$1.50");
    expect(formatMoney(0, "usd", "en")).toBe("$0.00");
  });

  it("converts USD to EUR with the configured rate", () => {
    setEurPerUsd(0.5);
    expect(formatMoney(10, "eur", "en")).toContain("5.00");
    expect(formatMoney(10, "eur", "en")).toContain("€");
  });

  it("treats a NaN amount as zero", () => {
    expect(formatMoney(Number.NaN, "usd", "en")).toBe("$0.00");
  });
});

describe("formatMoneyFromCents", () => {
  it("formats zero and non-finite cents as $0.00", () => {
    expect(formatMoneyFromCents(0, "usd", "en")).toBe("$0.00");
    expect(formatMoneyFromCents(Number.NaN, "usd", "en")).toBe("$0.00");
  });

  it("uses four fraction digits for sub-dollar amounts", () => {
    expect(formatMoneyFromCents(50, "usd", "en")).toBe("$0.5000");
    expect(formatMoneyFromCents(150, "usd", "en")).toBe("$1.50");
  });
});

const unlimited: OnDemandUsage = {
  state: "unlimited",
  onDemandEnabled: true,
  spendDollars: 12.5,
  limitDollars: null,
};

const limited: OnDemandUsage = {
  state: "limited",
  onDemandEnabled: true,
  spendDollars: 5,
  limitDollars: 20,
};

describe("formatOnDemandSpend / formatOnDemandStatus", () => {
  it("shows only the spend for unlimited on-demand", () => {
    expect(formatOnDemandSpend(unlimited, "usd", "en")).toBe("$12.50");
    expect(formatOnDemandStatus(unlimited, "usd", "en")).toBe("$12.50");
  });

  it("shows spend over limit for limited on-demand", () => {
    expect(formatOnDemandSpend(limited, "usd", "en")).toBe("$5.00 / $20.00");
    expect(formatOnDemandStatus(limited, "usd", "en")).toBe("$5.00/$20.00");
  });
});
