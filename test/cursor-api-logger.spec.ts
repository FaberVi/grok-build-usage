/// <reference path="../types/bun-test.d.ts" />
import { afterEach, describe, expect, it } from "bun:test";
import { apiLog, configure } from "../src/cursor-api-logger";

afterEach(() => {
  configure({ logger: () => {} });
});

describe("cursor api logger", () => {
  it("is a no-op by default until configured", () => {
    configure({ logger: () => {} });
    expect(() => apiLog("hello")).not.toThrow();
  });

  it("forwards messages to the configured logger", () => {
    const lines: string[] = [];
    configure({ logger: (msg) => lines.push(msg) });
    apiLog("one");
    apiLog("two");
    expect(lines).toEqual(["one", "two"]);
  });

  it("replaces the previous logger on reconfigure", () => {
    const first: string[] = [];
    const second: string[] = [];
    configure({ logger: (msg) => first.push(msg) });
    apiLog("a");
    configure({ logger: (msg) => second.push(msg) });
    apiLog("b");
    expect(first).toEqual(["a"]);
    expect(second).toEqual(["b"]);
  });
});
