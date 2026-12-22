/** Sandbox provider tests in Node; isolate execution is covered by test/smoke/executor.test.ts. */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  describeOutputSchema,
  loadManifest,
  renderSignature,
  type Catalog,
  type CatalogEntry
} from "../src/catalog/search.ts";
import {
  asOfSignal,
  buildSandbox,
  buildCodemodeProvider,
  createDetailLogBudget,
  exactRowsOf,
  hasServiceData,
  resultCaveat,
  SANDBOX_DETAIL_LOG_CAP,
  type OpLedgerCall
} from "../src/executor/providers.ts";
import type { FetchLike } from "../src/adapters/types.ts";
import { MemoryR2Bucket } from "./helpers/memory-r2.ts";
import { lazyPinnedSkillSource as skillSource } from "./helpers/skill-source.ts";
import type { SkillSource } from "../src/skills/source.ts";
import type { SkillReadResult } from "../src/skills/store.ts";
import {
  put as putArtifact,
  type ArtifactPutInput
} from "../src/artifacts/store.ts";
import { jsonSchemaToType } from "../src/catalog/vendor/json-schema-types.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalog: Catalog = loadManifest(
  JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8"))
);
// Skill bodies come from the pinned upstream commit, not a vendored copy — the
// providers only ever see a SkillSource (test/helpers/skill-source.ts).

const env = {
  LUMENLOOP_API_KEY: "test-key-not-real-1234",
  MINTLIFY_ASSISTANT_API_KEY: "test-key-not-real-5678"
};

function artifactInput(overrides: Partial<ArtifactPutInput> = {}): ArtifactPutInput {
  return {
    body: JSON.stringify({ rows: [{ id: 1, value: "full" }] }),
    mime: "application/json",
    capTokens: 6000,
    originalChars: 34,
    opLedger: [{ op: "scout.getProject", status: "ok", ms: 12 }],
    catalogGeneratedAt: catalog.generatedAt,
    now: new Date(),
    ...overrides
  };
}

type Sandbox = ReturnType<typeof buildSandbox>;
function fnsOf(providers: Sandbox, name: string) {
  const p = providers.find((x) => x.name === name);
  if (!p) throw new Error(`missing provider ${name}`);
  return p.fns;
}

