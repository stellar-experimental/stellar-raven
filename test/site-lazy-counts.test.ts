/**
 * Pins static catalog count loading in src/site.ts: landing, docs, auth, and health routes
 * must render catalog counts from the build-generated `CATALOG_COUNTS` without ever
 * instantiating or Zod-validating `catalog/manifest.json`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const catalogReads = vi.fn();

vi.mock("../src/catalog/load", async () => {
  const actual =
    await vi.importActual<typeof import("../src/catalog/load")>("../src/catalog/load");
  return {
    ...actual,
    getCatalog: () => {
      catalogReads();
      return actual.getCatalog();
    }
  };
});

describe("docs catalog counts never load the runtime catalog", () => {
  beforeEach(() => {
    vi.resetModules();
    catalogReads.mockClear();
  });

  it("serves static counts without calling getCatalog", async () => {
    const { getDocCatalogCounts } = await import("../src/site");
    expect(catalogReads).not.toHaveBeenCalled();

    const first = getDocCatalogCounts();
    const second = getDocCatalogCounts();
    expect(catalogReads).not.toHaveBeenCalled();
    expect(second).toEqual(first);
  });

  it("keeps the counts shape the pages read", async () => {
    const { getDocCatalogCounts } = await import("../src/site");
    const counts = getDocCatalogCounts();

    expect(Object.keys(counts).sort()).toEqual(["operations", "sections", "skills"]);
    for (const value of Object.values(counts)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });

  it("renders landing and docs pages without reading the catalog", async () => {
    const { docsPage, landingPage } = await import("../src/site");
    docsPage();
    landingPage();
    docsPage();

    expect(catalogReads).not.toHaveBeenCalled();
  });
});
