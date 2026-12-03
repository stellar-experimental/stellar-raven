import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadManifest, type Catalog } from "../src/catalog/search.ts";
import { ARGUMENT_ALIASES, applyArgumentAliases } from "../src/policy/argument-aliases.ts";
import { guard } from "../src/policy/guard.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalog: Catalog = loadManifest(JSON.parse(readFileSync(join(ROOT, "catalog/manifest.json"), "utf8")));
const entry = (id: string) => {
  const found = catalog.entries.find((e) => e.id === id);
  if (!found) throw new Error(`missing ${id}`);
  return found;
};

describe("documented argument aliases", () => {
  it("pins the exact manifest operation and parameter set for comma-form arrays", () => {
    const matched: string[][] = [];
    for (const operation of catalog.entries.filter((item) => item.kind === "operation")) {
      const properties = operation.inputSchema?.properties as Record<string, { type?: string }> | undefined;
      for (const [parameter, schema] of Object.entries(properties ?? {})) {
        if (schema.type !== "array") continue;
        const args = { [parameter]: "first, second" };
        const normalized = applyArgumentAliases(operation, args) as Record<string, unknown>;
        if (Array.isArray(normalized[parameter])) matched.push([operation.id, parameter]);
      }
    }
    expect(matched.sort()).toEqual([
      ["scout.compareHackathons", "slugs"],
      ["scout.getLeaderboard", "type"],
      ["scout.searchResearch", "sources"]
    ]);
  });

  it.each(["", " \t\n ", " , , "])("leaves an empty list string %j for validation", (value) => {
    for (const [id, parameter, rest] of [
      ["scout.searchResearch", "sources", { q: "base reserve" }],
      ["scout.getLeaderboard", "type", {}],
      ["scout.compareHackathons", "slugs", {}]
    ] as const) {
      const args = { ...rest, [parameter]: value };
      const normalized = applyArgumentAliases(entry(id), args);
      expect(normalized).toBe(args);
      expect(guard(entry(id), normalized)).toMatchObject({
        ok: false,
        error: { details: [{ path: parameter, message: "expected array, got string" }] }
      });
    }
    const aliasArgs = { q: "base reserve", source: value };
    expect(applyArgumentAliases(entry("scout.searchResearch"), aliasArgs)).toBe(aliasArgs);
    expect(guard(entry("scout.searchResearch"), aliasArgs)).not.toBeNull();
  });

  it("every alias names a manifest operation with the scalar and the array parameter", () => {
    for (const [id, aliases] of Object.entries(ARGUMENT_ALIASES)) {
      const schema = entry(id).inputSchema as { properties?: Record<string, { type?: string; items?: { enum?: unknown[] }; enum?: unknown[] }> };
      for (const alias of aliases) {
        expect(schema.properties?.[alias.from], `${id}.${alias.from}`).toBeDefined();
        expect(schema.properties?.[alias.to]?.type, `${id}.${alias.to}`).toBe("array");
        // The array accepts the same values the scalar does, so a split scalar validates.
        expect(schema.properties?.[alias.to]?.items?.enum).toEqual(schema.properties?.[alias.from]?.enum);
      }
    }
  });

  it("splits a comma-joined source into sources and passes validation", () => {
    const out = applyArgumentAliases(entry("scout.searchResearch"), { q: "base reserve", source: "cap, sep", perSource: 2 });
    expect(out).toEqual({ q: "base reserve", sources: ["cap", "sep"], perSource: 2 });
    expect(guard(entry("scout.searchResearch"), out)).toBeNull();
  });

  it("leaves a single source, an explicit sources array, and other operations alone", () => {
    const single = { q: "base reserve", source: "cap" };
    expect(applyArgumentAliases(entry("scout.searchResearch"), single)).toBe(single);
    const both = { q: "base reserve", source: "cap,sep", sources: ["dev-docs"] };
    expect(applyArgumentAliases(entry("scout.searchResearch"), both)).toBe(both);
    expect(guard(entry("scout.searchResearch"), both)).not.toBeNull();
    const other = { query: "a,b" };
    expect(applyArgumentAliases(entry("lumenloop.projects_search"), other)).toBe(other);
    expect(applyArgumentAliases(entry("scout.searchResearch"), undefined)).toBeUndefined();
  });

  it("still rejects the comma form without the alias", () => {
    expect(guard(entry("scout.searchResearch"), { q: "base reserve", source: "cap,sep" })).not.toBeNull();
  });

  it.each([
    ["cap", ["cap"]],
    ["cap,sep,dev-docs", ["cap", "sep", "dev-docs"]],
    [" , cap , , sep, ", ["cap", "sep"]]
  ])("splits documented sources %s before validation", (sources, expected) => {
    const args = { q: "base reserve", sources };
    const out = applyArgumentAliases(entry("scout.searchResearch"), args);
    expect(out).toEqual({ q: "base reserve", sources: expected });
    expect(args.sources).toBe(sources);
    expect(guard(entry("scout.searchResearch"), out)).toBeNull();
  });

  it("keeps unknown array values subject to the guard", () => {
    const out = applyArgumentAliases(entry("scout.searchResearch"), { q: "base reserve", sources: "cap,unknown" });
    expect(out).toEqual({ q: "base reserve", sources: ["cap", "unknown"] });
    expect(guard(entry("scout.searchResearch"), out)).toMatchObject({
      ok: false, error: { details: [{ path: "sources[1]" }] }
    });
  });

  it("uses declared array types and comma forms across operations", () => {
    expect(applyArgumentAliases(entry("scout.compareHackathons"), { slugs: "a, b" }))
      .toEqual({ slugs: ["a", "b"] });
    expect(applyArgumentAliases(entry("scout.getLeaderboard"), { type: "DEX,Lending" }))
      .toEqual({ type: ["DEX", "Lending"] });
    const undocumented = { sources: "a,b" };
    expect(applyArgumentAliases(entry("lumenloop.documents_search"), undocumented)).toBe(undocumented);
    expect(guard(entry("lumenloop.documents_search"), undocumented)).not.toBeNull();
  });
});

