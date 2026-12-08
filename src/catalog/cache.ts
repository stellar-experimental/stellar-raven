/** Shared per-isolate catalog cache (no `manifest.json` import, so cold boot stays lazy). */
import type { Catalog } from "./search.ts";

let cached: Catalog | undefined;

export function getCachedCatalog(): Catalog | undefined {
  return cached;
}

export function setCachedCatalog(catalog: Catalog): Catalog {
  cached = catalog;
  return catalog;
}
