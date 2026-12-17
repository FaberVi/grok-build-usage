/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import {
  escapeHtml,
  progressBarDataUri,
  segmentedProgressBarDataUri,
  summaryDividerHtml,
} from "../src/status-bar-progress-core";

function decodeSvg(dataUri: string): string {
  const prefix = "data:image/svg+xml;base64,";
  expect(dataUri.startsWith(prefix)).toBe(true);
  return Buffer.from(dataUri.slice(prefix.length), "base64").toString("utf8");
}

describe("escapeHtml", () => {
  it("escapes all HTML-special characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("leaves plain text untouched", () => {
    expect(escapeHtml("Grok Build Usage 1.2.3")).toBe("Grok Build Usage 1.2.3");
  });
});

describe("progressBarDataUri", () => {
  it("draws only the track at ratio 0", () => {
    const svg = decodeSvg(progressBarDataUri(0));
    expect(svg.match(/<rect/g)).toHaveLength(1);
  });

  it("scales the fill width with the ratio", () => {
    const svg = decodeSvg(progressBarDataUri(0.5));
    expect(svg).toContain('width="110"');
  });

  it("clamps ratios outside 0..1", () => {
    expect(decodeSvg(progressBarDataUri(2))).toContain('width="220"');
    expect(decodeSvg(progressBarDataUri(-1)).match(/<rect/g)).toHaveLength(1);
  });
});

describe("segmentedProgressBarDataUri", () => {
  it("offsets segments cumulatively and skips zero-width ones", () => {
    const svg = decodeSvg(
      segmentedProgressBarDataUri([
        { ratio: 0.5, opacity: 1 },
        { ratio: 0, opacity: 1 },
        { ratio: 0.25, opacity: 0.5 },
      ]),
    );
    expect(svg).toContain('x="0" width="110"');
    expect(svg).toContain('x="110" width="55"');
    expect(svg).toContain('opacity="0.5"');
    expect(svg.match(/<rect/g)).toHaveLength(3);
  });
});

describe("summaryDividerHtml", () => {
  it("renders a thin divider image with the requested height", () => {
    const html = summaryDividerHtml(52);
    expect(html).toContain('width="2" height="52"');
    expect(html.startsWith('<img src="data:image/svg+xml;base64,')).toBe(true);
  });
});