describe("canonical integer-string coercion for numeric parameters", () => {
  // Synthetic number-typed entry to keep `type: "number"` branch coverage alongside real NG integer schemas.
  const numberParamEntry: ReturnType<typeof entry> = {
    ...entry("lumenloop.projects_search"),
    id: "lumenloop.synthetic_number_param",
    inputSchema: {
      type: "object",
      properties: { id: { type: "number" } },
      additionalProperties: false
    }
  };

  it.each([
    ["number parameter positive id", numberParamEntry, { id: "12345" }, { id: 12345 }],
    ["number parameter zero", numberParamEntry, { id: "0" }, { id: 0 }],
    ["number parameter negative integer", numberParamEntry, { id: "-5" }, { id: -5 }],
    ["number parameter 15-digit integer", numberParamEntry, { id: "999999999999999" }, { id: 999999999999999 }],
    ["NG integer parameter positive limit", entry("lumenloop.projects_search"), { query: "soroban", limit: "5" }, { query: "soroban", limit: 5 }],
    ["NG integer parameter 15-digit fundingRound", entry("lumenloop.projects_search"), { fundingRound: "999999999999999" }, { fundingRound: 999999999999999 }],
    ["NG integer parameter zero round", entry("lumenloop.funding_search"), { round: "0" }, { round: 0 }],
    ["integer parameter positive", entry("scout.getAwardRoundCoverage"), { round: "44" }, { round: 44 }],
    ["integer parameter zero within bounds", entry("scout.getBuilders"), { offset: "0" }, { offset: 0 }],
    ["integer parameter bounded search limit", entry("stellarDocs.search_docs"), { query: "soroban", hitsPerPage: "10" }, { query: "soroban", hitsPerPage: 10 }]
  ])("coerces %s and passes guard", (_label, targetEntry, args, expected) => {
    const out = applyArgumentAliases(targetEntry, args);
    expect(out).toEqual(expected);
    expect(guard(targetEntry, out)).toBeNull();
  });

  it("preserves exact Number(value) conversion for signed zero", () => {
    const out = applyArgumentAliases(numberParamEntry, { id: "-0" }) as { id: number };
    expect(Object.is(out.id, -0)).toBe(true);
    expect(guard(numberParamEntry, out)).toBeNull();
    const ngOut = applyArgumentAliases(entry("lumenloop.funding_search"), { round: "-0" }) as { round: number };
    expect(Object.is(ngOut.round, -0)).toBe(true);
    expect(guard(entry("lumenloop.funding_search"), ngOut)).toBeNull();
  });

  it("preserves exact object identity when numeric arguments are already numbers", () => {
    const numArgs = { id: 12345 };
    expect(applyArgumentAliases(numberParamEntry, numArgs)).toBe(numArgs);
    const ngArgs = { query: "soroban", limit: 5 };
    expect(applyArgumentAliases(entry("lumenloop.projects_search"), ngArgs)).toBe(ngArgs);
    const intArgs = { round: 44 };
    expect(applyArgumentAliases(entry("scout.getAwardRoundCoverage"), intArgs)).toBe(intArgs);
  });

  it.each(["abc", "05", "-05", "1e3", " 5", "5 ", "", "12.3", "+5", "1234567890123456", "-1234567890123456"])(
    "leaves non-canonical numeric string %j unchanged for validation",
    (raw) => {
      const numberArgs = { id: raw };
      const numberOut = applyArgumentAliases(numberParamEntry, numberArgs);
      expect(numberOut).toBe(numberArgs);
      expect(guard(numberParamEntry, numberOut)).toMatchObject({
        ok: false,
        error: { details: [{ path: "id", message: "expected number, got string" }] }
      });

      const ngIntArgs = { limit: raw };
      const ngIntOut = applyArgumentAliases(entry("lumenloop.projects_search"), ngIntArgs);
      expect(ngIntOut).toBe(ngIntArgs);
      expect(guard(entry("lumenloop.projects_search"), ngIntOut)).toMatchObject({
        ok: false,
        error: { details: [{ path: "limit", message: "expected integer, got string" }] }
      });

      const intArgs = { round: raw };
      const intOut = applyArgumentAliases(entry("scout.getAwardRoundCoverage"), intArgs);
      expect(intOut).toBe(intArgs);
      expect(guard(entry("scout.getAwardRoundCoverage"), intOut)).toMatchObject({
        ok: false,
        error: { details: [{ path: "round", message: "expected integer, got string" }] }
      });
    }
  );

  it("still enforces minimum and maximum bounds after integer-string coercion", () => {
    const belowMin = applyArgumentAliases(entry("scout.getAwardRoundCoverage"), { round: "0" });
    expect(belowMin).toEqual({ round: 0 });
    expect(guard(entry("scout.getAwardRoundCoverage"), belowMin)).toMatchObject({
      ok: false,
      error: { details: [{ path: "round", message: "must be >= 1" }] }
    });

    const negativeBelowMin = applyArgumentAliases(entry("scout.getBuilders"), { offset: "-1" });
    expect(negativeBelowMin).toEqual({ offset: -1 });
    expect(guard(entry("scout.getBuilders"), negativeBelowMin)).toMatchObject({
      ok: false,
      error: { details: [{ path: "offset", message: "must be >= 0" }] }
    });

    const aboveMax = applyArgumentAliases(entry("stellarDocs.search_docs"), { query: "soroban", hitsPerPage: "21" });
    expect(aboveMax).toEqual({ query: "soroban", hitsPerPage: 21 });
    expect(guard(entry("stellarDocs.search_docs"), aboveMax)).toMatchObject({
      ok: false,
      error: { details: [{ path: "hitsPerPage", message: "must be <= 20" }] }
    });
  });
});

