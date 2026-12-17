/// <reference path="../types/bun-test.d.ts" />
import { afterEach, describe, expect, it } from "bun:test";
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { readPage } from "../src/cursor-sqlite-pages";

const PAGE_SIZE = 512;
let tempDir: string | null = null;

afterEach(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
    tempDir = null;
  }
});

function writeDbFile(pages: number[]): string {
  tempDir = mkdtempSync(join(tmpdir(), "cursor-sqlite-pages-"));
  const content = Buffer.alloc(pages.length * PAGE_SIZE);
  pages.forEach((fill, index) => {
    content.fill(fill, index * PAGE_SIZE, (index + 1) * PAGE_SIZE);
  });
  const path = join(tempDir, "state.vscdb");
  writeFileSync(path, content);
  return path;
}

describe("readPage", () => {
  it("reads full pages by number", () => {
    const fd = openSync(writeDbFile([1, 2]), "r");
    try {
      const first = readPage(fd, null, 1, PAGE_SIZE);
      const second = readPage(fd, null, 2, PAGE_SIZE);
      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      expect(first![0]).toBe(1);
      expect(second![0]).toBe(2);
      expect(first!.length).toBe(PAGE_SIZE);
    } finally {
      closeSync(fd);
    }
  });

  it("rejects page numbers below 1", () => {
    const fd = openSync(writeDbFile([1]), "r");
    try {
      expect(readPage(fd, null, 0, PAGE_SIZE)).toBeNull();
      expect(readPage(fd, null, -3, PAGE_SIZE)).toBeNull();
    } finally {
      closeSync(fd);
    }
  });

  it("returns null beyond EOF and for short trailing pages", () => {
    const fd = openSync(writeDbFile([1, 2]), "r");
    try {
      expect(readPage(fd, null, 3, PAGE_SIZE)).toBeNull();
    } finally {
      closeSync(fd);
    }

    tempDir = mkdtempSync(join(tmpdir(), "cursor-sqlite-pages-"));
    const truncatedPath = join(tempDir, "state.vscdb");
    writeFileSync(truncatedPath, Buffer.alloc(PAGE_SIZE + 188, 7));
    const truncatedFd = openSync(truncatedPath, "r");
    try {
      expect(readPage(truncatedFd, null, 1, PAGE_SIZE)).not.toBeNull();
      expect(readPage(truncatedFd, null, 2, PAGE_SIZE)).toBeNull();
    } finally {
      closeSync(truncatedFd);
    }
  });
});
