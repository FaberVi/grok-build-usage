import { execSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { primaryVsixFilename } from "./vsix-filename.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = process.argv[2];

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const version = pkg.version;
const primaryVsix = primaryVsixFilename(version);

if (target === "ovsx") {
  const token = process.env.OPEN_VSX_TOKEN;
  if (!token) {
    throw new Error("OPEN_VSX_TOKEN is not set");
  }
  execSync(`bunx ovsx publish "build/${primaryVsix}" -p "${token}"`, {
    cwd: root,
    stdio: "inherit",
  });
} else if (target === "vsm") {
  const token = process.env.VSCE_PAT;
  if (!token) {
    throw new Error("VSCE_PAT is not set");
  }
  execSync(
    `bunx @vscode/vsce publish --packagePath "build/grok-build-usage-vsm-${version}.vsix" -p "${token}"`,
    { cwd: root, stdio: "inherit" },
  );
} else {
  throw new Error("Usage: bun scripts/publish-extension.mjs ovsx|vsm");
}
