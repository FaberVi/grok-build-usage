/// <reference path="../types/bun-test.d.ts" />
import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { loadSqlJs, resolveSqlWasmPath } from "../src/sql-js-loader";

describe("resolveSqlWasmPath", () => {
  it("prefers dist/sql-wasm.wasm, falls back to node_modules, then dist", () => {
    const dir = mkdtempSync(join(tmpdir(), "sql-wasm-path-"));
    try {
      expect(resolveSqlWasmPath(dir)).toBe(join(dir, "dist", "sql-wasm.wasm"));

      const nodeModulesWasm = join(dir, "node_modules", "sql.js", "dist", "sql-wasm.wasm");
      mkdirSync(join(dir, "node_modules", "sql.js", "dist"), { recursive: true });
      writeFileSync(nodeModulesWasm, "");
      expect(resolveSqlWasmPath(dir)).toBe(nodeModulesWasm);

      const distWasm = join(dir, "dist", "sql-wasm.wasm");
      mkdirSync(join(dir, "dist"), { recursive: true });
      writeFileSync(distWasm, "");
      expect(resolveSqlWasmPath(dir)).toBe(distWasm);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("loadSqlJs", () => {
  it("loads sql.js from the repo layout and runs queries", async () => {
    const sql = await loadSqlJs(process.cwd());
    const db = new sql.Database();
    try {
      db.run("CREATE TABLE t (a INTEGER)");
      db.run("INSERT INTO t VALUES (?)", [41]);
      const rows = db.exec("SELECT a FROM t");
      expect(rows).toEqual([{ columns: ["a"], values: [[41]] }]);
    } finally {
      db.close();
    }
  });
});
