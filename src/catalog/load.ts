/**
 * Parse and validate the compact manifest Text module once per isolate.
 * Keep both import and parse off the cold path for routes that never read it.
 */
import { loadManifest, type Catalog } from "./search.ts";

let cached: Catalog | undefined;

export function getCachedCatalog(): Catalog | undefined {
  return cached;
}

export async function loadCatalog(): Promise<Catalog> {
  if (cached) return cached;
  const { default: manifestJson } = await import("../../worker-text/manifest.json.txt");
  return (cached ??= loadManifest(JSON.parse(manifestJson)));
}