describe("host structural service evidence", () => {
  it("keeps soft-empty outcomes distinct from failures without adding a reason", async () => {
    const calls: OpLedgerCall[] = [];
    const providers = buildSandbox(catalog, skillSource, env, {
      fetchImpl: async () => Response.json({ error: "unknown project timed out" }, { status: 404 }),
      onOpCall: (call) => calls.push(call)
    });
    const result = await fnsOf(providers, "scout").getHackathon!({ slug: "unknown" });
    expect(result).toMatchObject({ ok: false, error: { kind: "soft-empty", status: 404 } });
    expect(calls[0]).toMatchObject({ outcome: "soft-empty", reason: undefined });
  });

  it("keeps arbitrary argument keys and upstream messages out of failure reasons", async () => {
    const calls: OpLedgerCall[] = [];
    const fetchImpl: FetchLike = async () => Response.json({
      error: "private upstream body https://example.test/?key=test-key-not-real-1234",
      code: "test-key-not-real-1234"
    }, { status: 500 });
    const providers = buildSandbox(catalog, skillSource, env, { fetchImpl, onOpCall: (call) => calls.push(call) });
    await fnsOf(providers, "lumenloop").documents_get!({
      document: "doc-123",
      "https://example.test/?key=test-key-not-real-1234": "private value"
    });
    await fnsOf(providers, "scout").searchResearch!({ q: "base reserve" });
    expect(calls.map((call) => call.reason)).toEqual(["invalid-args: arguments", "http-500"]);
  });

  it("emits bounded reason on op log events only for guard refusals, never caller values, successes, or upstream failures", async () => {
    const opEvents: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "op") opEvents.push(parsed);
      } catch {
        // non-telemetry log line
      }
    });
    try {
      const fetchImpl: FetchLike = async (url) => {
        const parsed = new URL(String(url));
        if (parsed.pathname.includes("hackathons/missing")) {
          return Response.json({ error: "not found" }, { status: 404 });
        }
        if (parsed.pathname.includes("research")) {
          return Response.json({ error: "upstream boom" }, { status: 500 });
        }
        return Response.json({ success: true, data: { items: [{ slug: "soroswap" }], total: 1 } });
      };
      const providers = buildSandbox(catalog, skillSource, env, { fetchImpl });

      // 1. Guard refusal with declared parameter issue (bad type)
      await fnsOf(providers, "lumenloop").projects_search!({ limit: "secret-caller-value" });
      // 2. Guard refusal with unknown key (must never leak unknown key or value)
      await fnsOf(providers, "lumenloop").projects_search!({
        query: "soroban",
        "unknown-secret-key": "private-value"
      });
      // 3. Successful call (must NOT emit reason)
      await fnsOf(providers, "lumenloop").projects_search!({ query: "soroban", limit: "5" });
      // 4. Upstream HTTP 500 error (must NOT emit reason)
      await fnsOf(providers, "scout").searchResearch!({ q: "base reserve" });
      // 5. Upstream soft-empty 404 (must NOT emit reason)
      await fnsOf(providers, "scout").getHackathon!({ slug: "missing" });
    } finally {
      spy.mockRestore();
    }

    expect(opEvents).toHaveLength(5);
    expect(opEvents[0]).toMatchObject({
      evt: "op",
      id: "lumenloop.projects_search",
      outcome: "error",
      reason: "invalid-args: limit",
      attempts: 0,
      finalStatus: "none"
    });
    expect(JSON.stringify(opEvents[0])).not.toContain("secret-caller-value");

    expect(opEvents[1]).toMatchObject({
      evt: "op",
      id: "lumenloop.projects_search",
      outcome: "error",
      reason: "invalid-args: arguments",
      attempts: 0,
      finalStatus: "none"
    });
    expect(JSON.stringify(opEvents[1])).not.toContain("unknown-secret-key");
    expect(JSON.stringify(opEvents[1])).not.toContain("private-value");

    expect(opEvents[2]).toMatchObject({ evt: "op", id: "lumenloop.projects_search", outcome: "ok" });
    expect(opEvents[2]).not.toHaveProperty("reason");

    expect(opEvents[3]).toMatchObject({ evt: "op", id: "scout.searchResearch", outcome: "error", finalStatus: "500" });
    expect(opEvents[3]).not.toHaveProperty("reason");

    expect(opEvents[4]).toMatchObject({ evt: "op", id: "scout.getHackathon", outcome: "soft-empty", finalStatus: "404" });
    expect(opEvents[4]).not.toHaveProperty("reason");
  });

  it("refuses traversal path aliases at the guard with zero fetches and emits bounded reason on op", async () => {
    const opEvents: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "op") opEvents.push(parsed);
      } catch {
        // non-telemetry log line
      }
    });
    const fetchMock = vi.fn<FetchLike>();
    try {
      const providers = buildSandbox(catalog, skillSource, env, { fetchImpl: fetchMock });
      const slashless = await fnsOf(providers, "stellarDocs").get_doc_page!({ path: "docs/../api" });
      const encodedOrigin = await fnsOf(providers, "stellarDocs").get_doc_page!({
        path: "https://developers.stellar.org/docs/%2e%2e/api"
      });
      expect(slashless).toMatchObject({
        ok: false,
        error: { service: "stellarDocs", kind: "error", details: [{ path: "path" }] }
      });
      expect(encodedOrigin).toMatchObject({
        ok: false,
        error: { service: "stellarDocs", kind: "error", details: [{ path: "path" }] }
      });
    } finally {
      spy.mockRestore();
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(opEvents).toHaveLength(2);
    for (const event of opEvents) {
      expect(event).toMatchObject({
        evt: "op",
        id: "stellarDocs.get_doc_page",
        outcome: "error",
        reason: "invalid-args: path",
        attempts: 0,
        finalStatus: "none"
      });
      expect(JSON.stringify(event)).not.toContain("/api");
      expect(JSON.stringify(event)).not.toContain("%2e");
    }
  });

  it("refuses canonicalization scope escapes (docs/ and docs/..md) at the guard with zero fetches", async () => {
    const opEvents: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "op") opEvents.push(parsed);
      } catch {
        // non-telemetry log line
      }
    });
    const fetchMock = vi.fn<FetchLike>();
    try {
      const providers = buildSandbox(catalog, skillSource, env, { fetchImpl: fetchMock });
      const dirAlias = await fnsOf(providers, "stellarDocs").get_doc_page!({ path: "docs/" });
      const dotMdAlias = await fnsOf(providers, "stellarDocs").get_doc_page!({ path: "docs/..md" });
      expect(dirAlias).toMatchObject({
        ok: false,
        error: { service: "stellarDocs", kind: "error", details: [{ path: "path" }] }
      });
      expect(dotMdAlias).toMatchObject({
        ok: false,
        error: { service: "stellarDocs", kind: "error", details: [{ path: "path" }] }
      });
    } finally {
      spy.mockRestore();
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(opEvents).toHaveLength(2);
    for (const event of opEvents) {
      expect(event).toMatchObject({
        evt: "op",
        id: "stellarDocs.get_doc_page",
        outcome: "error",
        reason: "invalid-args: path",
        attempts: 0,
        finalStatus: "none"
      });
      expect(JSON.stringify(event)).not.toContain("docs/");
      expect(JSON.stringify(event)).not.toContain("..md");
    }
  });

  it.each([
    ["positive rows", { projects: [{ slug: "soroswap" }], meta: { total: 1 } }, true],
    ["detail data with an empty auxiliary collection", { name: "Reflector", tags: [] }, true],
    ["empty array", [], false],
    ["metadata with empty row containers", { projects: [], repos: [], meta: { total: 0 } }, false],
    [
      "metadata with populated arrays",
      { projects: [], meta: { facets: ["defi"] }, pagination: { pages: [1, 2] } },
      false
    ],
    ["mixed row containers", { projects: [], repos: [{ fullName: "example/repo" }] }, true],
    [
      "bare-code candidate disambiguation envelope",
      {
        edges: null,
        summary: null,
        meta: {
          token: {
            query: "USDC",
            resolvedTokenId: null,
            matchedBy: "code",
            candidates: [{ tokenId: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75", code: "USDC" }]
          }
        }
      },
      true
    ],
    [
      "unknown token with empty candidates and metadata arrays",
      {
        edges: null,
        summary: null,
        meta: {
          token: { query: "ZZZNOPE", resolvedTokenId: null, matchedBy: "code", candidates: [] },
          coverage: ["registry"],
          sources: ["Stellar Index"]
        }
      },
      false
    ],
    [
      "unknown token with null candidates",
      { edges: null, summary: null, meta: { token: { query: "ZZZNOPE", candidates: null } } },
      false
    ]
  ])("classifies %s without changing the service payload", (_label, payload, expected) => {
    expect(hasServiceData(payload)).toBe(expected);
  });

  it("keeps error and soft-empty envelopes out of successful payload evidence", async () => {
    const calls: OpLedgerCall[] = [];
    const providers = buildSandbox(catalog, skillSource, env, {
      fetchImpl: async (url) =>
        Response.json({ error: "unavailable" }, { status: url.includes("hackathons") ? 404 : 503 }),
      onOpCall: (call) => calls.push(call)
    });
    await fnsOf(providers, "scout").searchResearch!({ q: "error" });
    await fnsOf(providers, "scout").getHackathon!({ slug: "unknown" });
    expect(calls.map((call) => call.outcome)).toEqual(["error", "soft-empty"]);
    for (const call of calls) {
      expect(call.hasServiceData).toBeUndefined();
      expect(call.caveat).toBeUndefined();
      expect(call.observedAt).toBeUndefined();
    }
  });

  it("captures only the named source-metadata locations", async () => {
    const calls: OpLedgerCall[] = [];
    const fetchImpl: FetchLike = async () =>
      Response.json({
        rfps: [],
        meta: {
          generatedAt: "2026-08-26T12:00:00Z",
          counts: { returned: 0, total: 14 },
          scfRound: {
            asOf: "2026-08-26",
            currentRound: 40,
            currentPhase: "submission",
            submissionWindow: { closes: "2026-09-01T00:00:00Z", secret: "excluded" }
          },
          arbitrary: { generatedAt: "excluded" }
        },
        rows: [{ asOf: "excluded" }]
      });
    const providers = buildSandbox(catalog, skillSource, env, {
      fetchImpl,
      onOpCall: (call) => calls.push(call)
    });

    await fnsOf(providers, "scout").getRfps!({});

    expect(calls).toHaveLength(1);
    expect(calls[0]?.sourceMetadata).toEqual([
      { path: "data.meta.generatedAt", value: "2026-08-26T12:00:00Z" },
      { path: "data.meta.counts.total", value: 14 },
      { path: "data.meta.scfRound.asOf", value: "2026-08-26" },
      { path: "data.meta.scfRound.currentRound", value: 40 },
      { path: "data.meta.scfRound.currentPhase", value: "submission" },
      {
        path: "data.meta.scfRound.submissionWindow.closes",
        value: "2026-09-01T00:00:00Z"
      }
    ]);
    expect(JSON.stringify(calls[0]?.sourceMetadata)).not.toContain("excluded");
  });

  it("adds host-derived asOf and caveat signals to ok envelopes and the ledger", async () => {
    const calls: OpLedgerCall[] = [];
    const fetchImpl: FetchLike = async (url) =>
      String(url).includes("/rfps")
        ? Response.json({
            rfps: [],
            meta: { generatedAt: "2026-08-26T12:00:00Z", dataAsOf: "2026-08-25", counts: { total: 0 } }
          })
        : Response.json({ success: true, data: { total: 1, items: [{ slug: "soroswap", match: { via: "words" } }] } });
    const providers = buildSandbox(catalog, skillSource, env, { fetchImpl, onOpCall: (call) => calls.push(call) });

    const empty = await fnsOf(providers, "scout").getRfps!({});
    const exact = await fnsOf(providers, "lumenloop").projects_search!({ query: "soroswap" });

    expect(empty).toMatchObject({
      ok: true,
      caveat: "no-rows",
      asOf: "2026-08-25",
      asOfBasis: "data.meta.dataAsOf"
    });
    expect(exact).toMatchObject({ ok: true, asOfBasis: "observed" });
    expect(exact).not.toHaveProperty("caveat");
    const observed = (exact as { asOf: string }).asOf;
    expect(new Date(observed).toISOString()).toBe(observed);
    expect(calls.map((call) => call.caveat)).toEqual(["no-rows", undefined]);
    expect(calls.every((call) => typeof call.observedAt === "string")).toBe(true);
  });

  it.each([
    ["empty rows on any lane", "scout.getPeople", { people: [] }, undefined, "no-rows"],
    ["research lane rows", "scout.searchResearch", { items: [{ id: 1 }] }, undefined, "unverified-match"],
    [
      "strict keyword project match",
      "scout.searchProjects",
      { projects: [{ slug: "x" }] },
      [{ path: "data.meta.matchMode", value: "strict" }],
      undefined
    ],
    [
      "spelling-corrected project match",
      "scout.searchProjects",
      { projects: [{ slug: "x" }] },
      [{ path: "data.meta.matchMode", value: "corrected" }],
      "unverified-match"
    ],
    ["corpus docs rows", "stellarDocs.search_docs", { hits: [{ url: "https://x" }] }, undefined, undefined],
    [
      "bare-code token integrations candidates",
      "scout.getTokenIntegrations",
      {
        edges: null,
        summary: null,
        meta: { token: { query: "USDC", candidates: [{ tokenId: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75" }] } }
      },
      undefined,
      undefined
    ],
    [
      "unknown token integrations with empty candidates",
      "scout.getTokenIntegrations",
      {
        edges: null,
        summary: null,
        meta: { token: { query: "ZZZNOPE", candidates: [] }, coverage: ["registry"] }
      },
      undefined,
      "no-rows"
    ]
  ] as const)("derives the caveat for %s", (_label, id, data, metadata, expected) => {
    const entry = catalog.entries.find((candidate) => candidate.id === id);
    expect(entry, id).toBeDefined();
    expect(resultCaveat(entry!, data, metadata ? [...metadata] : undefined)).toBe(expected);
  });

  describe("Lumenloop NG evidence", () => {
    const search: CatalogEntry = {
      id: "lumenloop.documents_search", service: "lumenloop", kind: "operation",
      description: "Search documents",
      transport: { type: "http", method: "POST", path: "/v1/tools/documents_search" },
      inputSchema: { type: "object", properties: {} }, outputSchema: null,
      retrievalProfile: { lane: "semantic", emptyScope: "corpus", recoverWith: [] }
    };
    it.each([
      [{ documents: [], total: 0, nextCursor: null, prevCursor: null, counts: { word: 4 },
        empty: { why: "no_match", text: "Try again", next: ["search"] }, parts: [], candidates: [] }, "no-rows"],
      [{ vocabulary: "regions", items: [], total: 0, empty: { why: "no_match" } }, "no-rows"],
      [{ item: null }, "no-rows"],
      [{ document: null }, "no-rows"],
      [{ documents: [], notice: { code: "words_only" } }, "no-rows"],
      [{ parts: [{ text: "section" }] }, undefined],
      [{ candidates: [{ id: "1" }] }, undefined],
      [{ item: { id: "1" } }, undefined],
      [{ documents: [], podcast: { title: "Episodes" }, total: 0 }, "no-rows"],
      [{ documents: [{ id: "1" }], total: 1 }, "unverified-match"],
      [{ documents: [{ match: { via: "words" } }, { match: { via: 4 } }] }, "unverified-match"],
      [{ items: [null, { match: { via: " " } }] }, "unverified-match"],
      [{ items: [{ match: { via: "slug" } }, { match: { via: "exact" } }] }, undefined],
      [{ documents: [{ match: { via: "words" } }] }, undefined],
      [{ documents: [{ match: { via: "words" } }, { match: { via: "meaning" } }] }, "unverified-match"],
      [{ items: [{ match: { via: "like" } }] }, "unverified-match"]
    ] as const)("classifies the returned rows in %j", (data, expected) => {
      expect(resultCaveat(search, data, undefined)).toBe(expected);
    });

    it.each([
      [{ item: null, similar: { items: [{ slug: "approximate" }] } }, "unverified-match"],
      [{ item: null, candidates: [{ slug: "ambiguous" }] }, "unverified-match"],
      [{ candidates: [{ slug: "ambiguous" }] }, "unverified-match"],
      [{ item: { slug: "exact" }, similar: { items: [{ slug: "other" }] } }, undefined]
    ] as const)("classifies project detail and disambiguation in %j", (data, expected) => {
      const entry = catalog.entries.find((candidate) => candidate.id === "lumenloop.projects_get")!;
      expect(resultCaveat(entry, data, undefined)).toBe(expected);
    });

    it("only returns recovery suggestions for operations in this Lumenloop manifest", async () => {
      const allowed = { tool: "documents_search", args: {} };
      const next = [allowed, { tool: "terms_list" }, { tool: "research_request" }, { tool: "toString" }, null];
      const providers = buildSandbox({ ...catalog, entries: [search] }, skillSource, env, {
        fetchImpl: async () => Response.json({ success: true, data: { documents: [], empty: { why: "none", next } } })
      });
      const result = await fnsOf(providers, "lumenloop").documents_search!({});
      expect(result).toMatchObject({ caveat: "no-rows", data: { empty: { why: "none", next: [allowed] } } });
    });

    it("filters and schema-validates Lumenloop error data.next before capping at 3, attaches exposure-checked hint, marks untrustedData, and never logs values", async () => {
      const termsList = catalog.entries.find((e) => e.id === "lumenloop.terms_list")!;
      const calls: OpLedgerCall[] = [];
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        const providers = buildSandbox({ ...catalog, entries: [search, termsList] }, skillSource, env, {
          fetchImpl: async () => Response.json({
            success: false,
            code: "invalid_input",
            reason: "invalid_value",
            retry: "after_fix",
            field: "terms",
            didYouMean: ["defi"],
            data: {
              detail: "dropped detail",
              next: [
                { tool: "research_request", args: { prompt: "blocked" } },
                { tool: "projects_analytics_get", args: {} },
                { tool: "documents_placeholders_preview", args: {} },
                // Invalid args for terms_list (missing required vocabulary) must be rejected before the 3-slot cap:
                { tool: "terms_list", args: {} },
                { tool: "terms_list", args: { vocabulary: "topics" } },
                { tool: "documents_search", args: { terms: ["defi"] } }
              ]
            }
          }, { status: 400 }),
          onOpCall: (call) => calls.push(call)
        });
        const result = await fnsOf(providers, "lumenloop").documents_search!({});
        expect(result).toMatchObject({
          ok: false,
          error: {
            didYouMean: ["defi"],
            next: [
              { tool: "terms_list", args: { vocabulary: "topics" } },
              { tool: "documents_search", args: { terms: ["defi"] } }
            ],
            hint: expect.stringContaining("lumenloop.terms_list({ vocabulary })")
          }
        });
        expect((result as { error: { hint?: string } }).error.hint).toContain("lumenloop.<tool>(args)");
        expect(JSON.stringify(result)).not.toContain("research_request");
        expect(calls[0]).toMatchObject({ outcome: "error", untrustedData: true });
        expect(JSON.stringify(log.mock.calls)).not.toContain("defi");
        expect(JSON.stringify(log.mock.calls)).not.toContain("research_request");
      } finally {
        log.mockRestore();
      }
    });

    it("omits terms_list from the didYouMean hint when terms_list is not in the manifest, and preserves explicit meta.untrusted", async () => {
      const calls: OpLedgerCall[] = [];
      const providers = buildSandbox({ ...catalog, entries: [search] }, skillSource, env, {
        fetchImpl: async () => Response.json({
          success: false,
          code: "invalid_input",
          field: "terms",
          didYouMean: ["defi"],
          meta: { untrusted: [".field"] }
        }, { status: 400 }),
        onOpCall: (call) => calls.push(call)
      });
      const result = await fnsOf(providers, "lumenloop").documents_search!({});
      expect((result as { error: { hint?: string } }).error.hint).not.toContain("terms_list");
      expect(calls[0]).toMatchObject({ outcome: "error", untrustedData: true });
    });

    it("omits error.next and untrustedData when all error data.next suggestions target non-exposed tools and meta.untrusted is absent", async () => {
      const calls: OpLedgerCall[] = [];
      const providers = buildSandbox({ ...catalog, entries: [search] }, skillSource, env, {
        fetchImpl: async () => Response.json({
          success: false,
          code: "invalid_input",
          data: { next: [{ tool: "projects_analytics_get", args: { project: "x" } }] }
        }, { status: 400 }),
        onOpCall: (call) => calls.push(call)
      });
      const result = await fnsOf(providers, "lumenloop").documents_search!({});
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
      expect("next" in (result as { error: Record<string, unknown> }).error).toBe(false);
      expect(calls[0]?.untrustedData).toBeUndefined();
    });

    it.each([
      [undefined, false],
      [{ untrusted: [".documents[].title"] }, true]
    ] as const)("propagates untrustedData from %j with observed asOf and row caveat", async (meta, untrustedData) => {
      const calls: OpLedgerCall[] = [];
      const data = {
        documents: [{ match: { via: "words" } }, { match: { via: "like" } }]
      };
      const providers = buildSandbox({ ...catalog, entries: [search] }, skillSource, env, {
        fetchImpl: async () => Response.json({ success: true, data, meta }),
        onOpCall: (call) => calls.push(call)
      });
      const result = await fnsOf(providers, "lumenloop").documents_search!({});
      expect(result).toEqual({ ok: true, data, asOf: expect.any(String), asOfBasis: "observed",
        caveat: "unverified-match" });
      expect(calls[0]).toMatchObject({ hasServiceData: true, untrustedData, wordsOnlyFallback: false });
    });

    it("retains provenance and lexical fallback across redaction and emits only a boolean in op telemetry", async () => {
      const calls: OpLedgerCall[] = [];
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      try {
        const providers = buildSandbox({ ...catalog, entries: [search] }, skillSource, env, {
          fetchImpl: async () => Response.json({
            success: true,
            data: { documents: [], meta: { asOf: "2025-11-10" },
              notice: { code: "words_only", text: env.LUMENLOOP_API_KEY } },
            meta: { untrusted: [".documents[].private_field"] }
          }),
          onOpCall: (call) => calls.push(call)
        });
        const result = await fnsOf(providers, "lumenloop").documents_search!({});
        expect(result).toMatchObject({ ok: true, caveat: "no-rows", asOfBasis: "observed",
          data: { notice: { text: "[REDACTED]" } } });
        expect(Object.keys(result as object).sort()).toEqual(["asOf", "asOfBasis", "caveat", "data", "ok"]);
        expect(calls[0]).toMatchObject({ hasServiceData: false, untrustedData: true, wordsOnlyFallback: true });
        expect(JSON.stringify(calls)).not.toContain("private_field");
        expect(JSON.parse(String(log.mock.calls[0]![0]))).toEqual({
          evt: "op", id: search.id, outcome: "ok", attempts: 1, finalStatus: "200",
          ms: expect.any(Number), caveat: "no-rows", wordsOnly: true
        });
      } finally {
        log.mockRestore();
      }
    });
  });

  describe("exact rows: the document a query names by identifier", () => {
    const research = catalog.entries.find((candidate) => candidate.id === "scout.searchResearch")!;
    const SEP = "https://raw.githubusercontent.com/stellar/stellar-protocol/master/ecosystem";
    const row = (source: string, slug: string, extra: Record<string, unknown> = {}) => ({
      source,
      url: `${SEP}/${slug}.md`,
      title: `${slug} title`,
      content: "chunk text",
      ...extra
    });
    const sep43 = { results: [row("sep", "sep-0043"), row("sep", "sep-0060"), row("cap", "cap-0038")] };
    const keys = (query: string, data: unknown = sep43, args: Record<string, unknown> = { query }) =>
      exactRowsOf(research, args, data).map(({ index, key }) => ({ index, key }));

    it("marks the row the query names, and not a row that only cites it", () => {
      expect(keys("SEP-43 standard interface")).toEqual([{ index: 0, key: "sep-0043" }]);
      expect(keys("SEP-60")).toEqual([{ index: 1, key: "sep-0060" }]);
    });

    it("does not mark a neighbouring number, an identifier with no document, or a query with no identifier", () => {
      expect(keys("SEP-44 standard")).toEqual([]);
      expect(keys("SEP-9999")).toEqual([]);
      expect(keys("web wallet interface standard")).toEqual([]);
      expect(keys("")).toEqual([]);
    });

    it("does not read a title-case month as an identifier; SEP-24 and sep-24 still mark the row", () => {
      const sep24 = { results: [row("sep", "sep-0024")] };
      for (const query of ["Sep-24", "Sep 24 event", "Sep24"]) expect(keys(query, sep24), query).toEqual([]);
      for (const query of ["SEP-24", "sep-24", "SEP 24", "sep24"]) {
        expect(keys(query, sep24), query).toEqual([{ index: 0, key: "sep-0024" }]);
      }
    });

    it("does not read an all-capitals date as an identifier; SEP-10 still marks the row", () => {
      const sep10 = { results: [row("sep", "sep-0010")] };
      const sep24 = { results: [row("sep", "sep-0024")] };
      expect(keys("2024-SEP-10", sep10)).toEqual([]);
      expect(keys("10-SEP-24", sep24)).toEqual([]);
      expect(keys("SEP-10", sep10)).toEqual([{ index: 0, key: "sep-0010" }]);
    });

    it("ignores zero padding and spacing, and reads either `q` or `query`", () => {
      for (const query of ["SEP-0043", "sep 43", "SEP43", "see SEP-43 please"]) {
        expect(keys(query), query).toEqual([{ index: 0, key: "sep-0043" }]);
      }
      expect(keys("", sep43, { q: "SEP-43" })).toEqual([{ index: 0, key: "sep-0043" }]);
    });

    it("does not read the prefix of a longer identifier (`CVE-2024-1234`, `SEP-43.1`) as the document of that prefix", () => {
      const cve = { results: [row("cve", "cve-2024")] };
      expect(keys("CVE-2024-1234", cve)).toEqual([]);
      expect(keys("CVE-2024-1234 details", cve)).toEqual([]);
      expect(keys("SEP-43.1")).toEqual([]);
      // a plain identifier followed by a dash and a word, or by sentence punctuation, still names the document
      expect(keys("SEP-43-draft")).toEqual([{ index: 0, key: "sep-0043" }]);
      expect(keys("what is SEP-43?")).toEqual([{ index: 0, key: "sep-0043" }]);
      expect(keys("SEP-43, SEP-43.")).toEqual([{ index: 0, key: "sep-0043" }]);
    });

    it("marks each document when a query names two identifiers", () => {
      expect(keys("SEP-43 and CAP-38")).toEqual([
        { index: 0, key: "sep-0043" },
        { index: 2, key: "cap-0038" }
      ]);
    });

    it("needs the row's source to agree: a matching slug under another source is not exact", () => {
      const data = { results: [row("sdf-blog", "sep-0043"), row("cap", "sep-0043")] };
      expect(keys("SEP-43", data)).toEqual([]);
    });

    it("does not treat Scout's own exactKeys as document identity", () => {
      // exactKeys marks a key the row carries verbatim; a row that only cites the id carries it too.
      const data = { results: [row("sep", "sep-0060", { exactKeys: ["SEP-43"] })] };
      expect(keys("SEP-43", data)).toEqual([]);
    });

    it("marks a matching row whose chunk lacks the document preamble", () => {
      const data = { results: [row("sep", "sep-0043", { chunkIndex: 7, content: "body text with no preamble or status line" })] };
      expect(keys("SEP-43", data)).toEqual([{ index: 0, key: "sep-0043" }]);
    });

    it("reads no row without a parseable slug and applies only to candidate lanes", () => {
      expect(keys("SEP-43", { results: [{ source: "sep", url: "not a url" }, { source: "sep", url: `${SEP}/README.md` }] })).toEqual([]);
      const docs = catalog.entries.find((candidate) => candidate.id === "stellarDocs.search_docs")!;
      expect(exactRowsOf(docs, { query: "SEP-43" }, { hits: [row("sep", "sep-0043")] })).toEqual([]);
    });

    it("quotes a row URL only when it is plain https", () => {
      const quoted = exactRowsOf(research, { query: "SEP-43" }, sep43);
      expect(quoted[0]?.url).toBe(`${SEP}/sep-0043.md`);
      const odd = exactRowsOf(research, { query: "SEP-43" }, { results: [row("sep", "sep-0043", { url: "http://x/sep-0043.md" })] });
      expect(odd).toEqual([{ index: 0, key: "sep-0043" }]);
    });

    it("adds exactRows to the envelope and ledger and leaves the caveat and data alone", async () => {
      const calls: OpLedgerCall[] = [];
      const fetchImpl: FetchLike = async () => Response.json(sep43);
      const providers = buildSandbox(catalog, skillSource, env, { fetchImpl, onOpCall: (call) => calls.push(call) });

      const hit = await fnsOf(providers, "scout").searchResearch!({ query: "SEP-43 standard" });
      expect(hit).toMatchObject({
        ok: true,
        caveat: "unverified-match",
        exactRows: [{ index: 0, key: "sep-0043" }],
        data: sep43
      });
      expect(Object.keys((hit as { exactRows: object[] }).exactRows[0]!)).toEqual(["index", "key"]);
      expect(calls[0]?.caveat).toBe("unverified-match");
      expect(calls[0]?.exactRows).toEqual([{ index: 0, key: "sep-0043", url: `${SEP}/sep-0043.md` }]);

      const miss = await fnsOf(providers, "scout").searchResearch!({ query: "SEP-9999" });
      expect(miss).toMatchObject({ ok: true, caveat: "unverified-match" });
      expect(miss).not.toHaveProperty("exactRows");
      expect(calls[1]).not.toHaveProperty("exactRows");

      const twentyFive = {
        results: Array.from({ length: 25 }, (_, i) =>
          row("sep", `sep-${String(i + 1).padStart(4, "0")}`, {
            url: `${SEP}/sep-${String(i + 1).padStart(4, "0")}.md`
          })
        )
      };
      const query25 = Array.from({ length: 25 }, (_, i) => `SEP-${i + 1}`).join(" ");
      expect(exactRowsOf(research, { query: query25 }, twentyFive)).toHaveLength(25);
    });
  });

  it("prefers the most specific parseable upstream date, else the observation time", () => {
    const observedAt = "2026-10-10T12:00:00.000Z";
    expect(asOfSignal(undefined, observedAt)).toEqual({ asOf: observedAt, asOfBasis: "observed" });
    expect(
      asOfSignal(
        [
          { path: "data.meta.generatedAt", value: "2026-10-09T08:00:00Z" },
          { path: "data.meta.dataAsOf", value: "2026-10-08" }
        ],
        observedAt
      )
    ).toEqual({ asOf: "2026-10-08", asOfBasis: "data.meta.dataAsOf" });
    // generatedAt stamps response generation, not the data: it never becomes asOf.
    expect(
      asOfSignal(
        [
          { path: "data.generatedAt", value: "2026-10-09T08:00:00Z" },
          { path: "data.meta.generatedAt", value: "2026-10-09T08:00:00Z" }
        ],
        observedAt
      )
    ).toEqual({ asOf: observedAt, asOfBasis: "observed" });
    expect(
      asOfSignal(
        [
          { path: "data.dataAsOf", value: "not a date" },
          { path: "data.meta.scfRound.asOf", value: "2026-08-26" }
        ],
        observedAt
      )
    ).toEqual({ asOf: observedAt, asOfBasis: "observed" });
    expect(
      asOfSignal(
        [
          { path: "data.meta.generatedAt", value: "2026-11-30T20:00:00Z" },
          { path: "data.meta.scfReadAt", value: "2026-11-25T17:39:57.814Z" }
        ],
        observedAt
      )
    ).toEqual({ asOf: "2026-11-25T17:39:57.814Z", asOfBasis: "data.meta.scfReadAt" });
    expect(
      asOfSignal(
        [
          { path: "data.meta.asOf", value: "2026-11-25T00:07:15.484Z" },
          { path: "data.meta.scfReadAt", value: "2026-11-20T00:00:00Z" }
        ],
        observedAt
      )
    ).toEqual({ asOf: "2026-11-25T00:07:15.484Z", asOfBasis: "data.meta.asOf" });
    expect(
      asOfSignal([{ path: "data.meta.scfReadAt", value: null }], observedAt)
    ).toEqual({ asOf: observedAt, asOfBasis: "observed" });
  });

  it("handles scout.getTokenIntegrations disambiguation, exact/project rows, and scout.getAwardRoundCoverage scfReadAt", async () => {
    const usdcAsset = "USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
    const calls: OpLedgerCall[] = [];
    const fetchImpl: FetchLike = async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/tokens/integrations") {
        const token = parsed.searchParams.get("token");
        const project = parsed.searchParams.get("project");
        if (token === "USDC") {
          return Response.json({
            edges: null,
            summary: null,
            meta: {
              generatedAt: "2026-11-30T20:11:16.112Z",
              asOf: null,
              token: {
                query: "USDC",
                resolvedTokenId: null,
                matchedBy: "code",
                candidates: [
                  {
                    tokenId: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
                    code: "USDC",
                    issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
                    homeDomain: "circle.com"
                  }
                ]
              }
            }
          });
        }
        if (token === "ZZZNOPE") {
          return Response.json({
            edges: null,
            summary: null,
            meta: {
              generatedAt: "2026-11-30T20:11:25.697Z",
              asOf: null,
              token: { query: "ZZZNOPE", resolvedTokenId: null, matchedBy: "code", candidates: [] },
              coverage: ["registry"],
              sources: ["Stellar Index"]
            }
          });
        }
        if (token === usdcAsset || project === "blend") {
          return Response.json({
            edges: [{ id: "edge-1", tier: "integrated", projectSlug: "blend" }],
            summary: { projectsByTier: { integrated: 1 } },
            meta: {
              generatedAt: "2026-11-30T20:11:16.272Z",
              asOf: "2026-11-25T00:07:15.484Z",
              token: project ? null : { query: token, resolvedTokenId: "CCW6...", candidates: null }
            }
          });
        }
      }
      if (parsed.pathname === "/api/projects/scf-rounds") {
        return Response.json({
          meta: {
            generatedAt: "2026-11-30T20:11:17.133Z",
            scfReadAt: "2026-11-25T17:39:57.814Z",
            scfPaidReadAt: "2026-11-25T17:47:35.672Z"
          },
          totals: { rounds: 1, listed: 20, carried: 20 },
          rounds: [{ round: 44, listed: 20, carried: 20 }]
        });
      }
      return Response.json({ error: `unexpected ${url}` }, { status: 500 });
    };
    const providers = buildSandbox(catalog, skillSource, env, { fetchImpl, onOpCall: (call) => calls.push(call) });
    const scout = fnsOf(providers, "scout");

    const bare = await scout.getTokenIntegrations!({ token: "USDC" });
    const unknown = await scout.getTokenIntegrations!({ token: "ZZZNOPE" });
    const exact = await scout.getTokenIntegrations!({ token: usdcAsset });
    const byProject = await scout.getTokenIntegrations!({ project: "blend" });
    const scfRound = await scout.getAwardRoundCoverage!({ round: 44 });

    expect(bare).toMatchObject({ ok: true, asOfBasis: "observed" });
    expect(bare).not.toHaveProperty("caveat");
    expect(unknown).toMatchObject({ ok: true, caveat: "no-rows", asOfBasis: "observed" });
    expect(exact).toMatchObject({ ok: true, asOf: "2026-11-25T00:07:15.484Z", asOfBasis: "data.meta.asOf" });
    expect(exact).not.toHaveProperty("caveat");
    expect(byProject).toMatchObject({ ok: true, asOf: "2026-11-25T00:07:15.484Z", asOfBasis: "data.meta.asOf" });
    expect(byProject).not.toHaveProperty("caveat");
    expect(scfRound).toMatchObject({ ok: true, asOf: "2026-11-25T17:39:57.814Z", asOfBasis: "data.meta.scfReadAt" });
    expect(scfRound).not.toHaveProperty("caveat");

    expect(calls.map((c) => ({ op: c.op, hasServiceData: c.hasServiceData, caveat: c.caveat }))).toEqual([
      { op: "scout.getTokenIntegrations", hasServiceData: true, caveat: undefined },
      { op: "scout.getTokenIntegrations", hasServiceData: false, caveat: "no-rows" },
      { op: "scout.getTokenIntegrations", hasServiceData: true, caveat: undefined },
      { op: "scout.getTokenIntegrations", hasServiceData: true, caveat: undefined },
      { op: "scout.getAwardRoundCoverage", hasServiceData: true, caveat: undefined }
    ]);
    expect(calls[4]?.sourceMetadata).toEqual([
      { path: "data.meta.generatedAt", value: "2026-11-30T20:11:17.133Z" },
      { path: "data.meta.scfReadAt", value: "2026-11-25T17:39:57.814Z" }
    ]);
  });
});

describe("sandbox surface shape", () => {
  const providers = buildSandbox(catalog, skillSource, env);

  it("exposes exactly the four service namespaces plus codemode", () => {
    expect(providers.map((p) => p.name).sort()).toEqual([
      "codemode",
      "lumenloop",
      "scout",
      "stellarDocs",
      "stellarOrg"
    ]);
  });

  it("exposes one fn per operation entry, named by the id's terminal segment", () => {
    const expectedByService = new Map<string, string[]>();
    for (const e of catalog.entries) {
      if (e.kind !== "operation") continue;
      const names = expectedByService.get(e.service) ?? [];
      names.push(e.id.split(".").pop()!);
      expectedByService.set(e.service, names);
    }
    for (const [service, expected] of expectedByService) {
      const fns = fnsOf(providers, service);
      expect(Object.keys(fns).sort(), service).toEqual(expected.sort());
      for (const name of expected) {
        expect(fns[name], `${service}.${name}`).toBeTypeOf("function");
      }
    }
    expect(providers.find((p) => p.name === "skills")).toBeUndefined();
  });

  function assertNestedHelpers(codemode: (typeof providers)[number]) {
    for (const [name, fn] of Object.entries(codemode.fns)) {
      expect(fn, `codemode.${name}`).toBeTypeOf("function");
    }
    const ns: Record<string, unknown> = { ...codemode.fns };
    new Function("codemode", codemode.prelude!)(ns);
    const skill = ns.skill as Record<string, unknown>;
    const artifact = ns.artifact as Record<string, unknown>;
    expect(Object.keys(skill)).toEqual(["read"]);
    expect(skill.read).toBeTypeOf("function");
    expect(Object.keys(artifact).sort()).toEqual(["info", "read"]);
    expect(artifact.info).toBeTypeOf("function");
    expect(artifact.read).toBeTypeOf("function");
  }

  it("codemode has spec, search, catalog, describe, skills/artifacts + the nested preludes", () => {
    const codemode = providers.find((p) => p.name === "codemode")!;
    expect(Object.keys(codemode.fns).sort()).toEqual([
      "artifact_info",
      "artifact_read",
      "catalog",
      "describe",
      "search",
      "skill_read",
      "spec"
    ]);
    assertNestedHelpers(codemode);
  });

  it("attributes parent buildAuthorityRoles to onSkillRead for qualified #slug reads", async () => {
    const buildSkill = catalog.entries.find(
      (entry) => entry.kind === "skill" && (entry.buildAuthorityRoles?.length ?? 0) > 0
    );
    expect(buildSkill).toBeDefined();
    const section = catalog.entries.find(
      (entry) =>
        entry.kind === "skill-section" &&
        entry.id.startsWith(`${buildSkill!.id}#`) &&
        !entry.id.slice(buildSkill!.id.length + 1).startsWith("file:")
    );
    expect(section).toBeDefined();
    const observed: Array<{ skillId: string; roles: readonly string[] }> = [];
    const codemode = fnsOf(
      buildSandbox(catalog, skillSource, env, {
        onSkillRead: (skillId, roles) => observed.push({ skillId, roles })
      }),
      "codemode"
    );
    const res = (await codemode.skill_read!(section!.id)) as { ok: boolean };
    expect(res.ok).toBe(true);
    expect(observed).toEqual([
      { skillId: buildSkill!.id, roles: buildSkill!.buildAuthorityRoles! }
    ]);
  });
});

describe("codemode.artifact provider", () => {
  it("ownerless sessions get a generic unavailable envelope", async () => {
    const bucket = new MemoryR2Bucket() as unknown as R2Bucket;
    const codemode = fnsOf(buildSandbox(catalog, skillSource, env, { artifact: { bucket } }), "codemode");

    await expect(codemode.artifact_info!("not-an-id")).resolves.toMatchObject({
      ok: false,
      error: { kind: "error", message: "artifact is unavailable for this request" }
    });
    await expect(codemode.artifact_read!("not-an-id")).resolves.toMatchObject({
      ok: false,
      error: { kind: "error", message: "artifact is unavailable for this request" }
    });
  });

  it("maps missing, wrong-owner, expired, and invalid ids to one standard error envelope", async () => {
    const bucket = new MemoryR2Bucket() as unknown as R2Bucket;
    const fresh = await putArtifact(bucket, "owner-a", artifactInput());
    if (!fresh.ok) throw new Error("unexpected skip");
    const expired = await putArtifact(
      bucket,
      "owner-b",
      artifactInput({ now: new Date("2020-01-01T00:00:00.000Z") })
    );
    if (!expired.ok) throw new Error("unexpected skip");

    const codemode = fnsOf(
      buildSandbox(catalog, skillSource, env, { artifact: { bucket, owner: "owner-b" } }),
      "codemode"
    );
    const notFound = { ok: false, error: { service: "artifact", kind: "error", message: "artifact not found" } };

    await expect(codemode.artifact_read!(fresh.artifact.id)).resolves.toEqual(notFound);
    await expect(codemode.artifact_read!(crypto.randomUUID())).resolves.toEqual(notFound);
    await expect(codemode.artifact_read!(expired.artifact.id)).resolves.toEqual(notFound);
    await expect(codemode.artifact_read!("../bad")).resolves.toEqual(notFound);
  });

  it("reads full data into the sandbox and enforces the per-execute read cap", async () => {
    const bucket = new MemoryR2Bucket() as unknown as R2Bucket;
    const written = await putArtifact(bucket, "owner-a", artifactInput());
    if (!written.ok) throw new Error("unexpected skip");
    const stats: Array<{ count: number; hits: number; bytes: number }> = [];
    const codemode = fnsOf(
      buildSandbox(catalog, skillSource, env, {
        artifact: {
          bucket,
          owner: "owner-a",
          onReadStats: (s) => stats.push(s)
        }
      }),
      "codemode"
    );

    for (let i = 0; i < 4; i++) {
      await expect(codemode.artifact_read!(written.artifact.id)).resolves.toEqual({
        ok: true,
        data: { rows: [{ id: 1, value: "full" }] }
      });
    }
    await expect(codemode.artifact_read!(written.artifact.id)).resolves.toMatchObject({
      ok: false,
      error: { kind: "error", message: "artifact read cap exceeded: max 4 reads per execute" }
    });
    expect(stats.at(-1)).toEqual({ count: 5, hits: 4, bytes: written.artifact.bytes * 4 });
  });

  it("caps artifact_info per execute and logs hit/miss telemetry with bytes zero", async () => {
    const bucket = new MemoryR2Bucket() as unknown as R2Bucket;
    const written = await putArtifact(bucket, "owner-a", artifactInput({ requestId: "req-info", rayId: "ray-info" }));
    if (!written.ok) throw new Error("unexpected skip");
    const codemode = fnsOf(
      buildSandbox(catalog, skillSource, env, {
        artifact: {
          bucket,
          owner: "owner-a"
        }
      }),
      "codemode"
    );
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const infoResult = await codemode.artifact_info!(written.artifact.id);
      expect(infoResult).toMatchObject({
        ok: true,
        data: {
          id: written.artifact.id,
          requestId: "req-info",
          rayId: "ray-info"
        }
      });
      expect(infoResult).not.toHaveProperty("data.key");
      await expect(codemode.artifact_info!(crypto.randomUUID())).resolves.toMatchObject({
        ok: false,
        error: { kind: "error", message: "artifact not found" }
      });
      for (let i = 0; i < 6; i++) {
        await codemode.artifact_info!(written.artifact.id);
      }
      await expect(codemode.artifact_info!(written.artifact.id)).resolves.toMatchObject({
        ok: false,
        error: { kind: "error", message: "artifact info cap exceeded: max 8 info calls per execute" }
      });

      const infoEvents = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as {
              evt?: string;
              kind?: string;
              hit?: boolean;
              bytes?: number;
              reason?: string | null;
            };
          } catch {
            return null;
          }
        })
        .filter((event): event is { evt: string; kind: string; hit: boolean; bytes: number; reason?: string | null } => event?.evt === "artifact_read" && event.kind === "info");

      expect(infoEvents[0]).toMatchObject({ hit: true, bytes: 0 });
      expect(infoEvents[1]).toMatchObject({ hit: false, bytes: 0, reason: "not-found" });
      expect(infoEvents.at(-1)).toMatchObject({ hit: false, bytes: 0, reason: "info-cap" });
    } finally {
      logSpy.mockRestore();
    }
  });

  it("logs a stable per-event read ordinal under concurrent successful reads", async () => {
    const bucket = new MemoryR2Bucket() as unknown as R2Bucket;
    const written = await putArtifact(bucket, "owner-a", artifactInput());
    if (!written.ok) throw new Error("unexpected skip");
    const stats: Array<{ count: number; hits: number; bytes: number }> = [];
    const codemode = fnsOf(
      buildSandbox(catalog, skillSource, env, {
        artifact: {
          bucket,
          owner: "owner-a",
          onReadStats: (s) => stats.push(s)
        }
      }),
      "codemode"
    );
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await Promise.all(Array.from({ length: 4 }, () => codemode.artifact_read!(written.artifact.id)));
      const readCounts = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as { evt?: string; kind?: string; hit?: boolean; readCount?: number };
          } catch {
            return null;
          }
        })
        .filter((event): event is { evt: string; kind: string; hit: boolean; readCount: number } => event?.evt === "artifact_read" && event.kind === "read" && event.hit === true)
        .map((event) => event.readCount)
        .sort((a, b) => a - b);

      expect(readCounts).toEqual([1, 2, 3, 4]);
      expect(stats.at(-1)).toEqual({ count: 4, hits: 4, bytes: written.artifact.bytes * 4 });
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe("dispatch behavior (error-as-data, exposure, parallelism)", () => {
  it("build-excluded ops have NO sandbox fn at all (ADR-0003: nothing uncallable exists)", () => {
    const providers = buildSandbox(catalog, skillSource, env);
    const scout = fnsOf(providers, "scout");
    expect(scout.submitPartnerListing).toBeUndefined();
    expect(scout.submitFeedback).toBeUndefined();
    expect(scout.partnerAssistant).toBeUndefined();
    const lumenloop = fnsOf(providers, "lumenloop");
    expect(lumenloop.research_request).toBeUndefined();
    expect(lumenloop.account_get).toBeUndefined();
    expect(lumenloop.request_research).toBeUndefined();
  });

  it("invalid args are refused before any network call", async () => {
    let fetched = 0;
    const fetchImpl: FetchLike = async () => {
      fetched += 1;
      return new Response("{}", { status: 200 });
    };
    const providers = buildSandbox(catalog, skillSource, env, { fetchImpl });
    const r = (await fnsOf(providers, "lumenloop").projects_get!({})) as {
      ok: boolean;
      error: { kind: string; message: string };
    };
    expect(r.ok).toBe(false);
    expect(r.error.message).toContain("no call was made");
    expect(fetched).toBe(0);
  });

  it("runs independent calls concurrently (Promise.all fan-out is safe)", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchImpl: FetchLike = async (url) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight -= 1;
      const body = url.includes("mintlify")
        ? JSON.stringify([{ path: "docs/learn/fundamentals/fees", content: "## Fees\nEvery transaction pays fees.", metadata: { title: "Fees" } }])
        : JSON.stringify({ success: true, data: { total: 0, items: [] } });
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    };
    const providers = buildSandbox(catalog, skillSource, env, { fetchImpl });
    const [a, b, c] = (await Promise.all([
      fnsOf(providers, "lumenloop").projects_search!({ query: "x" }),
      fnsOf(providers, "scout").getStatus!({}),
      fnsOf(providers, "stellarDocs").search_docs!({ query: "fees" })
    ])) as { ok: boolean }[];
    expect(a!.ok && b!.ok && c!.ok).toBe(true);
    expect(maxInFlight).toBeGreaterThanOrEqual(2); // truly overlapping, no shared-state serialization
  });

  it("redacts accidental secret echoes and records an unlabeled terms list", async () => {
    const calls: OpLedgerCall[] = [];
    const fetchImpl: FetchLike = async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: { vocabulary: "categories", items: [{ value: "echo test-key-not-real-1234 end" }] }
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    const providers = buildSandbox(catalog, skillSource, env, { fetchImpl, onOpCall: (call) => calls.push(call) });
    const r = await fnsOf(providers, "lumenloop").terms_list!({ vocabulary: "categories" });
    expect(JSON.stringify(r)).not.toContain("test-key-not-real-1234");
    expect(JSON.stringify(r)).toContain("[REDACTED]");
    expect(calls[0]).toMatchObject({ op: "lumenloop.terms_list", untrustedData: false });
  });
});

