/**
 * Pins the cold-boot laziness boundaries from `src/server.ts` and `src/executor/run.ts`:
 *  1. Static import-graph walk via esbuild verifies `worker-text/manifest.json.txt`, `src/site.ts`,
 *     `src/demo/page.ts`, `worker-text/super-spec.json.txt`, `worker-text/stellar-docs-anchors.json.txt`,
 *     `src/consent-globe.ts`, `src/executor/run.ts`, and `src/demo/chat.ts` are unreachable
 *     from `src/server.ts` via static imports (and heavy JSON assets stay unreachable from
 *     `src/executor/run.ts` until called).
 *  2. Rendering `/` and `/docs` via `src/site.ts` uses build-generated `CATALOG_COUNTS`
 *     and never populates the runtime catalog cache.
 */
import * as esbuild from "esbuild";
import { beforeAll, describe, expect, it } from "vitest";
import { getCachedCatalog } from "../src/catalog/load";
import { docsPage, getDocCatalogCounts, landingPage } from "../src/site";

function staticReachableFrom(inputs: esbuild.Metafile["inputs"], entry: string): Set<string> {
  const visited = new Set<string>();
  const visit = (mod: string) => {
    if (visited.has(mod)) return;
    visited.add(mod);
    for (const imp of inputs[mod]?.imports ?? []) {
      if (imp.kind === "import-statement" && inputs[imp.path]) visit(imp.path);
    }
  };
  visit(entry);
  return visited;
}

describe("cold-boot static import graph and lazy site counts", () => {
  let metafile: esbuild.Metafile;

  beforeAll(async () => {
    const built = await esbuild.build({
      entryPoints: ["src/server.ts"],
      bundle: true,
      loader: { ".json.txt": "text" },
      format: "esm",
      write: false,
      metafile: true,
      external: ["cloudflare:*", "node:*"],
      logLevel: "silent"
    });
    metafile = built.metafile;
  });

  it("keeps heavy catalog, site, playground, spec, and anchor modules out of the cold-boot static graph", () => {
    const inputs = metafile.inputs;
    const deferredFromColdBoot = [
      "worker-text/manifest.json.txt",
      "src/site.ts",
      "src/demo/page.ts",
      "worker-text/super-spec.json.txt",
      "worker-text/stellar-docs-anchors.json.txt",
      "src/consent-globe.ts",
      "src/executor/run.ts",
      "src/demo/chat.ts"
    ];

    for (const source of ["catalog/manifest.json", "specs/super-spec.json", "src/adapters/stellar-docs-anchors.json"]) {
      expect(inputs).not.toHaveProperty(source);
    }

    // Positive control: every checked module still exists in the bundle (guards against silent path renames).
    for (const mod of deferredFromColdBoot) {
      expect(inputs, `expected ${mod} in bundle inputs`).toHaveProperty(mod);
    }

    const fromServer = staticReachableFrom(inputs, "src/server.ts");
    for (const mod of deferredFromColdBoot) {
      expect(fromServer.has(mod), `${mod} must not be statically reachable from src/server.ts`).toBe(false);
    }

    // Heavy JSON payloads also stay dynamically deferred from execute startup until actually called.
    const fromRun = staticReachableFrom(inputs, "src/executor/run.ts");
    for (const mod of [
      "worker-text/manifest.json.txt",
      "worker-text/super-spec.json.txt",
      "worker-text/stellar-docs-anchors.json.txt"
    ]) {
      expect(fromRun.has(mod), `${mod} must not be statically reachable from src/executor/run.ts`).toBe(false);
    }
  });

  it("serves static counts and renders landing and docs pages without initializing the runtime catalog", () => {
    const counts = getDocCatalogCounts();
    expect(Object.keys(counts).sort()).toEqual(["operations", "sections", "skills"]);
    for (const value of Object.values(counts)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }

    const landing = landingPage();
    const docs = docsPage();
    expect(landing).toContain("Stellar Raven");
    expect(docs).toContain("Stellar Raven documentation");
    expect(getCachedCatalog()).toBeUndefined();
  });
});