describe("leading-slash and exact-origin path normalization", () => {
  it("pins the exact manifest operation and parameter set for ^/ siteOrigin path normalization", () => {
    const matched: string[][] = [];
    for (const operation of catalog.entries.filter((item) => item.kind === "operation")) {
      const properties = operation.inputSchema?.properties as Record<string, { type?: string; pattern?: string }> | undefined;
      const siteOrigin = (operation.transport as { siteOrigin?: unknown } | null)?.siteOrigin;
      if (typeof siteOrigin !== "string" || siteOrigin.length === 0) continue;
      for (const [parameter, schema] of Object.entries(properties ?? {})) {
        if (schema.type === "string" && typeof schema.pattern === "string" && schema.pattern.startsWith("^/")) {
          matched.push([operation.id, parameter]);
        }
      }
    }
    expect(matched.sort()).toEqual([["stellarDocs.get_doc_page", "path"]]);
  });

  it.each([
    ["slash-less docs path", "docs/build/smart-contracts/overview", "/docs/build/smart-contracts/overview"],
    ["slash-less meetings path", "meetings/2025/protocol-meeting", "/meetings/2025/protocol-meeting"],
    ["exact siteOrigin docs URL", "https://developers.stellar.org/docs/build/smart-contracts", "/docs/build/smart-contracts"],
    ["exact siteOrigin meetings URL", "https://developers.stellar.org/meetings/2025/protocol-meeting", "/meetings/2025/protocol-meeting"],
    ["slash-less docs path with query and fragment", "docs/build/guide?tab=ts#intro", "/docs/build/guide?tab=ts#intro"],
    ["exact siteOrigin docs URL with fragment", "https://developers.stellar.org/docs/build/guide#intro", "/docs/build/guide#intro"],
    ["exact siteOrigin docs URL with query and fragment", "https://developers.stellar.org/docs/build/guide?tab=ts#step-1", "/docs/build/guide?tab=ts#step-1"],
    ["slash-less docs path with trailing slash on nested page", "docs/build/guide/", "/docs/build/guide/"],
    ["slash-less docs path with markdown extension", "docs/build/guide.md", "/docs/build/guide.md"],
    ["slash-less docs path with ordinary period in segment", "docs/sdk/v1.2", "/docs/sdk/v1.2"],
    ["slash-less docs path with encoded period inside segment", "docs/sdk/v1%2E2", "/docs/sdk/v1%2E2"],
    ["exact siteOrigin docs URL with encoded period inside segment", "https://developers.stellar.org/docs/sdk/v1%2E2", "/docs/sdk/v1%2E2"],
    ["slash-less docs path with valid literal percent", "docs/sdk/100%25", "/docs/sdk/100%25"],
    ["exact siteOrigin docs URL with valid literal percent", "https://developers.stellar.org/docs/sdk/100%25", "/docs/sdk/100%25"],
    ["slash-less docs path with uppercase .MD segment", "docs/.MD", "/docs/.MD"],
    ["slash-less docs path with double .md extension", "docs/.md.md", "/docs/.md.md"]
  ])("normalizes %s and passes guard", (_label, input, expected) => {
    const args = { path: input };
    const out = applyArgumentAliases(entry("stellarDocs.get_doc_page"), args);
    expect(out).toEqual({ path: expected });
    expect(args.path).toBe(input);
    expect(guard(entry("stellarDocs.get_doc_page"), out)).toBeNull();
  });

  it("preserves object identity for already-normalized paths", () => {
    const args = { path: "/docs/build/smart-contracts" };
    expect(applyArgumentAliases(entry("stellarDocs.get_doc_page"), args)).toBe(args);
    expect(guard(entry("stellarDocs.get_doc_page"), args)).toBeNull();
  });

  it.each([
    "https://evil.example/docs/build/smart-contracts",
    "https://developers.stellar.org.evil.example/docs/build/smart-contracts",
    "http://developers.stellar.org/docs/build/smart-contracts",
    "https://developers.stellar.org/api/v1/search",
    "https://developers.stellar.org//evil.example/docs/build/smart-contracts",
    "api/v1/search",
    "/api/v1/search",
    "//evil.example/docs/build/smart-contracts",
    "docs/../api",
    "https://developers.stellar.org/docs/../api",
    "docs/../docs/guide",
    "docs/./guide",
    "docs/%2e%2e/api",
    "https://developers.stellar.org/docs/%2E%2E/api",
    "docs/%252e%252e/api",
    "docs\\..\\api",
    "https://developers.stellar.org/docs\\..\\api",
    "docs/build\nfoo",
    "docs/build\tfoo",
    "docs/build\rfoo",
    "docs/build\u0000foo",
    "docs/build\u007ffoo",
    "docs/build%0afoo",
    "docs/build%7ffoo",
    "docs/build%2f..%2fapi",
    "docs/build%5c..%5capi",
    "docs/",
    "https://developers.stellar.org/docs/",
    "docs/?tab=ts#top",
    "docs/..md",
    "https://developers.stellar.org/docs/..md",
    "docs/build/..md",
    "docs/build/...md",
    "docs/build/%2e.md",
    "docs/build/%252e%252e.md",
    "docs/sdk/100%25/%252e%252emd",
    "docs/sdk/100%25/%252f",
    "docs/sdk/100%25/%255c",
    "docs/sdk/100%25/%2500",
    "docs/sdk/100%25/%251f",
    "docs/sdk/100%25/%257f",
    "docs/.md",
    "docs/.mdx",
    "https://developers.stellar.org/docs/.md",
    "docs/%ZZ",
    "docs/build/guide%ZZ",
    ""
  ])("leaves invalid, traversal, or foreign-origin path %j untouched so guard refuses it", (raw) => {
    const args = { path: raw };
    const out = applyArgumentAliases(entry("stellarDocs.get_doc_page"), args);
    expect(out).toBe(args);
    expect(guard(entry("stellarDocs.get_doc_page"), out)).toMatchObject({
      ok: false,
      error: { details: [{ path: "path" }] }
    });
  });

  it("leaves stellarOrg.get_page untouched (no ^/ pattern or siteOrigin)", () => {
    for (const raw of ["https://stellar.org/foundation/strategy", "foundation/strategy"]) {
      const args = { path: raw };
      expect(applyArgumentAliases(entry("stellarOrg.get_page"), args)).toBe(args);
    }
  });
});

