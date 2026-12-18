import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import manifest from "../worker-text/manifest.json.txt";
import spec from "../worker-text/super-spec.json.txt";
import anchors from "../worker-text/stellar-docs-anchors.json.txt";

it.each([
  ["catalog/manifest.json", manifest],
  ["specs/super-spec.json", spec],
  ["src/adapters/stellar-docs-anchors.json", anchors]
])("transports %s as compact, lossless JSON", (source, text) => {
  const canonical = JSON.parse(readFileSync(source, "utf8"));
  expect(text).toBe(JSON.stringify(canonical));
  expect(JSON.parse(text)).toStrictEqual(canonical);
});

it.each(["{", "{}"])("never caches a malformed or invalid manifest (%s)", async (text) => {
  vi.doMock("../worker-text/manifest.json.txt", () => ({ default: text }));
  try {
    const { loadCatalog, getCachedCatalog } = await import("../src/catalog/load.ts");
    await expect(loadCatalog()).rejects.toThrow(text === "{" ? SyntaxError : /invalid_type/);
    expect(getCachedCatalog()).toBeUndefined();
  } finally {
    vi.doUnmock("../worker-text/manifest.json.txt");
    vi.resetModules();
  }
});

it("parses the anchor index only on first lookup", async () => {
  const parse = vi.spyOn(JSON, "parse");
  try {
    const { sectionAnchor } = await import("../src/adapters/stellar-docs.ts");
    const parses = () => parse.mock.calls.filter(([text]) => text === anchors).length;
    expect(parses()).toBe(0);
    const lookup = () => sectionAnchor("/docs/learn/glossary", "Application (app)");
    expect(await Promise.all([lookup(), lookup()])).toEqual(["app", "app"]);
    expect(await lookup()).toBe("app");
    expect(parses()).toBe(1);
  } finally {
    parse.mockRestore();
  }
});
