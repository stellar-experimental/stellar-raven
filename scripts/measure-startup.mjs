#!/usr/bin/env node
// Compare two trusted Wrangler dry-run directories on Node 24. This is a V8
// compile/link/evaluate proxy, not workerd or a production CPU measurement.
import { AsyncLocalStorage } from "node:async_hooks";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const [base, candidate] = process.argv.slice(2);

if (base === "--sample") {
  // Exclude disk I/O. Charge UTF-8 decoding to both builds, including every
  // Text module even if the runtime can defer it until the first request.
  const source = readFileSync(join(candidate, "server.js"));
  const files = readdirSync(candidate).filter((name) => name.endsWith(".json.txt"));
  const buffers = files.map((name) => readFileSync(join(candidate, name)));
  const imports = new Map([
    ["cloudflare:workers", { WorkerEntrypoint: class {}, DurableObject: class {}, RpcTarget: class {}, tracing: {} }],
    ["node:async_hooks", { AsyncLocalStorage }]
  ]);
  global.gc();
  global.gc();
  const before = process.memoryUsage().heapUsed;
  const start = performance.now();
  const js = source.toString();
  const text = buffers.map((bytes) => bytes.toString());
  const entry = new vm.SourceTextModule(js);
  await entry.link((name) => {
    const values = imports.get(name);
    if (!values) throw new Error(`Unexpected static import: ${name}`);
    return new vm.SyntheticModule(Object.keys(values), function () {
      for (const [key, value] of Object.entries(values)) this.setExport(key, value);
    });
  });
  await entry.evaluate();
  const ms = performance.now() - start;
  global.gc();
  global.gc();
  const heapBytes = process.memoryUsage().heapUsed - before;
  const referenced = new Set(Array.from(js.matchAll(/import\(\s*["']\.\/([^"'/]+\.json\.txt)["']\s*\)/g), (m) => m[1]));
  if (files.length !== referenced.size || files.some((name, i) => !referenced.has(name) || !text[i].length)) {
    throw new Error("Text imports do not match the emitted modules");
  }
  if (typeof entry.namespace.default?.fetch !== "function" || !Number.isFinite(ms) || ms <= 0) {
    throw new Error("Invalid startup sample");
  }
  console.log(JSON.stringify({ ms, heapBytes }));
} else {
  if (!base || !candidate) throw new Error("Usage: node scripts/measure-startup.mjs BASE_DIR CANDIDATE_DIR");
  const samples = [[], []];
  for (let round = 0; round < 25; round++) {
    for (const arm of [round % 2, 1 - round % 2]) {
      const result = execFileSync(process.execPath, [
        "--expose-gc", "--experimental-vm-modules", "--disable-warning=ExperimentalWarning",
        import.meta.filename, "--sample", arm ? candidate : base
      ], { timeout: 30000, stdio: ["ignore", "pipe", "pipe"], env: { NODE_DISABLE_COMPILE_CACHE: "1" } });
      samples[arm].push(JSON.parse(result));
    }
  }
  const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  const [baseline, proposed] = samples.map((rows) => {
    const ms = median(rows.map((r) => r.ms));
    const madMs = median(rows.map((r) => Math.abs(r.ms - ms)));
    return { ms, madMs, heapBytes: median(rows.map((r) => r.heapBytes)), rows };
  });
  console.log(JSON.stringify({ baseline, proposed, gainPct: 100 * (1 - proposed.ms / baseline.ms) }, null, 2));
}
