/**
 * Async lazy loader for the bundled `catalog/manifest.json` (used by Worker request handlers
 * so cold boots for `/health`, `/`, `/docs`, OAuth rejects, and `/mcp` `initialize`/`tools/list`
 * never construct or validate the 920 KB catalog object literal). Shares the isolate cache with
 * `src/catalog/load.ts` so a mixed isolate never validates twice.
 */
import { loadManifest, type Catalog } from "./search.ts";
import { getCachedCatalog, setCachedCatalog } from "./cache.ts";

export async function loadCatalog(): Promise<Catalog> {
  const existing = getCachedCatalog();
  if (existing) return existing;
  const { default: manifestJson } = await import("../../catalog/manifest.json");
  return getCachedCatalog() ?? setCachedCatalog(loadManifest(manifestJson));
}
