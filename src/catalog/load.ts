/**
 * Lazily import, validate, and cache `catalog/manifest.json` per isolate
 * (plain Node + Workers; no `cloudflare:workers` import). Dynamic `import()`
 * keeps the ~920 KB catalog out of cold-boot evaluation on routes that never
 * read the catalog.
 */
import { loadManifest, type Catalog } from "./search.ts";

let cached: Catalog | undefined;

export function getCachedCatalog(): Catalog | undefined {
  return cached;
}

export async function loadCatalog(): Promise<Catalog> {
  if (cached) return cached;
  const { default: manifestJson } = await import("../../catalog/manifest.json");
  return (cached ??= loadManifest(manifestJson));
}
