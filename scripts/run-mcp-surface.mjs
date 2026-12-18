#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import "./build-worker-text.mjs";

const built = await build({
  entryPoints: [fileURLToPath(new URL("./report-mcp-surface.mjs", import.meta.url))],
  bundle: true,
  loader: { ".json.txt": "text" },
  platform: "node",
  format: "esm",
  logLevel: "silent",
  write: false
});
const result = spawnSync(process.execPath, ["--input-type=module", "-", ...process.argv.slice(2)], {
  input: built.outputFiles[0].text,
  stdio: ["pipe", "inherit", "inherit"]
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