// Mirror codemode's evaluate() scope: one mutable namespace per provider, then run preludes.
function guardedNamespaces(
  fetchImpl?: FetchLike,
  beforePrelude?: (namespaces: Record<string, Record<string, unknown>>) => void
) {
  const providers = buildSandbox(catalog, skillSource, env, fetchImpl ? { fetchImpl } : undefined);
  const ns: Record<string, Record<string, unknown>> = {};
  for (const p of providers) ns[p.name] = { ...p.fns };
  beforePrelude?.(ns);
  const preludes = providers.map((p) => p.prelude ?? "").join("\n");
  new Function(...Object.keys(ns), preludes)(...Object.values(ns));
  return ns as Record<string, Record<string, (args?: unknown) => Promise<unknown>>>;
}

async function guardSyntheticPayload<T>(payload: T): Promise<{ ok: true; data: T }> {
  const ns = guardedNamespaces(undefined, (namespaces) => {
    namespaces.lumenloop!.projects_search = async () => ({ ok: true, data: payload });
  });
  return (await ns.lumenloop!.projects_search!({ query: "synthetic" })) as {
    ok: true;
    data: T;
  };
}

describe("envelope guard prelude (fail-loud wrong-level access)", () => {
  it("lets the envelope signal own r.asOf when the payload has its own asOf key", async () => {
    const ns = guardedNamespaces(undefined, (namespaces) => {
      namespaces.lumenloop!.projects_search = async () => ({
        ok: true,
        data: { asOf: null, items: [] },
        asOf: "2026-10-10T12:00:00.000Z",
        asOfBasis: "observed",
        caveat: "no-rows"
      });
    });
    const r = (await ns.lumenloop!.projects_search!({ query: "synthetic" })) as Record<string, unknown> & {
      data: { asOf: unknown };
    };
    // Accepted behavior: the envelope keys are not trapped, so r.asOf is the
    // host signal and the payload value stays at r.data.asOf.
    expect(r.asOf).toBe("2026-10-10T12:00:00.000Z");
    expect(r.asOfBasis).toBe("observed");
    expect(r.caveat).toBe("no-rows");
    expect(r.data.asOf).toBeNull();
    expect(() => r.items).toThrow(/use r\.data\.items/);
  });

  const directoryFetch: FetchLike = async () =>
    new Response(
      JSON.stringify({
        success: true,
        data: { total: 1, items: [{ slug: "soroswap", match: { via: "words" } }] }
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );

  it("ok envelope: payload-key access on the envelope throws a pointer to .data, correct access untouched", async () => {
    const ns = guardedNamespaces(directoryFetch);
    const r = (await ns.lumenloop!.projects_search!({ query: "soroswap" })) as {
      ok: boolean;
      data: { total: number; items: { slug: string }[] };
    };
    expect(r.ok).toBe(true);
    expect(r.data.items[0]!.slug).toBe("soroswap");
    expect(() => (r as Record<string, unknown>).items).toThrow(/use r\.data\.items/);
    expect(() => (r as Record<string, unknown>).total).toThrow(/use r\.data\.total/);
  });

  it("object payload: direct object and nested array access stay unchanged", async () => {
    const docsFetch: FetchLike = async () =>
      Response.json([
        {
          path: "docs/learn/fundamentals/fees",
          content: "## Fees\nEvery transaction pays fees.",
          metadata: { title: "Fees" }
        }
      ]);
    const ns = guardedNamespaces(docsFetch);
    const r = (await ns.stellarDocs!.search_docs!({ query: "fees" })) as {
      data: Record<string, unknown> & { hits: Array<{ url: string }> };
    };

    expect(r.data.hits.map((hit) => hit.url)).toEqual([
      "https://developers.stellar.org/docs/learn/fundamentals/fees"
    ]);
    expect(r.data.candidates).toBe(1);
  });

  it("array payload: map, filter, length, and iteration stay unchanged", async () => {
    const r = await guardSyntheticPayload(["payments", "defi"]);

    expect(r.data.map((value) => value.toUpperCase())).toEqual(["PAYMENTS", "DEFI"]);
    expect(r.data.filter((value) => value.startsWith("d"))).toEqual(["defi"]);
    expect(r.data.length).toBe(2);
    expect([...r.data]).toEqual(["payments", "defi"]);
  });

  it("payload meta is trapped too: r.meta on a scout-shaped envelope points at r.data.meta", async () => {
    const scoutFetch: FetchLike = async () =>
      new Response(JSON.stringify({ projects: [], meta: { total: 0 } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    const ns = guardedNamespaces(scoutFetch);
    const r = (await ns.scout!.searchProjects!({ q: "soroswap" })) as Record<string, unknown>;
    expect(() => r.meta).toThrow(/use r\.data\.meta/);
  });

  it("includes NG correction fields in the failed data-read warning", async () => {
    const fetchImpl = async () => Response.json({ success: false, code: "invalid_arguments",
      reason: "invalid_value", field: "limit", hint: "upstream prose" }, { status: 400 });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const ns = guardedNamespaces(fetchImpl);
      const result = await ns.lumenloop!.projects_search!({ query: "soroban" }) as { data?: unknown };
      expect(result.data).toBeUndefined();
      const warning = log.mock.calls.map(([line]) => String(line)).find((line) => line.startsWith("[envelope]"));
      expect(warning).toContain("code=invalid_arguments reason=invalid_value field=limit");
      expect(warning).not.toContain("upstream prose");
    } finally {
      log.mockRestore();
    }
  });

  it("error envelope: r.data is undefined (no throw) with ONE deduped [envelope] warning; .error stays readable", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const envelopeLines = () =>
      logSpy.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[envelope]"));
    try {
      const ns = guardedNamespaces();
      const r = (await ns.lumenloop!.projects_get!({})) as {
        ok: boolean;
        data?: unknown;
        error: { kind: string };
      };
      expect(r.ok).toBe(false);
      expect(r.error.kind).toBe("error");
      expect(r.data).toBeUndefined();
      expect(envelopeLines()).toHaveLength(1);
      expect(envelopeLines()[0]).toContain("lumenloop.projects_get");
      expect(envelopeLines()[0]).toContain('error.kind="error"');
      expect(envelopeLines()[0]).toContain("Branch on r.ok and read r.error.");
      // second read of the same op+kind: deduped, no new line
      expect(r.data).toBeUndefined();
      expect(envelopeLines()).toHaveLength(1);
      // a different op/kind warns once more
      const r2 = (await ns.stellarDocs!.search_docs!({})) as {
        ok: boolean;
        data?: unknown;
      };
      expect(r2.ok).toBe(false);
      expect(r2.data).toBeUndefined();
      expect(envelopeLines()).toHaveLength(2);
      expect(envelopeLines()[1]).toContain("stellarDocs.search_docs");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("traps are non-enumerable: keys/JSON/structured clone (Workers RPC serialization) stay clean", async () => {
    const ns = guardedNamespaces(directoryFetch);
    const r = (await ns.lumenloop!.projects_search!({ query: "soroswap" })) as {
      data: object;
    };
    expect(Object.keys(r).sort()).toEqual(["asOf", "asOfBasis", "data", "ok"]);
    expect(r.data).toBeInstanceOf(Object);
    expect(JSON.stringify(r)).toContain('"total":1');
    // A script returning the raw envelope must still serialize across RPC.
    expect(() => structuredClone(r)).not.toThrow();
    expect((structuredClone(r) as { data: { total: number } }).data.total).toBe(1);
  });

  it("keeps class prototypes and instanceof behavior", async () => {
    class Payload {
      hits = [{ id: 1 }];
      label = "class-payload";

      describe() {
        return this.label;
      }
    }

    const payload = new Payload();
    const r = await guardSyntheticPayload(payload);

    expect(r.data).toBe(payload);
    expect(r.data).toBeInstanceOf(Payload);
    expect(r.data).toBeInstanceOf(Object);
    expect(r.data.describe()).toBe("class-payload");
    expect(Object.getPrototypeOf(r.data)).toBe(Payload.prototype);
  });

  it("keeps a null-prototype payload outside the Object prototype chain", async () => {
    const payload = Object.assign(Object.create(null) as Record<string, unknown>, {
      hits: [{ id: 1 }]
    });
    const r = await guardSyntheticPayload(payload);

    expect(r.data).toBe(payload);
    expect(r.data instanceof Object).toBe(false);
    expect(r.data.toString).toBeUndefined();
    expect(Object.getPrototypeOf(r.data)).toBeNull();
  });

  it("keeps Map and Set internal-slot operations available", async () => {
    const map = new Map([["project", "soroswap"]]);
    const set = new Set(["payments"]);
    const mapResult = await guardSyntheticPayload(map);
    const setResult = await guardSyntheticPayload(set);

    expect(mapResult.data).toBeInstanceOf(Map);
    expect(mapResult.data.get("project")).toBe("soroswap");
    mapResult.data.set("network", "stellar");
    expect(mapResult.data.size).toBe(2);
    expect(setResult.data).toBeInstanceOf(Set);
    expect(setResult.data.has("payments")).toBe(true);
    setResult.data.add("defi");
    expect(setResult.data.size).toBe(2);
    expect(() => structuredClone(mapResult)).not.toThrow();
    expect(() => structuredClone(setResult)).not.toThrow();
  });

  it("passes through frozen payloads and keeps them structured-clone safe", async () => {
    const payload = Object.freeze({ hits: [{ id: 1 }] });
    const originalPrototype = Object.getPrototypeOf(payload);
    const r = await guardSyntheticPayload(payload);

    expect(r.data).toBe(payload);
    expect(Object.isFrozen(r.data)).toBe(true);
    expect(Object.getPrototypeOf(r.data)).toBe(originalPrototype);
    expect(r.data.hits).toEqual([{ id: 1 }]);
    expect((r.data as unknown as { map?: unknown }).map).toBeUndefined();
    expect(() => structuredClone(r)).not.toThrow();
  });

  it("codemode discovery fns are not guarded — their own shapes (hits at top level) stay accessible", async () => {
    const ns = guardedNamespaces();
    const r = (await ns.codemode!.search!("stellar docs search")) as {
      ok: boolean;
      hits: unknown[];
    };
    expect(r.ok).toBe(true);
    expect(r.hits.length).toBeGreaterThan(0); // no trap on top-level hits
  });

  describe("write-through (decorating the envelope is allowed)", () => {
    it("writing a trapped key self-replaces: reads back, enumerable, survives JSON/structuredClone; payload untouched", async () => {
      const ns = guardedNamespaces(directoryFetch);
      const r = (await ns.lumenloop!.projects_search!({ query: "soroswap" })) as Record<
        string,
        unknown
      > & { data: { total: number } };
      expect(() => r.total).toThrow(/use r\.data\.total/);
      r.total = 99;
      expect(r.total).toBe(99);
      expect(Object.keys(r).sort()).toEqual(["asOf", "asOfBasis", "data", "ok", "total"]);
      expect(JSON.parse(JSON.stringify(r)).total).toBe(99);
      expect((structuredClone(r) as unknown as { total: number }).total).toBe(99);
      expect(r.data.total).toBe(1);
      expect(() => r.items).toThrow(/use r\.data\.items/);
    });

    it("Object.assign onto the envelope works via the setters", async () => {
      const ns = guardedNamespaces(directoryFetch);
      const r = (await ns.lumenloop!.projects_search!({ query: "soroswap" })) as Record<
        string,
        unknown
      >;
      Object.assign(r, { total: 5, items: ["x"] });
      expect(r.total).toBe(5);
      expect(r.items).toEqual(["x"]);
    });

    it("delete on a trapped key succeeds, then reads plain undefined (no throw)", async () => {
      const ns = guardedNamespaces(directoryFetch);
      const r = (await ns.lumenloop!.projects_search!({ query: "soroswap" })) as Record<
        string,
        unknown
      >;
      expect(delete r.items).toBe(true);
      expect(r.items).toBeUndefined();
    });

    it("a frozen envelope throws loudly on write (no silent no-op)", async () => {
      const ns = guardedNamespaces(directoryFetch);
      const r = (await ns.lumenloop!.projects_search!({ query: "soroswap" })) as Record<
        string,
        unknown
      >;
      Object.freeze(r);
      expect(() => {
        r.total = 1;
      }).toThrow(TypeError);
    });

    it("ok:false envelope: r.data = null writes through with one warning; later reads are warn-free; r.error untouched", async () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const envelopeLines = () =>
        logSpy.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[envelope]"));
      try {
        const ns = guardedNamespaces();
        const r = (await ns.lumenloop!.projects_get!({})) as Record<
          string,
          unknown
        > & { error: { kind: string } };
        r.data = null;
        expect(envelopeLines()).toHaveLength(1);
        expect(envelopeLines()[0]).toContain("lumenloop.projects_get");
        expect(r.data).toBeNull();
        expect(r.data).toBeNull();
        expect(envelopeLines()).toHaveLength(1);
        expect(r.error.kind).toBe("error");
      } finally {
        logSpy.mockRestore();
      }
    });

    it("untrapped-key writes are plain data properties (no setter involved)", async () => {
      const ns = guardedNamespaces(directoryFetch);
      const r = (await ns.lumenloop!.projects_search!({ query: "soroswap" })) as Record<
        string,
        unknown
      >;
      r.note = "x";
      expect(r.note).toBe("x");
      const desc = Object.getOwnPropertyDescriptor(r, "note");
      expect(desc?.writable).toBe(true);
      expect(desc?.enumerable).toBe(true);
    });
  });
});

describe("skill.read service-call envelope guard", () => {
  function guardedCodemode() {
    return guardedNamespaces().codemode as unknown as {
      skill: { read: (name: string, opts?: unknown) => Promise<SkillReadResult> };
    };
  }
  const SKILL_ID = "skills.stellar-dev.stellar-assets";

  it("guards whole-read payload keys and preserves source URLs", async () => {
    const r = await guardedCodemode().skill.read(SKILL_ID);
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.content).toContain("#");
    expect(r.data.availableSections.length).toBeGreaterThan(0);
    expect(r.data.url).toBe(catalog.entries.find((e) => e.id === SKILL_ID)!.transport!.url);
    expect(() => (r as Record<string, unknown>).content).toThrow(/use r\.data\.content/);
    expect(() => (r as Record<string, unknown>).availableSections).toThrow(/use r\.data\.availableSections/);
    expect(Object.keys(r)).toEqual(["ok", "data"]);
    expect(JSON.parse(JSON.stringify(r))).toEqual({ ok: true, data: r.data });
    expect({ ...r }).toEqual({ ok: true, data: r.data });
  });

  it("guards section-read payload keys and preserves each section URL", async () => {
    const codemode = guardedCodemode();
    const whole = await codemode.skill.read(SKILL_ID);
    if (!whole.ok) throw new Error(whole.error.message);
    const key = whole.data.availableSections[0]!;
    const r = await codemode.skill.read(SKILL_ID, { sections: [key] });
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.sections).toHaveLength(1);
    expect(r.data.sections![0]!.url).toBe(whole.data.url);
    expect(() => (r as Record<string, unknown>).sections).toThrow(/use r\.data\.sections/);
  });

  it("allows write-through decoration of a guarded payload key", async () => {
    const r = await guardedCodemode().skill.read(SKILL_ID) as Record<string, unknown>;
    expect(() => r.content).toThrow(/use r\.data\.content/);
    r.content = "decoration";
    expect(r.content).toBe("decoration");
    expect(Object.keys(r)).toContain("content");
  });

  it("guards reads without service providers", async () => {
    const provider = buildCodemodeProvider(catalog, skillSource);
    const codemode = { ...provider.fns };
    new Function("codemode", provider.prelude!)(codemode);
    const nested = codemode as unknown as {
      skill: { read: (name: string) => Promise<SkillReadResult> };
    };
    const r = await nested.skill.read(SKILL_ID);
    if (!r.ok) throw new Error(r.error.message);
    expect(r.data.content).toContain("#");
    expect(() => (r as Record<string, unknown>).content).toThrow(/use r\.data\.content/);
  });

  it("failed read routes through the envelope guard: r.data undefined + one [envelope] warning naming the call", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const codemode = guardedCodemode();
      const r = (await codemode.skill.read("skills.definitely.not-a-skill")) as {
        ok: boolean;
        data?: unknown;
        error: { kind: string };
      };
      expect(r.ok).toBe(false);
      expect(r.error.kind).toBe("error");
      expect(r.data).toBeUndefined(); // no bespoke .data trap on failed reads
      const lines = logSpy.mock.calls
        .map((c) => String(c[0]))
        .filter((l) => l.startsWith("[envelope]"));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("codemode.skill.read");
      expect(lines[0]).toContain("Branch on r.ok and read r.error.");
    } finally {
      logSpy.mockRestore();
    }
  });
});

describe("codemode fns", () => {
  const providers = buildSandbox(catalog, skillSource, env);
  const codemode = fnsOf(providers, "codemode");

  it("search accepts a bare string or options; excluded ops cannot surface", async () => {
    const r = (await codemode.search!("stellar docs search")) as {
      ok: boolean;
      hits: { id: string }[];
    };
    expect(r.ok).toBe(true);
    expect(r.hits.length).toBeGreaterThan(0);
    const r2 = (await codemode.search!({ query: "partner listing", service: "scout", limit: 20 })) as {
      hits: { id: string }[];
    };
    expect(r2.hits.some((h) => h.id === "scout.submitPartnerListing")).toBe(false);
  });

  it("search returns honest total/truncated and tier-marked hits", async () => {
    const r = (await codemode.search!({ query: "stellar soroban contract", limit: 5 })) as {
      ok: boolean;
      hits: { tier: string }[];
      total: number;
      truncated: boolean;
      confidence: { hitCount: number; topScoreGap: number | null };
      recoveryMetadata: { serviceFilterExcludedSkills: unknown[] };
    };
    expect(r.ok).toBe(true);
    expect(r.hits).toHaveLength(5);
    expect(r.hits.every((h) => h.tier === "gated" || h.tier === "backfill")).toBe(true);
    // total counts matching entries BEFORE paging — a broad 3-token query
    // over the real manifest matches far more than one page.
    expect(r.total).toBeGreaterThan(r.hits.length);
    expect(r.truncated).toBe(true);
    expect(r.confidence.hitCount).toBe(r.hits.length);
    expect(r.confidence.topScoreGap).toBeGreaterThanOrEqual(0);
    expect(r.recoveryMetadata.serviceFilterExcludedSkills).toEqual([]);
  });

  it("search returns service-filter recovery metadata inside the sandbox", async () => {
    const r = (await codemode.search!({
      query: "agentic payments MPP",
      service: "lumenloop",
      limit: 5
    })) as {
      ok: boolean;
      recoveryMetadata: { serviceFilterExcludedSkills: Array<{ id: string }> };
    };
    expect(r.ok).toBe(true);
    expect(r.recoveryMetadata.serviceFilterExcludedSkills.map((entry) => entry.id)).toContain(
      "skills.stellar-dev.stellar-agentic-payments"
    );
  });

  it("search returns exact-ID recovery separately and leaves ranking unchanged", async () => {
    const baseline = (await codemode.search!({ query: "builder directory", limit: 5 })) as {
      hits: Array<{ id: string }>;
    };
    const recovered = (await codemode.search!({
      query: "builder directory",
      limit: 5,
      recoverFrom: ["scout.getBuilders"],
      reason: "empty"
    })) as {
      ok: boolean;
      hits: Array<{ id: string }>;
      recovery: Array<{ id: string }>;
    };
    expect(recovered.ok).toBe(true);
    expect(recovered.hits).toEqual(baseline.hits);
    expect(recovered.recovery.map((candidate) => candidate.id)).toEqual([
      "lumenloop.documents_search",
      "scout.searchResearch"
    ]);
  });

  it("search carries structural wider candidates through the sandbox projection", async () => {
    const result = (await codemode.search!({
      query: "justin rice history",
      kind: "operation",
      limit: 10
    })) as {
      ok: boolean;
      hits: Array<{ id: string; tier: string }>;
      widerCandidates: Array<{ id: string; lane: string }>;
    };
    expect(result.ok).toBe(true);
    expect(result.hits[0]).toMatchObject({ id: "scout.getPeople", tier: "gated" });
    expect(result.widerCandidates).toEqual([]);
  });

  it("search requires explicit recoverFrom ids before returning recovery candidates", async () => {
    const baseline = (await codemode.search!({ query: "builder directory", limit: 5 })) as {
      hits: Array<{ id: string }>;
      recovery: unknown[];
    };
    const reasonOnly = (await codemode.search!({
      query: "builder directory",
      limit: 5,
      reason: "empty"
    })) as { ok: boolean; hits: Array<{ id: string }>; recovery: unknown[] };
    expect(reasonOnly.ok).toBe(true);
    expect(reasonOnly.hits).toEqual(baseline.hits);
    expect(baseline.recovery).toEqual([]);
    expect(reasonOnly.recovery).toEqual([]);
  });

  it("search rejects unknown recovery ids and reasons", async () => {
    const unknownId = (await codemode.search!({
      query: "builder directory",
      recoverFrom: ["scout.getBuilder"]
    })) as { ok: boolean; error: { message: string } };
    expect(unknownId.ok).toBe(false);
    expect(unknownId.error.message).toContain("scout.getBuilder");

    const unknownReason = (await codemode.search!({
      query: "builder directory",
      reason: "uncertain"
    })) as { ok: boolean; error: { message: string } };
    expect(unknownReason.ok).toBe(false);
    expect(unknownReason.error.message).toContain("valid reasons");
  });

  it("search logs the shared privacy-bounded page telemetry shape", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const r = (await codemode.search!({
        query: "Tomer Weller",
        kind: "operation",
        service: "lumenloop",
        limit: 4,
        recoverFrom: ["scout.getBuilders"],
        reason: "empty"
      })) as {
        hits: unknown[];
        recovery: Array<{ id: string }>;
        widerCandidates: Array<{ id: string }>;
      };
      expect(r.recovery.length).toBeGreaterThan(0);
      expect(r.widerCandidates.length).toBeGreaterThan(0);
      const event = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .find((candidate) => candidate?.evt === "search" && candidate.source === "codemode");

      expect(event).toMatchObject({
        queryChars: 12,
        requestedLimit: 4,
        effectiveLimit: 4,
        truncated: true,
        hits: r.hits.length,
        recovery: r.recovery.length,
        recoveryTop: r.recovery.slice(0, 3).map((c) => c.id),
        widerCandidates: r.widerCandidates.length,
        widerCandidateTop: r.widerCandidates.slice(0, 3).map((c) => c.id)
      });
      expect(event).not.toHaveProperty("query");
      expect(event).not.toHaveProperty("queryPreview");
      expect(event).not.toHaveProperty("queryHash");
      expect(JSON.stringify(event)).not.toContain("Tomer Weller");
      expect(Number(event?.gatedHits) + Number(event?.backfillHits)).toBe(r.hits.length);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("search honors a VALID kind filter — every hit carries it", async () => {
    const r = (await codemode.search!({ query: "stellar project dossier", kind: "skill" })) as {
      ok: boolean;
      hits: { kind: string }[];
    };
    expect(r.ok).toBe(true);
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.hits.every((h) => h.kind === "skill")).toBe(true);
  });

  it("search treats explicit null kind/service as 'no filter', like limit", async () => {
    const r = (await codemode.search!({ query: "docs search", kind: null, service: null, limit: null })) as {
      ok: boolean;
      hits: { id: string }[];
    };
    expect(r.ok).toBe(true);
    expect(r.hits.length).toBeGreaterThan(0);
  });

  it("search rejects near-miss service filters with the valid set", async () => {
    for (const service of ["stellardocs", "stellar-docs", "scoutt"]) {
      const r = (await codemode.search!({ query: "docs search", service })) as {
        ok: boolean;
        error: { service: string; kind: string; message: string };
      };
      expect(r.ok, `service: ${service}`).toBe(false);
      expect(r.error.service).toBe("codemode");
      expect(r.error.kind).toBe("error");
      expect(r.error.message).toContain(`"${service}"`);
      // Lists the real, catalog-derived service names.
      for (const valid of ["lumenloop", "scout", "stellarDocs", "skills"]) {
        expect(r.error.message, `service: ${service}`).toContain(valid);
      }
    }
  });

  it("search rejects an unknown kind with the valid set", async () => {
    const r = (await codemode.search!({ query: "docs search", kind: "operations" })) as {
      ok: boolean;
      error: { kind: string; message: string };
    };
    expect(r.ok).toBe(false);
    expect(r.error.kind).toBe("error");
    expect(r.error.message).toContain('"operations"');
    expect(r.error.message).toContain("operation, skill");
    expect(r.error.message).not.toContain("operation, skill, skill-section");
    expect(r.error.message).toContain("availableSections");
  });

  it("catalog() returns the full manifest view — every entry callable, host detail stripped", async () => {
    const view = (await codemode.catalog!()) as {
      entries: { id: string; transport?: unknown; retrievalProfile?: unknown }[];
    };
    expect(view.entries.length).toBe(catalog.entries.length);
    // No policy layer exists (ADR-0003): nothing uncallable is in the view.
    expect(view.entries.every((e) => !("policy" in e) && !("cost" in e) && !("auth" in e))).toBe(
      true
    );
    expect(view.entries.every((e) => !("transport" in e) && !("provenance" in e))).toBe(true);
    expect(view.entries.find((e) => e.id === "scout.getBuilders")?.retrievalProfile).toBeDefined();
  });

  it("catalog() supports exact kind/service intersection filters and compact projection", async () => {
    const full = (await codemode.catalog!({
      kind: "operation",
      service: "stellarDocs"
    })) as {
      entries: Array<{
        id: string;
        kind: string;
        service: string;
        inputSchema?: unknown;
        outputSchema?: unknown;
      }>;
    };
    expect(full.entries.length).toBeGreaterThan(0);
    expect(full.entries.every((entry) => entry.kind === "operation")).toBe(true);
    expect(full.entries.every((entry) => entry.service === "stellarDocs")).toBe(true);
    expect(full.entries.every((entry) => "inputSchema" in entry && "outputSchema" in entry)).toBe(
      true
    );

    const compact = (await codemode.catalog!({ service: "skills", compact: true })) as {
      entries: Array<{
        id: string;
        service: string;
        kind: string;
        description: string;
        inputSchema?: unknown;
        outputSchema?: unknown;
      }>;
    };
    expect(compact.entries.length).toBeGreaterThan(0);
    expect(compact.entries.every((entry) => entry.service === "skills")).toBe(true);
    expect(compact.entries.every((entry) => !("inputSchema" in entry) && !("outputSchema" in entry))).toBe(
      true
    );
    expect(compact.entries.every((entry) => !("runnable" in entry))).toBe(true);
  });

  it("catalog() rejects invalid option shapes and exact filter near-misses", async () => {
    for (const [arg, needle] of [
      ["skills", "options object"],
      [{ kind: "operations" }, "operation, skill, skill-section"],
      [{ service: "stellardocs" }, "stellarDocs"],
      [{ compact: "yes" }, "compact must be a boolean"]
    ] as const) {
      const result = (await codemode.catalog!(arg)) as {
        ok: boolean;
        error: { service: string; kind: string; message: string };
      };
      expect(result.ok).toBe(false);
      expect(result.error.service).toBe("codemode");
      expect(result.error.kind).toBe("error");
      expect(result.error.message).toContain(needle);
    }
  });

  it("catalog() isolates cached views from model-authored mutations", async () => {
    const first = (await codemode.catalog!({ compact: true })) as {
      entries: Array<{ id: string }>;
    };
    const originalId = first.entries[0]?.id;
    expect(originalId).toBeTruthy();
    first.entries[0]!.id = "mutated";
    first.entries.splice(1);

    const second = (await codemode.catalog!({ compact: true })) as {
      entries: Array<{ id: string }>;
    };
    expect(second.entries[0]?.id).toBe(originalId);
    expect(second.entries.length).toBeGreaterThan(1);
  });

  it("catalog views build on first request; compact never reads an output schema", async () => {
    let outputReads = 0;
    const counted: Catalog = {
      ...catalog,
      entries: catalog.entries.map((entry) => {
        const copy = { ...entry };
        Object.defineProperty(copy, "outputSchema", {
          enumerable: true,
          get: () => {
            outputReads++;
            return entry.outputSchema;
          }
        });
        return copy;
      })
    };
    const fns = buildCodemodeProvider(counted, skillSource).fns;
    expect(outputReads).toBe(0);
    await fns.catalog!({ compact: true });
    expect(outputReads).toBe(0);
    await fns.catalog!();
    const afterFull = outputReads;
    expect(afterFull).toBeGreaterThan(0);
    await fns.catalog!({ service: "scout" });
    expect(outputReads).toBe(afterFull);
  });

  it("catalog and describe match the per-entry projections byte for byte", async () => {
    const full = (await codemode.catalog!()) as { entries: Array<Record<string, unknown>> };
    const compact = (await codemode.catalog!({ compact: true })) as { entries: unknown[] };
    expect(JSON.stringify(compact.entries)).toBe(
      JSON.stringify(full.entries.map(({ inputSchema: _i, outputSchema: _o, ...rest }) => rest))
    );
    for (const entry of catalog.entries.filter((e) => e.kind === "operation")) {
      const described = (await codemode.describe!(entry.id)) as {
        signature?: string;
        outputSchema?: unknown;
        cardCaveat?: string;
      };
      expect(described.signature, entry.id).toBe(renderSignature(entry));
      expect(described.outputSchema, entry.id).toBeUndefined();
      if (entry.cardCaveat) expect(described.cardCaveat, entry.id).toBe(entry.cardCaveat);
      const withOut = (await codemode.describe!(entry.id, { includeOutputSchema: true })) as {
        outputSchema?: unknown;
      };
      expect(JSON.stringify(withOut.outputSchema), entry.id).toBe(JSON.stringify(describeOutputSchema(entry)));
    }
  });

  it("describe is exact-match only and still resolves searchable:false operations", async () => {
    const hit = (await codemode.describe!("lumenloop.projects_search")) as {
      ok: boolean;
      signature?: string;
    };
    expect(hit.ok).toBe(true);
    expect(hit.signature).toContain("lumenloop.projects_search(");
    const nonSearchable = (await codemode.describe!("lumenloop.documents_get")) as {
      ok: boolean;
      signature?: string;
    };
    expect(nonSearchable.ok).toBe(true);
    expect(nonSearchable.signature).toContain("lumenloop.documents_get(");
    const miss = (await codemode.describe!("lumenloop.projectsSearch")) as {
      ok: boolean;
      error: { message: string };
    };
    expect(miss.ok).toBe(false);
    expect(miss.error.message).toContain("exact-match");
    expect(miss.error.message).toContain("codemode.search");
    expect(miss.error.message).toContain("codemode.catalog({ compact: true })");
  });

  it("describe preserves the full output after the super spec compacts it", async () => {
    const entry = catalog.entries.find((e) => e.id === "scout.searchProjects")!;
    const superSpec = JSON.parse(readFileSync(join(ROOT, "specs", "super-spec.json"), "utf8")) as {
      paths: Record<
        string,
        Record<
          string,
          { responses?: Record<string, { content?: Record<string, { schema?: Record<string, unknown> }> }> }
        >
      >;
    };
    const compactSchema = superSpec.paths["/scout/searchProjects"]!.get!.responses?.["200"]
      ?.content?.["application/json"]?.schema;
    expect(compactSchema?.["x-codemode-describe"]).toBe(
      'codemode.describe("scout.searchProjects", { includeOutputSchema: true })'
    );
    expect(compactSchema?.properties).toEqual({ codeReferences: {}, meta: {}, projects: {} });
    // Following the published x-codemode-describe pointer returns outputSchema.
    const pointerMatch = /^codemode\.describe\(("[^"]+"),\s*(\{[^}]+\})\)$/.exec(
      String(compactSchema?.["x-codemode-describe"] ?? "")
    );
    expect(pointerMatch).not.toBeNull();
    const pointerId = JSON.parse(pointerMatch![1]!) as string;
    const pointerOpts = pointerMatch![2]!.includes("includeOutputSchema: true")
      ? { includeOutputSchema: true }
      : undefined;
    const viaPointer = (await codemode.describe!(pointerId, pointerOpts)) as {
      ok: boolean;
      outputSchema?: unknown;
    };
    expect(viaPointer.ok).toBe(true);
    expect(viaPointer.outputSchema).toBeDefined();
    const r = (await codemode.describe!("scout.searchProjects")) as {
      ok: boolean;
      signature: string;
      inputSchema: unknown;
      outputSchema: unknown;
      usage: string;
    };
    expect(r.ok).toBe(true);
    // Full output type: real property declarations, no compaction stub.
    expect(r.signature).toContain("type SearchProjectsOutput = {");
    expect(r.signature).toContain("codeReferences?:");
    expect(r.signature).not.toMatch(/type SearchProjectsOutput = \{ \/\* \d+ top-level fields:/);
    expect(r.signature.length).toBeGreaterThan(10000);
    // Callable envelope line rides along, as in every rendered signature.
    expect(r.signature).toContain(
      "scout.searchProjects(input: SearchProjectsInput): Promise<{ ok: true, data: SearchProjectsOutput }"
    );
    // Input schema is raw; outputSchema is omitted by default (signature already carries full output types + item notes),
    // and can still be requested explicitly with { includeOutputSchema: true }.
    expect(r.inputSchema).toEqual(entry.inputSchema);
    expect(r.outputSchema).toBeUndefined();
    const withOutput = (await codemode.describe!("scout.searchProjects", { includeOutputSchema: true })) as {
      outputSchema?: unknown;
    };
    expect(withOutput.outputSchema).toHaveProperty("x-codemode-shortened");
    expect(JSON.stringify(withOutput.outputSchema).length).toBeGreaterThan(
      JSON.stringify(compactSchema).length
    );
    // One-line envelope reminder.
    expect(r.usage).toContain("callable line");
    expect(r.usage).toContain("r.data");
  });

  it("lifts array items.description and @deprecated into describe signature and preserves cardCaveat in codemode.search", async () => {
    const stablecoins = (await codemode.describe!("scout.getStablecoins")) as { signature: string; cardCaveat?: string };
    expect(stablecoins.signature).toContain("Identity is (code, issuer)");
    expect(stablecoins.cardCaveat).toBeTruthy();
    const repos = (await codemode.describe!("scout.searchRepos")) as { signature: string };
    expect(repos.signature).toContain("@deprecated");
    const s = (await codemode.search!({ query: "lumenloop.documents_search", limit: 1.7 })) as {
      hits: Array<{ id: string; cardCaveat?: string }>;
    };
    expect(s.hits).toHaveLength(1);
    expect(s.hits[0]?.id).toBe("lumenloop.documents_search");
    expect(s.hits[0]?.cardCaveat).toBeTruthy();
  });

  it("describe is a strict superset of the search hit: the hit stubs, describe carries the full type", async () => {
    const s = (await codemode.search!({ query: "scout.searchProjects" })) as {
      hits: { id: string; signature?: string }[];
    };
    const hit = s.hits.find((h) => h.id === "scout.searchProjects")!;
    expect(hit.signature).toContain("top-level fields: codeReferences, meta, projects");
    expect(hit.signature).toContain('codemode.describe("scout.searchProjects")');
    expect(hit.signature).not.toContain("codeReferences?:");
    const d = (await codemode.describe!("scout.searchProjects")) as { signature: string };
    expect(d.signature).toContain("codeReferences?:");
  });

  it("describe on a skill: availableSections (same derivation as search hits) + skill.read usage", async () => {
    const skillId = "skills.stellar-dev.stellar-assets";
    const r = (await codemode.describe!(skillId)) as {
      ok: boolean;
      kind: string;
      availableSections: string[];
      usage: string;
      signature?: string;
    };
    expect(r.ok).toBe(true);
    expect(r.kind).toBe("skill");
    // Exactly the skill's cataloged section keys — the set search hits carry.
    const sectionIds = catalog.entries
      .filter((e) => e.kind === "skill-section" && e.id.startsWith(`${skillId}#`))
      .map((e) => e.id.slice(skillId.length + 1));
    expect(sectionIds.length).toBeGreaterThan(0);
    expect(r.availableSections.length).toBe(sectionIds.length);
    expect([...r.availableSections].sort()).toEqual([...sectionIds].sort());
    expect(r.usage).toContain(`codemode.skill.read("${skillId}", { sections: [...] })`);
    expect(r.usage).toContain("r.data.sections is an array of { section, content, url } in request order");
    // Skills are read-only: no callable signature, no schemas, no run usage.
    expect(r.signature).toBeUndefined();
    expect(r).not.toHaveProperty("inputSchema");
    expect(r).not.toHaveProperty("outputSchema");
    expect(r.usage).not.toContain("codemode.skill.run");
  });

  it("catalog() view carries no runnable flag on any entry", async () => {
    const view = (await codemode.catalog!()) as { entries: Record<string, unknown>[] };
    expect(view.entries.length).toBe(catalog.entries.length);
    expect(view.entries.every((e) => !("runnable" in e))).toBe(true);
  });

  it("describe on a skill section: parent skill id + section key + exact skill.read call", async () => {
    const section = catalog.entries.find((e) => e.kind === "skill-section")!;
    const hash = section.id.indexOf("#");
    const parentId = section.id.slice(0, hash);
    const key = section.id.slice(hash + 1);
    const r = (await codemode.describe!(section.id)) as {
      ok: boolean;
      kind: string;
      skillId: string;
      section: string;
      usage: string;
    };
    expect(r.ok).toBe(true);
    expect(r.kind).toBe("skill-section");
    expect(r.skillId).toBe(parentId);
    expect(r.section).toBe(key);
    expect(r.usage).toContain(`codemode.skill.read("${parentId}", { sections: ["${key}"] })`);
  });

  it("spec() returns the super spec with $refs resolved inline (upstream REQUEST_TYPES mirror)", async () => {
    const superSpec = {
      openapi: "3.1.0",
      paths: {
        "/scout/getThing": {
          get: { operationId: "scout.getThing", parameters: [{ $ref: "#/components/parameters/q" }] }
        }
      },
      components: { parameters: { q: { name: "q", in: "query" } } }
    };
    const withSpec = buildSandbox(catalog, skillSource, env, { superSpec });
    const spec = (await fnsOf(withSpec, "codemode").spec!()) as typeof superSpec;
    expect(spec.paths["/scout/getThing"]!.get.parameters[0]).toEqual({ name: "q", in: "query" });
    // Lazily resolved once, then cached — same object back on the second call.
    expect(await fnsOf(withSpec, "codemode").spec!()).toBe(spec);
  });

  it("spec() without a wired super spec answers with the standard failure envelope", async () => {
    const r = (await codemode.spec!()) as {
      ok: boolean;
      error: { service: string; kind: string; message: string };
    };
    expect(r.ok).toBe(false);
    expect(r.error.kind).toBe("error");
    expect(r.error.service).toBe("codemode");
    expect(r.error.message).toMatch(/super spec is not wired/i);
  });

  it("skill_read serves pinned source content", async () => {
    const r = (await codemode.skill_read!("skills.stellar-dev.stellar-assets", {})) as {
      ok: boolean;
      data: { content: string };
    };
    expect(r.ok).toBe(true);
    expect(r.data.content).toContain("#");
  });

  it("skill_read reports only exact catalog-declared build-authority roles", async () => {
    const reads: Array<{ id: string; roles: readonly string[] }> = [];
    const providers = buildSandbox(catalog, skillSource, env, {
      onSkillRead: (id, roles) => {
        reads.push({ id, roles });
      }
    });
    const fns = fnsOf(providers, "codemode");
    await fns.skill_read!("skills.definitely.not-a-skill", {});
    expect(reads).toEqual([]); // failed read: no signal
    await fns.search!("skill content");
    expect(reads).toEqual([]); // discovery is not a skill read
    await fns.skill_read!("skills.stellar-dev.stellar-smart-contracts", {});
    await fns.skill_read!("skills.stellar-dev.stellar-assets", {});
    expect(reads).toEqual([
      { id: "skills.stellar-dev.stellar-smart-contracts", roles: ["contract"] },
      { id: "skills.stellar-dev.stellar-assets", roles: [] }
    ]);
  });
});

describe("skill_read telemetry", () => {
  /** Capture the JSON lines logEvent writes to console.log. */
  async function captureSkillReadEvents(run: (fns: Record<string, Function>) => Promise<unknown>) {
    const events: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "skill_read") events.push(parsed);
      } catch {
        // not a telemetry line
      }
    });
    try {
      await run(fnsOf(buildSandbox(catalog, skillSource, env), "codemode") as Record<string, Function>);
    } finally {
      spy.mockRestore();
    }
    return events;
  }

  it("records a WHOLE read: shape, one retrieval, and a duration", async () => {
    const events = await captureSkillReadEvents((fns) =>
      fns.skill_read!("skills.stellar-dev.stellar-assets", {})
    );
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.id).toBe("skills.stellar-dev.stellar-assets");
    expect(e.shape).toBe("whole");
    expect(e.requested).toBe(0);
    expect(e.retrievals).toBe(1);
    expect(e.outcome).toBe("ok");
    expect(typeof e.ms).toBe("number");
    expect(["memo", "cache", "upstream"]).toContain(e.from);
  });

  it("distinguishes SECTION reads from whole reads — the question this exists to answer", async () => {
    const skillId = "skills.stellar-dev.stellar-smart-contracts";
    const events = await captureSkillReadEvents((fns) =>
      fns.skill_read!(skillId, { sections: ["project-setup", "contract-anatomy"] })
    );
    expect(events).toHaveLength(1);
    expect(events[0]!.shape).toBe("sections");
    expect(events[0]!.requested).toBe(2);
    // `##` sections come out of the SKILL.md body — one retrieval, not two.
    expect(events[0]!.retrievals).toBe(1);
  });

  it("counts one retrieval per companion FILE, which is what the concurrency fix bought", async () => {
    const events = await captureSkillReadEvents((fns) =>
      fns.skill_read!("skills.stellar-dev.stellar-smart-contracts", {
        sections: ["file:development.md", "file:testing.md"]
      })
    );
    expect(events[0]!.shape).toBe("files");
    expect(events[0]!.requested).toBe(2);
    expect(events[0]!.retrievals).toBe(3); // SKILL.md + the two companions
  });

  it("records failures without logging the untrusted id or error text", async () => {
    const invalidId = "skills.no.such-skill-sensitive";
    const events = await captureSkillReadEvents((fns) => fns.skill_read!(invalidId, {}));
    expect(events[0]!.outcome).toBe("error");
    expect(events[0]!.from).toBe("none");
    expect(events[0]!.id).toBeNull();
    expect(events[0]).not.toHaveProperty("error");
    expect(JSON.stringify(events[0])).not.toContain(invalidId);
  });

  it("records a TRANSPORT failure — the availability signal the posture depends on", async () => {
    // Real pin transport failures must log skill_read outcome:error rather than throw;
    // ARCHITECTURE.md relies on this event to observe upstream outages.
    const events: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "skill_read") events.push(parsed);
      } catch {
        // not a telemetry line
      }
    });
    try {
      // A source that resolves nothing: every pin fetch fails the way upstream
      // loss or a blocked colo egress would.
      const dead: SkillSource = async (pin) => {
        throw new Error(`could not fetch ${pin.url}: fetch failed`);
      };
      const fns = fnsOf(buildSandbox(catalog, dead, env), "codemode") as Record<string, Function>;
      const r = (await fns.skill_read!("skills.stellar-dev.stellar-assets", {})) as {
        ok: boolean;
      };
      expect(r.ok).toBe(false); // an ordinary envelope, never a throw
    } finally {
      spy.mockRestore();
    }
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.outcome).toBe("error");
    expect(e.id).toBe("skills.stellar-dev.stellar-assets");
    expect(e).not.toHaveProperty("error");
    expect(JSON.stringify(e)).not.toContain("could not fetch");
    expect(typeof e.ms).toBe("number");
  });

  it("logs raw finite fractional requestedLimit separately from floored effectiveLimit", async () => {
    const events: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "search") events.push(parsed);
      } catch {
        // ignore
      }
    });
    try {
      const fns = fnsOf(buildSandbox(catalog, skillSource, env), "codemode") as Record<string, Function>;
      const res = (await fns.search!({ query: "soroban", limit: 1.7 })) as { ok: boolean; hits: unknown[] };
      expect(res.ok).toBe(true);
      expect(res.hits).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
    expect(events).toHaveLength(1);
    expect(events[0]!.requestedLimit).toBe(1.7);
    expect(events[0]!.effectiveLimit).toBe(1);
  });

  it("preserves nonempty items.description when parent description is an empty string", () => {
    const rendered = jsonSchemaToType(
      {
        type: "object",
        properties: {
          items: {
            type: "array",
            description: "",
            items: { type: "string", description: "Row item note" }
          }
        }
      },
      "EmptyParentDesc"
    );
    expect(rendered).toContain("Row item note");
  });
});

