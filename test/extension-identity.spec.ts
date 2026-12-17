/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import { readFileSync } from "fs";
import { OPEN_DASHBOARD_COMMAND } from "../src/extension-commands";
import { EXTENSION_DISPLAY_NAME } from "../src/extension-display-name";

const manifest = JSON.parse(readFileSync("package.json", "utf8")) as {
  displayName?: string;
  contributes?: { commands?: Array<{ command: string }> };
};

describe("extension identity", () => {
  it("display name constant matches the manifest", () => {
    expect(manifest.displayName).toBe(EXTENSION_DISPLAY_NAME);
  });

  it("declares every command the host registers", () => {
    const declared = (manifest.contributes?.commands ?? []).map((c) => c.command);
    expect(declared).toContain(OPEN_DASHBOARD_COMMAND);
    expect(declared).toContain("grokBuildUsage.openDurationSetting");
    expect(declared).toContain("grokBuildUsage.refresh");
    expect(declared).toContain("grokBuildUsage.showDetails");
    expect(declared).toContain("grokBuildUsage.refreshPricingCatalog");
  });

  it("registers the declared commands from extension.ts", () => {
    const source = readFileSync("src/extension.ts", "utf8");
    expect(source).toContain("OPEN_DASHBOARD_COMMAND");
    expect(source).toContain("OPEN_DURATION_SETTING_COMMAND");
    expect(source).toContain('"grokBuildUsage.showDetails"');
    expect(source).toContain('"grokBuildUsage.refreshPricingCatalog"');
    const tooltip = readFileSync("src/tooltip.ts", "utf8");
    expect(tooltip).toContain('"grokBuildUsage.openDurationSetting"');
  });
});
