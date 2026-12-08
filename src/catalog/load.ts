/** Lazily validate and cache the bundled `catalog/manifest.json` per isolate (no `cloudflare:workers` import; loads in Worker and Vitest bundlers). */
import manifestJson from "../../catalog/manifest.json";
import { loadManifest, type Catalog } from "./search.ts";
import { getCachedCatalog, setCachedCatalog } from "./cache.ts";

export function getCatalog(): Catalog {
  return getCachedCatalog() ?? setCachedCatalog(loadManifest(manifestJson));
}