describe("artifact_read ageMs and codemodeHelpers telemetry", () => {
  it("logs artifact ageMs on info and read hits, omits it on misses, and counts codemode helper dispatches lazily", async () => {
    const rawBucket = new MemoryR2Bucket();
    const bucket = rawBucket as unknown as R2Bucket;
    const createdAt = new Date(Date.now() - 12_000);
    const written = await putArtifact(bucket, "owner-age", {
      body: JSON.stringify({ rows: [1] }),
      mime: "application/json",
      capTokens: 6000,
      originalChars: 12,
      opLedger: [],
      catalogGeneratedAt: catalog.generatedAt,
      now: createdAt
    });
    if (!written.ok) throw new Error("unexpected skip");

    const helperCalls: string[] = [];
    const loadSpec = vi.fn(async () => ({ openapi: "3.1.0", paths: {} }));
    const events: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "artifact_read") events.push(parsed);
      } catch {
        // ignore
      }
    });
    try {
      const fns = fnsOf(
        buildSandbox(catalog, skillSource, env, {
          superSpec: loadSpec,
          onHelperCall: (helper) => helperCalls.push(helper),
          artifact: { bucket, owner: "owner-age" }
        }),
        "codemode"
      ) as Record<string, Function>;

      // Lazy spec loader must not run before codemode.spec() is called.
      await fns.search!({ query: "soroban", limit: 1 });
      await fns.describe!("scout.searchProjects");
      await fns.catalog!({ compact: true });
      await fns.catalog!({});
      expect(loadSpec).not.toHaveBeenCalled();

      await fns.spec!();
      expect(loadSpec).toHaveBeenCalledTimes(1);

      await fns.artifact_info!(written.artifact.id);
      await fns.artifact_read!(written.artifact.id);
      await fns.artifact_read!(crypto.randomUUID());
    } finally {
      spy.mockRestore();
    }

    expect(helperCalls).toEqual(["search", "describe", "catalogCompact", "catalogFull", "spec"]);
    const infoHit = events.find((e) => e.kind === "info" && e.hit === true);
    const readHit = events.find((e) => e.kind === "read" && e.hit === true);
    const readMiss = events.find((e) => e.kind === "read" && e.hit === false);
    expect(typeof infoHit?.ageMs).toBe("number");
    expect(infoHit!.ageMs as number).toBeGreaterThanOrEqual(10_000);
    expect(typeof readHit?.ageMs).toBe("number");
    expect(readHit!.ageMs as number).toBeGreaterThanOrEqual(10_000);
    expect(readMiss).not.toHaveProperty("ageMs");
  });

  it("omits artifact ageMs on future-skewed or malformed createdAt metadata", async () => {
    const rawBucket = new MemoryR2Bucket();
    const bucket = rawBucket as unknown as R2Bucket;

    const futureWritten = await putArtifact(bucket, "owner-skew", {
      body: JSON.stringify({ rows: [1] }),
      mime: "application/json",
      capTokens: 6000,
      originalChars: 12,
      opLedger: [],
      catalogGeneratedAt: catalog.generatedAt,
      now: new Date(Date.now() + 60_000)
    });
    if (!futureWritten.ok) throw new Error("unexpected skip");

    const malformedWritten = await putArtifact(bucket, "owner-skew", {
      body: JSON.stringify({ rows: [2] }),
      mime: "application/json",
      capTokens: 6000,
      originalChars: 12,
      opLedger: [],
      catalogGeneratedAt: catalog.generatedAt
    });
    if (!malformedWritten.ok) throw new Error("unexpected skip");
    for (const [key, stored] of rawBucket.objects.entries()) {
      if (key.endsWith(`/${malformedWritten.artifact.id}`)) {
        stored.customMetadata.createdAt = "not-a-date";
      }
    }

    const events: Record<string, unknown>[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line));
        if (parsed?.evt === "artifact_read") events.push(parsed);
      } catch {
        // ignore
      }
    });
    try {
      const fns = fnsOf(
        buildSandbox(catalog, skillSource, env, {
          artifact: { bucket, owner: "owner-skew" }
        }),
        "codemode"
      ) as Record<string, Function>;

      const futureInfo = (await fns.artifact_info!(futureWritten.artifact.id)) as { ok: boolean };
      const futureRead = (await fns.artifact_read!(futureWritten.artifact.id)) as { ok: boolean };
      const malformedInfo = (await fns.artifact_info!(malformedWritten.artifact.id)) as { ok: boolean };
      const malformedRead = (await fns.artifact_read!(malformedWritten.artifact.id)) as { ok: boolean };
      expect([futureInfo.ok, futureRead.ok, malformedInfo.ok, malformedRead.ok]).toEqual([true, true, true, true]);
    } finally {
      spy.mockRestore();
    }

    expect(events).toHaveLength(4);
    for (const event of events) {
      expect(event.hit).toBe(true);
      expect(event).not.toHaveProperty("ageMs");
    }
  });

  it("returns an error envelope instead of throwing when a lazy superSpec loader rejects", async () => {
    const helperCalls: string[] = [];
    const fns = fnsOf(
      buildSandbox(catalog, skillSource, env, {
        superSpec: async () => {
          throw new Error("internal-boom-secret");
        },
        onHelperCall: (helper) => helperCalls.push(helper)
      }),
      "codemode"
    ) as Record<string, Function>;

    const result = (await fns.spec!()) as { ok: boolean; error?: { service?: string; kind?: string; message?: string } };
    expect(helperCalls).toEqual(["spec"]);
    expect(result).toEqual({
      ok: false,
      error: {
        service: "codemode",
        kind: "error",
        message: "the unified super spec failed to load — use codemode.catalog() / codemode.search instead"
      }
    });
    expect(JSON.stringify(result)).not.toContain("internal-boom-secret");
  });

  it("caps per-call detail console logs across op, search, skill_read, and artifact_read without losing ledger totals", async () => {
    const budget = createDetailLogBudget();
    const opCalls: OpLedgerCall[] = [];
    const helperCalls: string[] = [];
    const readStats: Array<{ count: number; hits: number; bytes: number }> = [];
    const detailEvents: Array<Record<string, unknown>> = [];
    const postCapOpResults: Array<Record<string, unknown>> = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        const parsed = JSON.parse(String(line)) as Record<string, unknown>;
        if (["op", "search", "skill_read", "artifact_read"].includes(String(parsed.evt))) {
          detailEvents.push(parsed);
        }
      } catch {
        // Ignore non-JSON log lines.
      }
    });
    const fetchOk: FetchLike = async () =>
      Response.json({ success: true, data: { total: 1, items: [{ slug: "soroswap" }] } });
    const stubSkillSource: SkillSource = async () => ({
      text: "# Stub skill\nBody content.",
      from: "memo"
    });
    try {
      const providers = buildSandbox(catalog, stubSkillSource, env, {
        fetchImpl: fetchOk,
        onOpCall: (call) => opCalls.push(call),
        onHelperCall: (helper) => helperCalls.push(helper),
        artifact: { onReadStats: (stats) => readStats.push(stats) },
        detailLogBudget: budget
      });
      const lumenloop = fnsOf(providers, "lumenloop") as Record<string, Function>;
      const codemode = fnsOf(providers, "codemode") as Record<string, Function>;
      const skillEntry = catalog.entries.find((e) => e.kind === "skill")!;

      // Mix all four per-call detail log categories past SANDBOX_DETAIL_LOG_CAP.
      for (let i = 0; i < 30; i += 1) {
        await lumenloop.projects_search!({ query: "soroswap" });
      }
      for (let i = 0; i < 10; i += 1) {
        await codemode.search!({ query: "stellar" });
      }
      for (let i = 0; i < 5; i += 1) {
        await codemode.skill_read!(skillEntry.id);
      }
      for (let i = 0; i < 10; i += 1) {
        await codemode.artifact_read!("missing-id");
      }
      // Exercise op calls *after* the cap is exhausted to prove return envelopes
      // and host ledgers remain intact when detail logging is suppressed.
      for (let i = 0; i < 5; i += 1) {
        postCapOpResults.push((await lumenloop.projects_search!({ query: "soroswap" })) as Record<string, unknown>);
      }
    } finally {
      spy.mockRestore();
    }

    expect(detailEvents).toHaveLength(SANDBOX_DETAIL_LOG_CAP);
    expect(budget.emitted).toBe(SANDBOX_DETAIL_LOG_CAP);
    expect(budget.omitted).toBe(60 - SANDBOX_DETAIL_LOG_CAP);
    expect(postCapOpResults).toHaveLength(5);
    for (const res of postCapOpResults) {
      expect(res).toMatchObject({ ok: true });
    }
    // Host ledgers and hooks still record every single call accurately.
    expect(opCalls).toHaveLength(35);
    expect(opCalls.every((call) => call.outcome === "ok")).toBe(true);
    expect(helperCalls.filter((h) => h === "search")).toHaveLength(10);
    expect(readStats.at(-1)?.count).toBe(10);
  });

  it("still logs a failed call after successes have spent the detail-log cap, within a bounded allowance", async () => {
    const cap = 2;
    const budget = createDetailLogBudget(cap);
    const lines: Array<Record<string, unknown>> = [];
    const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        lines.push(JSON.parse(String(line)) as Record<string, unknown>);
      } catch {
        // Ignore non-JSON log lines.
      }
    });
    let upstreamDown = false;
    const fetchImpl: FetchLike = async () =>
      upstreamDown
        ? Response.json({ error: "forbidden" }, { status: 403 })
        : Response.json({ success: true, data: { total: 1, items: [{ slug: "soroswap" }] } });
    const deadSkillSource: SkillSource = async (pin) => {
      throw new Error(`could not fetch ${pin.url}: fetch failed`);
    };
    const lateFailures = 30;
    let calls = 0;
    try {
      const providers = buildSandbox(catalog, deadSkillSource, env, { fetchImpl, detailLogBudget: budget });
      const lumenloop = fnsOf(providers, "lumenloop") as Record<string, Function>;
      const codemode = fnsOf(providers, "codemode") as Record<string, Function>;
      for (let i = 0; i < cap + 3; i += 1, calls += 1) {
        await lumenloop.projects_search!({ query: "soroswap" });
      }
      upstreamDown = true;
      expect(await lumenloop.projects_search!({ query: "soroswap" })).toMatchObject({ ok: false });
      expect(await codemode.skill_read!("skills.stellar-dev.stellar-assets", {})).toMatchObject({ ok: false });
      calls += 2;
      for (let i = 0; i < lateFailures; i += 1, calls += 1) {
        await lumenloop.projects_search!({ query: "soroswap" });
      }
      upstreamDown = false;
      await lumenloop.projects_search!({ query: "soroswap" });
      calls += 1;
    } finally {
      spy.mockRestore();
    }

    const ops = lines.filter((line) => line.evt === "op");
    const failedOps = ops.filter((line) => line.outcome === "error");
    // The late failures are named, the allowance is bounded, and successes cannot use it.
    expect(failedOps[0]).toMatchObject({ id: "lumenloop.projects_search", outcome: "error" });
    expect(lines.filter((line) => line.evt === "skill_read")).toMatchObject([
      { id: "skills.stellar-dev.stellar-assets", outcome: "error" }
    ]);
    expect(failedOps.length).toBeLessThan(lateFailures);
    expect(ops.filter((line) => line.outcome === "ok")).toHaveLength(cap);
    expect(budget.emitted + budget.omitted).toBe(calls);
  });
});
