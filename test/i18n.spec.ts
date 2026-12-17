/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import { formatResetCountdown, getDateLocale, getDurationLabel, t, tf } from "../src/i18n";

describe("t / tf", () => {
  it("returns localized strings per locale", () => {
    expect(t("en", "warningEventsIncomplete")).toContain("Partial");
    expect(t("it", "warningEventsIncomplete")).toContain("parziale");
  });

  it("substitutes named placeholders", () => {
    const text = tf("en", "errorDetailUsageDataUnavailable", { name: "My Extension" });
    expect(text).toContain("My Extension");
    expect(text).not.toContain("{name}");
  });

  it("leaves placeholders without a provided value intact", () => {
    expect(tf("en", "errorDetailUsageDataUnavailable", {})).toContain("{name}");
  });
});

describe("getDateLocale", () => {
  it("maps locales to Intl tags", () => {
    expect(getDateLocale("it")).toBe("it-IT");
    expect(getDateLocale("en")).toBe("en-US");
  });
});

describe("getDurationLabel", () => {
  it("maps each duration to its message key", () => {
    expect(getDurationLabel("1d", "en")).toBe(t("en", "duration1d"));
    expect(getDurationLabel("7d", "en")).toBe(t("en", "duration7d"));
    expect(getDurationLabel("30d", "en")).toBe(t("en", "duration30d"));
    expect(getDurationLabel("billingCycle", "en")).toBe(t("en", "durationBilling"));
  });

  it("localizes the billing-cycle label", () => {
    expect(getDurationLabel("billingCycle", "en")).not.toBe(
      getDurationLabel("billingCycle", "it"),
    );
  });
});

describe("formatResetCountdown", () => {
  const now = Date.UTC(2026, 11, 17, 12, 0, 0);

  it("rounds upcoming resets up to whole days (en)", () => {
    const text = formatResetCountdown("2026-12-20T00:00:00.000Z", "en", now);
    expect(text.startsWith("Resets in 3 days on")).toBe(true);
  });

  it("uses the singular for one day and zero for past resets", () => {
    const soon = new Date(now + 12 * 3_600_000).toISOString();
    expect(formatResetCountdown(soon, "en", now).startsWith("Resets in 1 day on")).toBe(true);
    expect(
      formatResetCountdown("2026-12-01T00:00:00.000Z", "en", now).startsWith("Resets in 0 days on"),
    ).toBe(true);
  });

  it("localizes the countdown (it)", () => {
    const text = formatResetCountdown("2026-12-20T00:00:00.000Z", "it", now);
    expect(text.startsWith("Reset tra 3 giorni il")).toBe(true);
  });
});
