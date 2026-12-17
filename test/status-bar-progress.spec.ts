/// <reference path="../types/bun-test.d.ts" />
import { afterEach, describe, expect, it } from "bun:test";
import * as vscode from "vscode";
import {
  isLightTheme,
  progressBarDataUri,
  statusBarTooltipBarRenderer,
} from "../src/status-bar-progress";

const theme = vscode.window.activeColorTheme as { kind: number };
const DARK = vscode.ColorThemeKind.Dark;
const LIGHT = vscode.ColorThemeKind.Light;

function decodeSvg(dataUri: string): string {
  const prefix = "data:image/svg+xml;base64,";
  return Buffer.from(dataUri.slice(prefix.length), "base64").toString("utf8");
}

afterEach(() => {
  theme.kind = DARK;
});

describe("isLightTheme", () => {
  it("is false for the dark theme kind in the preload mock", () => {
    theme.kind = DARK;
    expect(isLightTheme()).toBe(false);
  });

  it("is true for the light theme kind", () => {
    theme.kind = LIGHT;
    expect(isLightTheme()).toBe(true);
  });
});

describe("themed progress bars", () => {
  it("uses light fill colors on light themes and bright fills on dark", () => {
    theme.kind = LIGHT;
    expect(decodeSvg(progressBarDataUri(0.5))).toContain("rgba(0,0,0,0.55)");
    theme.kind = DARK;
    expect(decodeSvg(progressBarDataUri(0.5))).toContain("rgba(255,255,255,0.82)");
  });

  it("tooltip renderer scales fills to its bar width", () => {
    const bars = statusBarTooltipBarRenderer(150);
    const markdown = bars.markdown(0.5);
    expect(markdown.startsWith("![](data:image/svg+xml;base64,")).toBe(true);
    const svg = decodeSvg(markdown.slice("![](".length, -1));
    expect(svg).toContain('width="75"');
    expect(bars.html(0.5)).toContain('align="absmiddle"');
  });
});