describe("documented argument aliases reach the wire", () => {
  it("sends the split sources array as the upstream comma-joined query parameter", async () => {
    const { buildOpsFns } = await import("../src/executor/providers.ts");
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      urls.push(String(input instanceof Request ? input.url : input));
      return new Response(JSON.stringify({ meta: { counts: { returned: 0 } }, results: [] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    const ops = buildOpsFns(catalog, {}, { fetchImpl });
    const searchResearch = ops.scout?.searchResearch;
    if (!searchResearch) throw new Error("scout.searchResearch closure missing");
    const result = await searchResearch({ q: "base reserve", source: "cap,sep", perSource: 2 });
    expect(result.ok).toBe(true);
    expect(urls).toHaveLength(1);
    const url = new URL(urls[0] ?? "");
    expect(url.searchParams.get("sources")).toBe("cap,sep");
    expect(url.searchParams.get("source")).toBeNull();
    expect(url.searchParams.get("perSource")).toBe("2");
  });

  it("sends coerced numeric ids and normalized docs paths on the wire while stellarOrg.get_page still refuses full URLs", async () => {
    const { buildOpsFns } = await import("../src/executor/providers.ts");
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, body });
      if (new URL(url).hostname === "api.mintlify.com") {
        return Response.json({ path: "docs/build/smart-contracts", content: "# Smart Contracts\nBody" });
      }
      return Response.json({ success: true, data: { items: [], total: 0 } });
    };
    const ops = buildOpsFns(
      catalog,
      { LUMENLOOP_API_KEY: "test-key", MINTLIFY_ASSISTANT_API_KEY: "test-key" },
      { fetchImpl }
    );

    const search = await ops.lumenloop!.projects_search!({ query: "soroban", limit: "5" });
    expect(search.ok).toBe(true);
    expect(calls[0]?.body).toEqual({ query: "soroban", limit: 5 });

    const slashless = await ops.stellarDocs!.get_doc_page!({ path: "docs/build/smart-contracts" });
    expect(slashless.ok).toBe(true);
    expect(calls[1]?.body).toEqual({ path: "docs/build/smart-contracts" });

    const exactOrigin = await ops.stellarDocs!.get_doc_page!({
      path: "https://developers.stellar.org/docs/build/smart-contracts"
    });
    expect(exactOrigin.ok).toBe(true);
    expect(calls[2]?.body).toEqual({ path: "docs/build/smart-contracts" });

    const orgRefused = await ops.stellarOrg!.get_page!({ path: "https://stellar.org/foundation/strategy" });
    expect(orgRefused).toMatchObject({ ok: false, error: { service: "stellarOrg", kind: "error" } });
    expect(calls).toHaveLength(3);
  });
});
