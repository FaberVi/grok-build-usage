/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import { CARD_HELP } from "../src/card-help";

describe("CARD_HELP", () => {
  it("documents exactly the known cards", () => {
    expect(Object.keys(CARD_HELP).sort()).toEqual([
      "billingCycle",
      "grokBotWeekly",
      "includedPool",
      "includedRequests",
      "onDemand",
      "poolDepletion",
      "poolPace",
    ]);
  });

  it("has non-empty, distinct help text for every card", () => {
    const values = Object.values(CARD_HELP);
    for (const text of values) {
      expect(text.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(values).size).toBe(values.length);
  });

  it("links the Grok Bot card to the subscription docs", () => {
    expect(CARD_HELP.grokBotWeekly).toContain("https://");
  });
});
