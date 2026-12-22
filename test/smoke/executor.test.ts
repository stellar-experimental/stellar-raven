/**
 * Offline workerd smoke tests for src/executor/run.ts (Dynamic Worker isolate via LOADER;
 * un-stubbed outbound fetches fail with 503 via test/smoke/vitest.config.ts).
 */
import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertExecutorEvidenceOperationIds,
  createExecuteRunner
} from "../../src/executor/run";
import { createDetailLogBudget } from "../../src/executor/providers";
import superSpec from "../../specs/super-spec.json";
import { loadCatalog } from "../../src/catalog/load";
import type { Catalog } from "../../src/catalog/types";
import {
  SOURCE_BASIS_MANIFEST_MAX_CHARS,
  SOURCE_BASIS_MARKER,
  SOURCE_METADATA_MARKER
} from "../../src/policy/source-basis";

// The cast bridges OAUTH_PROVIDER: workos.ts augments the global Env with
// it (injected at runtime by workers-oauth-provider), but the runners never
// touch it and the test env legitimately lacks it.
const run = createExecuteRunner(env as unknown as Env);
const runWithSmallBoundary = createExecuteRunner(env as unknown as Env, {
  modelBoundaryMaxTokens: 1000
});

function uniqueOwner(label: string): string {
  return `smoke-owner-${label}-${crypto.randomUUID()}`;
}

async function ownerPrefix(owner: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(owner));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `art/${hex.slice(0, 16)}/`;
}

async function artifactKeysFor(owner: string): Promise<string[]> {
  const listed = await env.ARTIFACTS.list({ prefix: await ownerPrefix(owner) });
  return listed.objects.map((o) => o.key);
}

function artifactIdFrom(text: string): string {
  const match = /artifact: id=([0-9a-f-]{36}) /.exec(text);
  if (!match?.[1]) throw new Error(`artifact id missing from:\n${text.slice(-2000)}`);
  return match[1];
}

function parseResultJsonWithMetadata(text: string): unknown {
  const boundary = `\n${SOURCE_METADATA_MARKER}`;
  const boundaryIndex = text.lastIndexOf(boundary);
  if (boundaryIndex < 0) throw new Error("expected a host source-metadata block");
  if (text.indexOf(boundary) !== boundaryIndex) {
    throw new Error("expected exactly one host source-metadata block");
  }
  return JSON.parse(text.slice(0, boundaryIndex));
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

const BIG_SECRET_RESULT_CODE = `async () => {
  const refused = await lumenloop.projects_get({});
  return {
    sourceUrl: "https://user:pass@example.test/path?secret=1#frag",
    refused,
    rows: Array.from({ length: 2500 }, (_, i) => ({
      i,
      nested: { envSecret: "smoke-test-lumenloop-key" },
      pad: "x".repeat(40)
    }))
  };
}`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("executor evidence operation catalog guard", () => {
  it("accepts every curated ID in the current exposed catalog", async () => {
    const catalog = await loadCatalog();
    expect(() => assertExecutorEvidenceOperationIds(catalog)).not.toThrow();
  });

  it("fails deterministically when a curated ID is missing", async () => {
    const catalog = await loadCatalog();
    const withoutDirectory: Catalog = {
      ...catalog,
      entries: catalog.entries.filter((entry) => entry.id !== "scout.searchRepos")
    };

    expect(() => assertExecutorEvidenceOperationIds(withoutDirectory)).toThrow(
      'Executor prior-art evidence operation "scout.searchRepos" is missing from the exposed catalog'
    );
  });

  it("fails deterministically when a curated ID resolves to the wrong kind", async () => {
    const catalog = await loadCatalog();
    const skill = catalog.entries.find((entry) => entry.kind === "skill");
    if (!skill) throw new Error("current catalog has no skill entry for the wrong-kind fixture");
    const wrongKind: Catalog = {
      ...catalog,
      entries: catalog.entries.map((entry) =>
        entry.id === "scout.searchRepos"
          ? { ...skill, id: "scout.searchRepos" }
          : entry
      )
    };

    expect(() => assertExecutorEvidenceOperationIds(wrongKind)).toThrow(
      'Executor prior-art evidence operation "scout.searchRepos" must resolve to an exposed operation, found kind "skill"'
    );
  });
});

describe("execute runner (real Dynamic Worker isolate)", () => {
  it("runs model code in a fresh isolate and returns its result", async () => {
    const outcome = await run("async (codemode) => 1 + 1");
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result).toBe("2");
      expect(outcome.operationSummary).toEqual({ total: 0, ok: 0, error: 0, softEmpty: 0 });
      expect(outcome.evidenceSummary).toEqual({
        kind: "none",
        skillRead: false,
        buildAuthoritySkillIds: [],
        buildAuthorityRoles: [],
        artifactReads: 0
      });
    }
  });

  it("writes an artifact only for a truncated result and stores redacted bytes before slicing", async () => {
    const owner = uniqueOwner("write");
    const outcome = await run(BIG_SECRET_RESULT_CODE, {
      artifactOwner: owner,
      requestId: "smoke-request",
      rayId: "smoke-ray"
    });
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.ok).toBe(true);
    expect(outcome.truncated).toBe(true);
    expect(outcome.result).toContain("--- SOURCE BASIS ---");
    expect(outcome.result).not.toContain("--- TRUNCATED ---");
    expect(outcome.result).toContain("artifact: id=");
    expect(outcome.result).toContain("lumenloop.projects_get=error/");
    expect(outcome.result).toContain("https://example.test/path");
    expect(outcome.sourceBasis?.artifact?.state).toBe("available");
    expect(outcome.sourceBasis?.shape).toMatchObject({ kind: "object", totalKeys: 3 });
    expect(outcome.sourceBasis?.shape).not.toHaveProperty("totalItems");
    expect(outcome.sourceBasis?.shape).not.toHaveProperty("stringChars");
    expect(outcome.operationSummary).toEqual({ total: 1, ok: 0, error: 1, softEmpty: 0 });
    expect(outcome.evidenceSummary.kind).toBe("service-inconclusive");

    const id = artifactIdFrom(outcome.result);
    const keys = await artifactKeysFor(owner);
    expect(keys.some((key) => key.endsWith(`/${id}`))).toBe(true);
    const key = keys.find((k) => k.endsWith(`/${id}`));
    if (!key) throw new Error("missing stored artifact key");
    const stored = await env.ARTIFACTS.get(key);
    const storedText = (await stored?.text()) ?? "";
    expect(storedText).not.toContain("smoke-test-lumenloop-key");
    expect(storedText).toContain("[REDACTED]");
    const storedPayload = JSON.parse(storedText) as { rows?: unknown[] };
    expect(storedPayload.rows).toHaveLength(2500);
    expect(storedPayload).not.toHaveProperty("encoding");
    expect(storedPayload).not.toHaveProperty("mime");
  });

  it("collects canonical URLs through nested ordinary containers without treating prose as canonical", async () => {
    const outcome = await run(`async () => ({
      research: [{ url: "https://research.example.test/item?tracking=1#section" }],
      docs: [{ url: "https://docs.example.test/guide" }],
      summary: "https://prose.example.test/not-a-canonical-field",
      padding: "x".repeat(30000)
    })`);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(true);
    expect(outcome.sourceBasis?.canonicalUrls).toEqual([
      "https://research.example.test/item",
      "https://docs.example.test/guide"
    ]);
  });

  it("does not let repeated raw URLs starve later distinct canonical fields", async () => {
    const outcome = await run(`async () => ({
      repeated: Array.from({ length: 20 }, () => ({ url: "https://repeat.example.test/item" })),
      sourceUrl: "https://source.example.test/report",
      docsUrl: "https://docs.example.test/guide",
      repoUrl: "https://github.com/stellar/stellar-core",
      websiteUrl: "https://website.example.test",
      padding: "x".repeat(30000)
    })`);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(true);
    expect(outcome.sourceBasis?.canonicalUrls).toEqual([
      "https://repeat.example.test/item",
      "https://source.example.test/report",
      "https://docs.example.test/guide",
      "https://github.com/stellar/stellar-core",
      "https://website.example.test/"
    ]);
  });

  it("excludes decorative/store URLs before the five-URL manifest cap", async () => {
    const outcome = await run(`async () => ({
      projects: [
        { logoUrl: "https://cdn.example.test/logo-1.png", storeUrl: "https://store.example.test/1", url: "https://project-1.example.test" },
        { avatarUrl: "https://cdn.example.test/avatar-2.png", imageUrl: "https://cdn.example.test/image-2.png", url: "https://project-2.example.test" },
        { iconUrl: "https://cdn.example.test/icon-3.png", bannerUrl: "https://cdn.example.test/banner-3.png", url: "https://project-3.example.test" }
      ],
      repoUrl: "https://github.com/stellar/stellar-core",
      docsUrl: "https://docs.example.test/guide",
      sourceUrl: "https://source.example.test/report",
      websiteUrl: "https://website.example.test",
      padding: "x".repeat(30000)
    })`);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.sourceBasis?.canonicalUrls).toEqual([
      "https://project-1.example.test/",
      "https://project-2.example.test/",
      "https://project-3.example.test/",
      "https://github.com/stellar/stellar-core",
      "https://docs.example.test/guide"
    ]);
  });

  it("upgrades shared references from non-URL to URL-bearing paths without dropping depth-cut aliases", async () => {
    const arrayAlias = await run(`async () => {
      const shared = ["https://canonical.example.test/a"];
      return { debug: shared, links: shared, padding: "x".repeat(30000) };
    }`);
    const depthAlias = await run(`async () => {
      const shared = { url: "https://deep.example.test/canonical" };
      return { a: { b: { c: { d: { e: shared } } } }, links: shared, padding: "x".repeat(30000) };
    }`);
    // First reached through a URL-keyed chain whose url leaf sits past the
    // depth cap; the shallow alias must still surface it (a urlLeaf=true visit
    // may not permanently mark the node as exhausted).
    const urlKeyedDepthAlias = await run(`async () => {
      const shared = { url: "https://deep-url-keyed.example.test/canonical" };
      return { a: { b: { c: { d: { links: shared } } } }, links: shared, padding: "x".repeat(30000) };
    }`);

    expect(arrayAlias.ok).toBe(true);
    expect(depthAlias.ok).toBe(true);
    expect(urlKeyedDepthAlias.ok).toBe(true);
    if (!arrayAlias.ok) throw new Error(arrayAlias.error);
    if (!depthAlias.ok) throw new Error(depthAlias.error);
    if (!urlKeyedDepthAlias.ok) throw new Error(urlKeyedDepthAlias.error);
    expect(arrayAlias.sourceBasis?.canonicalUrls).toEqual(["https://canonical.example.test/a"]);
    expect(depthAlias.sourceBasis?.canonicalUrls).toEqual(["https://deep.example.test/canonical"]);
    expect(urlKeyedDepthAlias.sourceBasis?.canonicalUrls).toEqual([
      "https://deep-url-keyed.example.test/canonical"
    ]);
  });

  it("keeps firestore, restore, and URI fields while excluding store and thumbnail links", async () => {
    const outcome = await run(`async () => ({
      firestoreUrl: "https://firestore.example.test/document",
      restoreUrl: "https://restore.example.test/backup",
      appStoreLink: "https://store.example.test/app",
      uri: "https://uri.example.test/resource",
      thumbnailUrl: "https://cdn.example.test/thumb.png",
      padding: "x".repeat(30000)
    })`);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.sourceBasis?.canonicalUrls).toEqual([
      "https://firestore.example.test/document",
      "https://restore.example.test/backup",
      "https://uri.example.test/resource"
    ]);
  });

  it("preserves root string/array URL collection and the depth-five traversal cap", async () => {
    const rootArray = await runWithSmallBoundary(
      `async () => ["https://root-array.example.test/a", "x".repeat(5000)]`
    );
    const rootString = await runWithSmallBoundary(
      `async () => "https://root-string.example.test/" + "x".repeat(5000)`
    );
    const depthSix = await runWithSmallBoundary(`async () => ({
      a: { b: { c: { d: { e: { url: "https://too-deep.example.test/a" } } } } },
      padding: "x".repeat(5000)
    })`);

    expect(rootArray.ok).toBe(true);
    expect(rootString.ok).toBe(true);
    expect(depthSix.ok).toBe(true);
    if (!rootArray.ok) throw new Error(rootArray.error);
    if (!rootString.ok) throw new Error(rootString.error);
    if (!depthSix.ok) throw new Error(depthSix.error);
    expect(rootArray.sourceBasis?.canonicalUrls).toEqual(["https://root-array.example.test/a"]);
    expect(rootArray.sourceBasis?.shape).toMatchObject({ kind: "array", totalItems: 2 });
    expect(rootArray.sourceBasis?.shape).not.toHaveProperty("totalKeys");
    expect(rootArray.sourceBasis?.shape).not.toHaveProperty("stringChars");
    expect(rootString.sourceBasis?.canonicalUrls?.[0]).toBe(
      `https://root-string.example.test/${"x".repeat(5000)}`
    );
    expect(rootString.sourceBasis?.shape).toMatchObject({ kind: "string", stringChars: 5033 });
    expect(rootString.sourceBasis?.shape).not.toHaveProperty("totalKeys");
    expect(rootString.sourceBasis?.shape).not.toHaveProperty("totalItems");
    expect(depthSix.sourceBasis?.canonicalUrls).toEqual([]);
  });

  it("does not write artifacts for non-truncated results, log truncation, or thrown errors", async () => {
    const owner = uniqueOwner("no-write");
    const before = await artifactKeysFor(owner);

    const small = await run("async () => ({ ok: true })", { artifactOwner: owner });
    expect(small.ok).toBe(true);
    if (small.ok) expect(small.truncated).toBe(false);

    const logHeavy = await run(`async () => {
      console.log("x".repeat(200000));
      return "ok";
    }`, { artifactOwner: owner });
    expect(logHeavy.ok).toBe(true);

    const thrown = await run(`async () => {
      throw new Error("x".repeat(100000));
    }`, { artifactOwner: owner });
    expect(thrown.ok).toBe(false);

    expect(await artifactKeysFor(owner)).toEqual(before);
  });

  it("keeps concurrent executes isolated across owners and operation ledgers on the cached runner", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.pathname.endsWith("/projects_search")) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        return Response.json({
          success: true,
          data: { total: 1, items: [{ slug: "alpha", match: { via: "meaning" } }] },
          meta: { untrusted: [".items[].slug"] }
        });
      }
      if (url.pathname.endsWith("/terms_list")) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return Response.json({
          success: true,
          data: { vocabulary: "categories", items: [{ value: "payments" }], total: 1 }
        });
      }
      return Response.json({ success: false, error: `unexpected ${url.pathname}` }, { status: 500 });
    });

    const ownerA = uniqueOwner("concurrent-a");
    const ownerB = uniqueOwner("concurrent-b");
    const [a, b] = await Promise.all([
      run(`async () => {
        const r = await lumenloop.projects_search({ query: "alpha" });
        return { label: "a", ok: r.ok, rows: Array.from({ length: 1800 }, (_, i) => ({ i, pad: "a".repeat(40) })) };
      }`, { artifactOwner: ownerA }),
      run(`async () => {
        const r = await lumenloop.terms_list({ vocabulary: "categories" });
        return { label: "b", ok: r.ok, rows: Array.from({ length: 1800 }, (_, i) => ({ i, pad: "b".repeat(40) })) };
      }`, { artifactOwner: ownerB })
    ]);

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    if (!a.ok) throw new Error(a.error);
    if (!b.ok) throw new Error(b.error);
    expect(a.sourceBasis?.calls.map((call) => call.op)).toEqual(["lumenloop.projects_search"]);
    expect(b.sourceBasis?.calls.map((call) => call.op)).toEqual(["lumenloop.terms_list"]);
    expect(a.operationSummary?.candidateEvidence).toBe(1);
    expect(b.operationSummary?.candidateEvidence).toBeUndefined();

    const idA = artifactIdFrom(a.result);
    const idB = artifactIdFrom(b.result);
    const keysA = await artifactKeysFor(ownerA);
    const keysB = await artifactKeysFor(ownerB);
    expect(keysA).toHaveLength(1);
    expect(keysB).toHaveLength(1);
    expect(keysA[0]).toContain(idA);
    expect(keysB[0]).toContain(idB);

    const metaA = (await env.ARTIFACTS.head(keysA[0]!))?.customMetadata;
    const metaB = (await env.ARTIFACTS.head(keysB[0]!))?.customMetadata;
    expect(metaA?.opLedger).toContain("lumenloop.projects_search");
    expect(metaA?.opLedger).not.toContain("lumenloop.terms_list");
    expect(metaB?.opLedger).toContain("lumenloop.terms_list");
    expect(metaB?.opLedger).not.toContain("lumenloop.projects_search");
  });

  it("classifies successful Scout repo searches as prior-art evidence", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (!url.pathname.endsWith("/api/repos/search")) {
        return Response.json({ error: `unexpected ${url.pathname}` }, { status: 500 });
      }
      return Response.json({
        repos: [{ fullName: "example/escrow", url: "https://github.com/example/escrow" }],
        meta: { counts: { returned: 1, total: 1 } }
      });
    });

    const outcome = await run(`async () => {
      const repos = await scout.searchRepos({ q: "escrow", limit: 1 });
      return { ok: repos.ok };
    }`);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.operationSummary).toMatchObject({
      total: 1,
      ok: 1,
      error: 0,
      softEmpty: 0,
      priorArtCandidates: 1
    });
    expect(outcome.operationSummary.candidateEvidence).toBeUndefined();
  });

  it.each([{ projects: [] }, { projects: [{ name: "Wallet" }] }])(
    "records a Scout failed-read warning as inconclusive even with rows: %j",
    async ({ projects }) => {
      const warning = "backend read failed: operation timed out";
      vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
        expect(url.pathname).toBe("/api/projects/search");
        return Response.json({
          projects,
          meta: { counts: { returned: projects.length, total: projects.length }, warnings: [warning] }
        });
      });

      const outcome = await run(`async () => {
        const r = await scout.searchProjects({ q: "wallet", limit: 1 });
        return r.ok ? { ok: true, projects: r.data.projects } : { ok: false, error: r.error };
      }`);

      expect(outcome.ok).toBe(true);
      if (!outcome.ok) throw new Error(outcome.error);
      expect(parseResultJsonWithMetadata(outcome.result)).toMatchObject({
        ok: false,
        error: { service: "scout", kind: "error", status: 200, message: warning }
      });
      expect(outcome.sourceBasis?.calls[0]?.reason).toBe("timeout");
      expect(outcome.operationSummary).toEqual({ total: 1, ok: 0, error: 1, softEmpty: 0 });
      expect(outcome.evidenceSummary.kind).toBe("service-inconclusive");
    }
  );

  it("preserves allowlisted source metadata after a compact sandbox projection", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      expect(url.pathname).toBe("/api/repos/search");
      return Response.json({
        repos: [{ fullName: "example/escrow", url: "https://github.com/example/escrow" }],
        meta: {
          generatedAt: "2026-08-26T12:00:00Z",
          counts: { returned: 1, total: 9 },
          matchMode: "strict",
          privateDetail: "must-not-propagate"
        }
      });
    });

    const outcome = await run(`async () => {
      const r = await scout.searchRepos({ q: "escrow", limit: 1 });
      return r.ok ? r.data.repos.map((repo) => repo.fullName) : [];
    }`);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(false);
    expect(parseResultJsonWithMetadata(outcome.result)).toEqual(["example/escrow"]);
    expect(outcome.result).toContain(SOURCE_METADATA_MARKER);
    expect(outcome.result).not.toContain(SOURCE_BASIS_MARKER);
    expect(outcome.result).toContain(
      'scout.searchRepos data.meta.generatedAt="2026-08-26T12:00:00Z"'
    );
    expect(outcome.result).toContain("data.meta.counts.total=9");
    expect(outcome.result).toContain('data.meta.matchMode="strict"');
    expect(outcome.result).not.toContain("privateDetail");
    expect(outcome.sourceBasis?.sourceMetadata).toHaveLength(3);
  });

  it("appends the observation time and candidate marker to a compact ok result", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      expect(url.pathname).toBe("/v1/tools/documents_search");
      return Response.json({
        success: true,
        data: { documents: [{ id: "doc-1", title: "A grounded result", match: { via: "meaning" } }], total: 1 },
        meta: { untrusted: [".documents[].title"] }
      });
    });

    const outcome = await run(`async () => {
      const r = await lumenloop.documents_search({ query: "grounded", match: "meaning", limit: 1 });
      return r.ok ? r.data.documents.map((doc) => doc.title) : [];
    }`);

    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.ok).toBe(true);
    expect(outcome.truncated).toBe(false);
    expect(outcome.result.startsWith(`["A grounded result"]\n${SOURCE_METADATA_MARKER}\n`)).toBe(true);
    expect(outcome.result).toContain(
      "calls: lumenloop.documents_search=ok/"
    );
    expect(outcome.result).toContain("[caveat: unverified-match] (totals ok=1 (1 with caveat)");
    expect(outcome.result).toMatch(/\nobservedAt: \d{4}-\d{2}-\d{2}T[\d:.]+Z\n/);
    expect(outcome.sourceBasis?.truncated).toBe(false);
    expect(outcome.operationSummary).toMatchObject({ caveats: 1, candidateEvidence: 1 });
  });

  it("marks the document a research query names by identifier, in the envelope, the footer, and the outcome", async () => {
    const base = "https://raw.githubusercontent.com/stellar/stellar-protocol/master/ecosystem";
    vi.stubGlobal("fetch", async () =>
      Response.json({
        results: [
          { source: "sep", url: `${base}/sep-0043.md`, title: "SEP-43", content: "interface" },
          { source: "sep", url: `${base}/sep-0060.md`, title: "SEP-60", content: "cites SEP-43" }
        ],
        meta: { counts: { returned: 2, total: null } }
      })
    );

    const outcome = await run(`async () => {
      const named = await scout.searchResearch({ q: "SEP-43 standard", limit: 2 });
      return { ok: named.ok, caveat: named.caveat, exactRows: named.exactRows };
    }`);

    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.result).toContain('"caveat":"unverified-match"');
    expect(outcome.result).toContain('"exactRows":[{"index":0,"key":"sep-0043"}]');
    expect(outcome.result).toContain("scout.searchResearch=ok/");
    expect(outcome.result).toContain("[caveat: unverified-match; exact: sep-0043]");
    expect(outcome.operationSummary).toMatchObject({ caveats: 1, candidateEvidence: 1, exactEvidence: 1 });
    expect(outcome.exactEvidence).toEqual([
      { op: "scout.searchResearch", rows: [{ key: "sep-0043", url: `${base}/sep-0043.md` }] }
    ]);

    const unnamed = await run(`async () => {
      const r = await scout.searchResearch({ q: "SEP-9999", limit: 2 });
      return { ok: r.ok, exact: "exactRows" in r };
    }`);
    if (!unnamed.ok) throw new Error(unnamed.error);
    expect(unnamed.result).toContain('"exact":false');
    expect(unnamed.exactEvidence).toBeUndefined();
    expect(unnamed.operationSummary.exactEvidence).toBeUndefined();
  });

  it("treats bare-code getTokenIntegrations candidates as actionable data while keeping empty candidates caveated and extracting scfReadAt", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.pathname === "/api/tokens/integrations") {
        const token = url.searchParams.get("token");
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
        return Response.json({
          edges: null,
          summary: null,
          meta: {
            generatedAt: "2026-11-30T20:11:25.697Z",
            asOf: null,
            token: { query: token, resolvedTokenId: null, matchedBy: "code", candidates: [] }
          }
        });
      }
      if (url.pathname === "/api/projects/scf-rounds") {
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
      return Response.json({ error: `unexpected ${url.pathname}` }, { status: 500 });
    });

    const bare = await run(`async () => {
      const r = await scout.getTokenIntegrations({ token: "USDC" });
      return {
        ok: r.ok,
        hasCaveat: "caveat" in r,
        asOfBasis: r.asOfBasis,
        candidates: r.ok ? r.data.meta.token.candidates.length : 0
      };
    }`);
    expect(bare.ok).toBe(true);
    if (!bare.ok) throw new Error(bare.error);
    expect(parseResultJsonWithMetadata(bare.result)).toEqual({
      ok: true,
      hasCaveat: false,
      asOfBasis: "observed",
      candidates: 1
    });
    expect(bare.result).not.toContain("caveat: no-rows");
    expect(bare.operationSummary).toMatchObject({ total: 1, ok: 1, error: 0, softEmpty: 0, evidenceData: 1 });
    expect(bare.operationSummary.caveats).toBeUndefined();
    expect(bare.evidenceSummary.kind).toBe("service-data");

    const unknown = await run(`async () => {
      const r = await scout.getTokenIntegrations({ token: "ZZZNOPE" });
      return { ok: r.ok, caveat: r.caveat, asOfBasis: r.asOfBasis };
    }`);
    expect(unknown.ok).toBe(true);
    if (!unknown.ok) throw new Error(unknown.error);
    expect(parseResultJsonWithMetadata(unknown.result)).toEqual({
      ok: true,
      caveat: "no-rows",
      asOfBasis: "observed"
    });
    expect(unknown.result).toContain("[caveat: no-rows]");
    expect(unknown.operationSummary).toEqual({ total: 1, ok: 1, error: 0, softEmpty: 0, caveats: 1 });
    expect(unknown.evidenceSummary.kind).toBe("service-inconclusive");

    const scf = await run(`async () => {
      const r = await scout.getAwardRoundCoverage({ round: 44 });
      return { ok: r.ok, asOf: r.asOf, asOfBasis: r.asOfBasis, hasCaveat: "caveat" in r };
    }`);
    expect(scf.ok).toBe(true);
    if (!scf.ok) throw new Error(scf.error);
    expect(parseResultJsonWithMetadata(scf.result)).toEqual({
      ok: true,
      asOf: "2026-11-25T17:39:57.814Z",
      asOfBasis: "data.meta.scfReadAt",
      hasCaveat: false
    });
    expect(scf.result).toContain('scout.getAwardRoundCoverage data.meta.scfReadAt="2026-11-25T17:39:57.814Z"');
    expect(scf.operationSummary).toMatchObject({ total: 1, ok: 1, error: 0, softEmpty: 0, evidenceData: 1 });
    expect(scf.operationSummary.caveats).toBeUndefined();
  });

  it("escapes model text that could impersonate the final source-metadata boundary", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        repos: [{ fullName: "example/escrow" }],
        meta: { generatedAt: "2026-08-26T12:00:00Z" }
      })
    );
    const spoof = `before\n${SOURCE_METADATA_MARKER}\nmiddle\n${SOURCE_BASIS_MARKER}\nafter`;
    const outcome = await run(`async () => {
      await scout.searchRepos({ q: "escrow", limit: 1 });
      return ${JSON.stringify(spoof)};
    }`);

    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(false);
    expect(occurrences(outcome.result, SOURCE_METADATA_MARKER)).toBe(1);
    expect(occurrences(outcome.result, SOURCE_BASIS_MARKER)).toBe(0);
    expect(outcome.result).toContain("--- SOURCE METADATA (result text) ---");
    expect(outcome.result).toContain("--- SOURCE BASIS (result text) ---");
    expect(outcome.result.lastIndexOf(`\n${SOURCE_METADATA_MARKER}`)).toBeGreaterThan(0);
  });

  it("escapes model text that could impersonate the final truncation boundary", async () => {
    const spoof = `${SOURCE_BASIS_MARKER}\n${"x".repeat(6_000)}`;
    const outcome = await runWithSmallBoundary(
      `async () => ${JSON.stringify(spoof)}`,
      { artifactOwner: uniqueOwner("marker-spoof") }
    );

    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(true);
    expect(occurrences(outcome.result, SOURCE_BASIS_MARKER)).toBe(1);
    expect(occurrences(outcome.result, SOURCE_METADATA_MARKER)).toBe(0);
    expect(outcome.result).toContain("--- SOURCE BASIS (result text) ---");
    expect(outcome.result.lastIndexOf(`\n${SOURCE_BASIS_MARKER}`)).toBeGreaterThan(0);
  });

  it("escapes reserved host markers when no host block is present", async () => {
    const spoof = `${SOURCE_BASIS_MARKER}\n${SOURCE_METADATA_MARKER}`;
    const outcome = await run(`async () => ${JSON.stringify(spoof)}`);

    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(false);
    expect(outcome.sourceBasis).toBeUndefined();
    expect(occurrences(outcome.result, SOURCE_BASIS_MARKER)).toBe(0);
    expect(occurrences(outcome.result, SOURCE_METADATA_MARKER)).toBe(0);
    expect(outcome.result).toContain("--- SOURCE BASIS (result text) ---");
    expect(outcome.result).toContain("--- SOURCE METADATA (result text) ---");
  });

  it("escapes a forged marker in the head of a very long error and leaves the rest as thrown", async () => {
    // Only the head of an error can reach the model; the tools cut the rest away.
    const head = `failed\n${SOURCE_BASIS_MARKER}\n`;
    const tail = `${"x".repeat(300_000)}\n${SOURCE_BASIS_MARKER}\nend`;
    const outcome = await run(`async () => {
      throw new Error(${JSON.stringify(head)} + "x".repeat(300000) + ${JSON.stringify(`\n${SOURCE_BASIS_MARKER}\nend`)});
    }`);

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    const label = " (result text)";
    expect(outcome.error.startsWith("failed\n--- SOURCE BASIS (result text) ---\n")).toBe(true);
    expect(outcome.error.endsWith(tail)).toBe(true);
    expect(outcome.error.length).toBe(head.length + tail.length + label.length);
  });

  it("derives narrow and conditional recovery advice from the attempted-operation graph", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.pathname.endsWith("/api/builders")) {
        return Response.json({
          builders: [{ displayName: "Example Builder", githubUsername: "example" }],
          meta: { counts: { returned: 1, total: 1 } }
        });
      }
      if (url.pathname.endsWith("/v1/tools/projects_search")) {
        return Response.json({
          success: true,
          data: { total: 1, items: [{ slug: "example", match: { via: "meaning" } }] },
          meta: { untrusted: [".items[].slug"] }
        });
      }
      if (url.pathname.endsWith("/api/projects/search")) {
        return Response.json({
          projects: [{ name: "Example", slug: "example" }],
          meta: { counts: { returned: 1, total: 1 } }
        });
      }
      if (url.pathname.endsWith("/v1/tools/documents_search")) {
        return Response.json({
          success: true,
          data: {
            documents: [{ id: "article", title: "Example Builder", match: { via: "meaning" } }],
            total: 1
          },
          meta: { untrusted: [".documents[].title"] }
        });
      }
      if (url.pathname.endsWith("/v1/tools/terms_list")) {
        return Response.json({
          success: true,
          data: { vocabulary: "categories", items: [{ value: "defi" }], total: 1 }
        });
      }
      if (url.pathname.includes("/discovery/v1/search/")) {
        return Response.json([
          { path: "docs/example", content: "## Example\nExact official wording", metadata: { title: "Example" } }
        ]);
      }
      if (url.pathname.includes("/discovery/v1/page/")) {
        return Response.json({ path: "docs/example", content: "# Example\nExact official wording, whole page." });
      }
      return Response.json({ error: `unexpected ${url.pathname}` }, { status: 500 });
    });

    const narrow = await run(`async () => {
      const builders = await scout.getBuilders({ q: "Example Builder", limit: 1 });
      return { ok: builders.ok };
    }`);
    expect(narrow.ok).toBe(true);
    if (!narrow.ok) throw new Error(narrow.error);
    expect(narrow.recoveryHint?.mode).toBe("narrow-only");
    expect(narrow.recoveryHint?.sourceOperations).toEqual(["scout.getBuilders"]);
    expect(narrow.recoveryHint?.candidates.map((candidate) => candidate.id)).toEqual([
      "lumenloop.documents_search",
      "scout.searchResearch"
    ]);

    const failedAlternative = await run(`async () => {
      const [builders, research] = await Promise.all([
        scout.getBuilders({ q: "Example Builder", limit: 1 }),
        scout.searchResearch({ q: "Example Builder", limit: 1 })
      ]);
      return { buildersOk: builders.ok, researchOk: research.ok };
    }`);
    expect(failedAlternative.ok).toBe(true);
    if (!failedAlternative.ok) throw new Error(failedAlternative.error);
    expect(failedAlternative.operationSummary).toMatchObject({ ok: 1, error: 1 });
    expect(failedAlternative.recoveryHint?.mode).toBe("narrow-only");
    expect(failedAlternative.recoveryHint?.sourceOperations).toEqual(["scout.getBuilders"]);
    expect(failedAlternative.recoveryHint?.candidates.map((candidate) => candidate.id)).toEqual([
      "lumenloop.documents_search"
    ]);

    const lumenloopDirectory = await run(`async () => {
      const directory = await lumenloop.projects_search({ query: "Example Builder", limit: 1 });
      return { directoryOk: directory.ok };
    }`);
    expect(lumenloopDirectory.ok).toBe(true);
    if (!lumenloopDirectory.ok) throw new Error(lumenloopDirectory.error);
    expect(lumenloopDirectory.operationSummary?.candidateEvidence).toBe(1);
    expect(lumenloopDirectory.recoveryHint?.mode).toBe("narrow-only");
    expect(lumenloopDirectory.recoveryHint?.sourceOperations).toEqual([
      "lumenloop.projects_search"
    ]);
    expect(lumenloopDirectory.recoveryHint?.candidates.map((candidate) => candidate.id)).toEqual([
      "lumenloop.documents_search",
      "scout.searchProjects",
      "scout.searchResearch"
    ]);

    const scoutDirectory = await run(`async () => {
      const projects = await scout.searchProjects({ query: "Example Builder", limit: 1 });
      return { projectsOk: projects.ok };
    }`);
    expect(scoutDirectory.ok).toBe(true);
    if (!scoutDirectory.ok) throw new Error(scoutDirectory.error);
    // A keyword project match is not a candidate lane; only a semantic or corrected match mode is.
    expect(scoutDirectory.operationSummary?.candidateEvidence).toBeUndefined();
    expect(scoutDirectory.recoveryHint?.mode).toBe("narrow-only");
    expect(scoutDirectory.recoveryHint?.sourceOperations).toEqual(["scout.searchProjects"]);
    expect(scoutDirectory.recoveryHint?.candidates.map((candidate) => candidate.id)).toEqual([
      "lumenloop.documents_search",
      "scout.searchResearch",
      "scout.searchRepos"
    ]);

    const broadened = await run(`async () => {
      const [builders, semantic] = await Promise.all([
        scout.getBuilders({ q: "Example Builder", limit: 1 }),
        lumenloop.documents_search({ query: "Example Builder", match: "meaning", limit: 1 })
      ]);
      return { buildersOk: builders.ok, semanticOk: semantic.ok };
    }`);
    expect(broadened.ok).toBe(true);
    if (!broadened.ok) throw new Error(broadened.error);
    expect(broadened.operationSummary?.candidateEvidence).toBe(1);
    expect(broadened.recoveryHint?.mode).toBe("conditional-alternatives");
    expect(broadened.recoveryHint?.sourceOperations).toEqual([
      "lumenloop.documents_search"
    ]);
    expect(broadened.recoveryHint?.candidates.map((candidate) => candidate.id)).toEqual([
      "scout.searchResearch",
      "stellarDocs.search_docs",
      "lumenloop.knowledge_search"
    ]);

    const docsOnly = await run(`async () => {
      const docs = await stellarDocs.search_docs({ query: "exact official wording", hitsPerPage: 1 });
      return { docsOk: docs.ok };
    }`);
    expect(docsOnly.ok).toBe(true);
    if (!docsOnly.ok) throw new Error(docsOnly.error);
    expect(docsOnly.operationSummary?.candidateEvidence).toBeUndefined();
    expect(docsOnly.recoveryHint?.mode).toBe("conditional-alternatives");
    expect(docsOnly.recoveryHint?.sourceOperations).toEqual(["stellarDocs.search_docs"]);
    expect(docsOnly.recoveryHint?.candidates.map((candidate) => candidate.id)).toEqual([
      "scout.searchResearch",
      "lumenloop.documents_search",
      "stellarDocs.search_meeting_notes"
    ]);
    // The whole-page read rides beside the three alternatives, not among them.
    expect(docsOnly.recoveryHint?.detail).toEqual([
      {
        target: "stellarDocs.get_doc_page",
        sourceOperations: ["stellarDocs.search_docs"],
        keys: ["path"]
      }
    ]);

    // Once the same execute reads a page, no pointer remains and the alternatives are unchanged.
    const searchThenRead = await run(`async () => {
      const docs = await stellarDocs.search_docs({ query: "exact official wording", hitsPerPage: 1 });
      const page = await stellarDocs.get_doc_page({ path: "/docs/example" });
      return { docsOk: docs.ok, pageOk: page.ok };
    }`);
    expect(searchThenRead.ok).toBe(true);
    if (!searchThenRead.ok) throw new Error(searchThenRead.error);
    expect(searchThenRead.recoveryHint?.detail).toBeUndefined();
    expect(searchThenRead.recoveryHint?.mode).toBe("conditional-alternatives");
    expect(searchThenRead.recoveryHint?.candidates.map((candidate) => candidate.id)).toEqual([
      "scout.searchResearch",
      "lumenloop.documents_search",
      "stellarDocs.search_meeting_notes"
    ]);

    const unprofiledOp = await run(`async () => {
      const [builders, terms] = await Promise.all([
        scout.getBuilders({ q: "Example Builder", limit: 1 }),
        lumenloop.terms_list({ vocabulary: "categories" })
      ]);
      return { buildersOk: builders.ok, termsOk: terms.ok };
    }`);
    expect(unprofiledOp.ok).toBe(true);
    if (!unprofiledOp.ok) throw new Error(unprofiledOp.error);
    expect(unprofiledOp.operationSummary?.candidateEvidence).toBeUndefined();
    expect(unprofiledOp.recoveryHint).toBeUndefined();
  });

  it("ownerless truncated results get a generic unavailable artifact line with no auth-mode wording", async () => {
    const outcome = await run(BIG_SECRET_RESULT_CODE);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(true);
    expect(outcome.result).toContain("artifact: absent (unavailable)");
    const artifactLine = outcome.result.split("\n").find((line) => line.startsWith("artifact:")) ?? "";
    expect(artifactLine).not.toMatch(/admin|dev|local|oauth/i);
  });

  it("reads artifacts inside the sandbox for the same owner, rejects other owners, and caps read loops", async () => {
    const owner = uniqueOwner("read");
    const written = await run(BIG_SECRET_RESULT_CODE, { artifactOwner: owner });
    expect(written.ok).toBe(true);
    if (!written.ok) throw new Error(written.error);
    const id = artifactIdFrom(written.result);

    const sameOwner = await run(`async () => {
      const r = await codemode.artifact.read("${id}");
      return {
        ok: r.ok,
        count: r.data.rows.length,
        firstSecret: r.data.rows[0].nested.envSecret
      };
    }`, { artifactOwner: owner });
    expect(sameOwner.ok).toBe(true);
    if (sameOwner.ok) {
      expect(JSON.parse(sameOwner.result)).toEqual({
        ok: true,
        count: 2500,
        firstSecret: "[REDACTED]"
      });
      expect(sameOwner.evidenceSummary.artifactReads).toBe(1);
      expect(sameOwner.artifactReadBytes).toBeGreaterThan(24_000);
    }

    const wrongOwner = await run(`async () => {
      const r = await codemode.artifact.read("${id}");
      return { ok: r.ok, kind: r.error.kind, message: r.error.message };
    }`, { artifactOwner: uniqueOwner("wrong") });
    expect(wrongOwner.ok).toBe(true);
    if (wrongOwner.ok) {
      expect(JSON.parse(wrongOwner.result)).toEqual({
        ok: false,
        kind: "error",
        message: "artifact not found"
      });
    }

    const capped = await run(`async () => {
      let last = null;
      for (let i = 0; i < 5; i++) last = await codemode.artifact.read("${id}");
      return { ok: last.ok, message: last.error.message };
    }`, { artifactOwner: owner });
    expect(capped.ok).toBe(true);
    if (capped.ok) {
      expect(JSON.parse(capped.result)).toEqual({
        ok: false,
        message: "artifact read cap exceeded: max 4 reads per execute"
      });
      expect(capped.evidenceSummary.artifactReads).toBe(5);
      expect(capped.artifactReadBytes).toBeGreaterThan(24_000 * 4);
    }
  });

  // Sentinel sits near the tail of the oversized result so recovering it proves artifact continuation.
  describe("artifact continuation recovers a lost tail through the artifact store", () => {
    const SENTINEL = "RAVEN-TAIL-SENTINEL-7f3a";
    // `tailNote` is serialized LAST, so the model boundary cuts it first.
    const TAIL_SENTINEL_CODE = `async () => ({
      rows: Array.from({ length: 900 }, (_, i) => ({ i, pad: "y".repeat(24) })),
      tailNote: "${SENTINEL}"
    })`;

    it("loses the tail at the boundary, then recovers it via info + read + a bounded projection", async () => {
      const owner = uniqueOwner("continuation");
      const first = await run(TAIL_SENTINEL_CODE, { artifactOwner: owner });
      expect(first.ok).toBe(true);
      if (!first.ok) throw new Error(first.error);

      expect(first.truncated).toBe(true);
      expect(first.result).toContain("--- SOURCE BASIS ---");
      expect(first.result).not.toContain(SENTINEL);
      const id = artifactIdFrom(first.result);
      expect(first.sourceBasis?.artifact?.state).toBe("available");

      const continuation = await run(`async () => {
        const meta = await codemode.artifact.info("${id}");
        if (!meta.ok) return { stage: "info", ok: false, error: meta.error };
        const r = await codemode.artifact.read("${id}");
        if (!r.ok) return { stage: "read", ok: false, error: r.error };
        return {
          stage: "projection",
          ok: true,
          tail: r.data.tailNote,
          rowCount: r.data.rows.length,
          bytes: meta.data.bytes,
          originalChars: meta.data.originalChars
        };
      }`, { artifactOwner: owner });
      expect(continuation.ok).toBe(true);
      if (!continuation.ok) throw new Error(continuation.error);

      const projection = JSON.parse(continuation.result) as {
        stage: string;
        ok: boolean;
        tail: string;
        rowCount: number;
        bytes: number;
        originalChars: number;
      };
      expect(projection.stage).toBe("projection");
      expect(projection.originalChars).toBeGreaterThan(24_000);
      expect(projection.bytes).toBeGreaterThan(24_000);
      expect(projection.rowCount).toBe(900);
      expect(projection.tail).toBe(SENTINEL);
      expect(continuation.truncated).toBe(false);
      expect(continuation.result).not.toContain("--- SOURCE BASIS ---");
      expect(continuation.evidenceSummary.artifactReads).toBe(1);
      expect(continuation.artifactReadBytes).toBeGreaterThan(24_000);
      expect(continuation.evidenceSummary?.kind).toBe("artifact-data");
    });

    it("keeps every recovery failure fail-closed: missing, expired, oversized, and wrong-level reads", async () => {
      const owner = uniqueOwner("continuation-failures");

      // Missing: a well-formed id that was never written stays not-found.
      const missing = await run(`async () => {
        const r = await codemode.artifact.read("${crypto.randomUUID()}");
        return { ok: r.ok, kind: r.error.kind, message: r.error.message };
      }`, { artifactOwner: owner });
      expect(missing.ok).toBe(true);
      if (missing.ok) {
        expect(JSON.parse(missing.result)).toEqual({
          ok: false,
          kind: "error",
          message: "artifact not found"
        });
      }

      // Expired: an object whose stored expiresAt has passed reads as not-found,
      // through info AND read (TTL is enforced on metadata, not on listing).
      const expiredId = crypto.randomUUID();
      const body = '{"a":1}';
      await env.ARTIFACTS.put(`${await ownerPrefix(owner)}${expiredId}`, body, {
        customMetadata: {
          createdAt: "2020-01-01T00:00:00.000Z",
          expiresAt: "2020-01-08T00:00:00.000Z",
          bytes: "7",
          sha256: "0".repeat(64),
          mime: "application/json",
          requestId: "smoke-expired",
          rayId: "smoke-expired",
          capTokens: "6000",
          originalChars: "30000",
          opLedger: "{}",
          catalogGeneratedAt: "2020-01-01T00:00:00.000Z"
        }
      });
      const expired = await run(`async () => {
        const meta = await codemode.artifact.info("${expiredId}");
        const r = await codemode.artifact.read("${expiredId}");
        return { infoOk: meta.ok, infoMessage: meta.error.message, readOk: r.ok, readMessage: r.error.message };
      }`, { artifactOwner: owner });
      expect(expired.ok).toBe(true);
      if (expired.ok) {
        expect(JSON.parse(expired.result)).toEqual({
          infoOk: false,
          infoMessage: "artifact not found",
          readOk: false,
          readMessage: "artifact not found"
        });
      }

      // Oversized: past ARTIFACT_MAX_BYTES nothing is stored, and the source
      // basis says so instead of advertising an unreadable handle.
      const oversized = await run(
        'async () => ({ pad: "z".repeat(2_200_000) })',
        { artifactOwner: uniqueOwner("continuation-oversized") }
      );
      expect(oversized.ok).toBe(true);
      if (!oversized.ok) throw new Error(oversized.error);
      expect(oversized.truncated).toBe(true);
      expect(oversized.result).toContain("artifact: skipped (size-cap)");
      expect(oversized.result).not.toContain("artifact: id=");

      // Wrong-level read: the artifact read result goes through the same
      // fail-loud guard as every service call — no second successful shape.
      const written = await run(TAIL_SENTINEL_CODE, { artifactOwner: owner });
      expect(written.ok).toBe(true);
      if (!written.ok) throw new Error(written.error);
      const id = artifactIdFrom(written.result);
      const wrongLevel = await run(`async () => {
        const r = await codemode.artifact.read("${id}");
        let pointer = "";
        try {
          r.tailNote; // wrong level — must throw a pointer at r.data.tailNote
        } catch (e) {
          pointer = String(e && e.message);
        }
        return { ok: r.ok, viaData: r.data.tailNote, pointer };
      }`, { artifactOwner: owner });
      expect(wrongLevel.ok).toBe(true);
      if (wrongLevel.ok) {
        const parsed = JSON.parse(wrongLevel.result) as { ok: boolean; viaData: string; pointer: string };
        expect(parsed.ok).toBe(true);
        expect(parsed.viaData).toBe(SENTINEL);
        expect(parsed.pointer).toContain("r.data.tailNote");
      }
    });
  });

  it("sandbox has NO network: fetch() rejects (globalOutbound: null)", async () => {
    const outcome = await run(`async () => {
      try {
        await fetch("https://example.com");
        return { fetched: true };
      } catch (e) {
        return { fetched: false, message: String(e && e.message) };
      }
    }`);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const parsed = JSON.parse(outcome.result) as { fetched: boolean; message: string };
      expect(parsed.fetched).toBe(false);
      expect(parsed.message.length).toBeGreaterThan(0);
    }
  });

  it("a build-excluded op has NO sandbox fn — calling it fails loudly (ADR-0003)", async () => {
    const outcome = await run(`async () => {
      try {
        await scout.submitPartnerListing({});
        return { threw: false };
      } catch (e) {
        return { threw: true, message: String(e && e.message) };
      }
    }`);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const parsed = JSON.parse(outcome.result) as { threw: boolean; message: string };
      expect(parsed.threw).toBe(true); // unknown name — nothing uncallable exists
    }
  });

  it("guards a FAILED envelope: r.data warns undefined, writes go through", async () => {
    // An arg-validation refusal produces the { ok: false } envelope entirely offline.
    const outcome = await run(`async () => {
      const r = await lumenloop.projects_get({}); // missing required project
      const dataIsUndefined = r.data === undefined; // logs the [envelope] warning
      r.note = "write-through ok"; // decorating the envelope stays legal
      return { dataIsUndefined, note: r.note };
    }`);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(parseResultJsonWithMetadata(outcome.result))
        .toEqual({ dataIsUndefined: true, note: "write-through ok" });
      expect(outcome.sourceBasis?.calls[0]?.reason).toBe("invalid-args: project");
      expect(outcome.logs.join("\n")).toContain("[envelope] lumenloop.projects_get");
    }
  });

  it("guards a SUCCESSFUL envelope: payload reads on the envelope throw a r.data.* pointer", async () => {
    // One stubbed upstream response → a real { ok: true, data } envelope
    // through the actual lumenloop adapter + guard prelude, no live traffic.
    // Host-side adapters run in this isolate, so the global stub reaches them.
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      expect(url.href).toBe("https://api.lumenloop.com/v1/tools/projects_search");
      return Response.json({
        success: true,
        data: { total: 1, items: [{ slug: "smoke-project", match: { via: "words" } }] },
        meta: { untrusted: [".items[].slug"] }
      });
    });
    const outcome = await run(`async () => {
      const dir = await lumenloop.projects_search({ query: "smoke" });
      let payloadReadError = "";
      try {
        dir.items; // wrong level — must throw a pointer at dir.data.items
      } catch (e) {
        payloadReadError = String(e && e.message);
      }
      return { ok: dir.ok, viaData: dir.data.total, payloadReadError };
    }`);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result).toContain(SOURCE_METADATA_MARKER);
      expect(outcome.result).not.toContain(SOURCE_BASIS_MARKER);
      const parsed = parseResultJsonWithMetadata(outcome.result) as {
        ok: boolean;
        viaData: number;
        payloadReadError: string;
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.viaData).toBe(1);
      expect(parsed.payloadReadError).toContain("r.data.items");
    }
  });

  it("serializes guarded object payloads across the real Dynamic Worker RPC boundary", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      expect(url.href).toBe("https://api.lumenloop.com/v1/tools/projects_search");
      return Response.json({
        success: true,
        data: { total: 1, items: [{ slug: "smoke-project", match: { via: "words" } }] },
        meta: { untrusted: [".items[].slug"] }
      });
    });

    const outcome = await run(`async () => {
      const r = await lumenloop.projects_search({ query: "smoke" });
      return { raw: r, payload: r.data, slugs: r.data.items.map((project) => project.slug) };
    }`);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    const parsed = parseResultJsonWithMetadata(outcome.result) as {
      raw: { ok: boolean; data: { total: number; items: { slug: string; match: { via: string } }[] } };
      payload: { total: number; items: { slug: string; match: { via: string } }[] };
      slugs: string[];
    };
    expect(parsed.raw).toEqual({
      ok: true,
      data: { total: 1, items: [{ slug: "smoke-project", match: { via: "words" } }] },
      asOf: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      asOfBasis: "observed"
    });
    expect(parsed.payload).toEqual({ total: 1, items: [{ slug: "smoke-project", match: { via: "words" } }] });
    expect(parsed.slugs).toEqual(["smoke-project"]);
  });

  it("guards a skill.read result: reading .content points to data.content", async () => {
    const outcome = await run(`async () => {
      const skill = await codemode.skill.read("skills.stellar-dev.stellar-assets");
      let dataReadError = "";
      try {
        skill.content; // wrong level: content lives under data
      } catch (e) {
        dataReadError = String(e && e.message);
      }
      return { ok: skill.ok, hasContent: typeof skill.data.content === "string", dataReadError };
    }`);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const parsed = JSON.parse(outcome.result) as {
        ok: boolean;
        hasContent: boolean;
        dataReadError: string;
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.hasContent).toBe(true);
      expect(parsed.dataReadError).toContain("use r.data.content");
      expect(outcome.evidenceSummary.kind).toBe("skill-content");
    }
  });

  it("returns skill sections and errors in service-call envelopes across RPC", async () => {
    const outcome = await run(`async () => {
      const id = "skills.stellar-dev.stellar-assets";
      const whole = await codemode.skill.read(id);
      if (!whole.ok) throw new Error(whole.error.message);
      const key = whole.data.availableSections[0];
      const section = await codemode.skill.read(id, { sections: [key] });
      const unknownSection = await codemode.skill.read(id, { sections: ["missing-section"] });
      const unknownId = await codemode.skill.read("skills.missing.id");
      return { keys: Object.keys(whole), url: whole.data.url, section, unknownSection, unknownId };
    }`);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    const result = JSON.parse(outcome.result);
    expect(result.keys).toEqual(["ok", "data"]);
    expect(result.section.ok).toBe(true);
    expect(result.section.data.sections).toHaveLength(1);
    expect(result.section.data.url).toBe(result.url);
    expect(result.section.data.sections[0].url).toBe(result.url);
    for (const error of [result.unknownSection, result.unknownId]) {
      expect(Object.keys(error)).toEqual(["ok", "error"]);
      expect(error).toMatchObject({ ok: false, error: { service: "skills", kind: "error" } });
    }
  });

  it("appends the sandbox globals hint to an 'is not defined' error", async () => {
    const outcome = await run(`async () => { return nope.doThing(); }`);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error).toMatch(/is not defined/);
      expect(outcome.error).toContain("the only globals available in the sandbox are:");
      expect(outcome.error).toContain("lumenloop");
      expect(outcome.error).toContain("codemode");
      expect(outcome.errorName).toBe("ReferenceError");
    }
  });

  it("classifies a real TypeError, a model-thrown Error, and a load failure by errorName", async () => {
    // The class comes from the runtime's own message forms, so the real runtime pins them.
    const typeError = await run(`async () => { const x = null; return x.y; }`);
    expect(typeError.ok).toBe(false);
    if (!typeError.ok) expect(typeError.errorName).toBe("TypeError");

    const thrown = await run(`async () => { throw new Error("plain-boom"); }`);
    expect(thrown.ok).toBe(false);
    if (!thrown.ok) {
      expect(thrown.errorName).toBe("other");
      expect(thrown.error).toContain("plain-boom");
      expect(thrown.error).not.toContain("the only globals available");
    }

    const load = await run(`async () => { const x: number = 1; return x; }`);
    expect(load.ok).toBe(false);
    if (!load.ok) expect(load.errorName).toBe("SyntaxError");
  });

  it("turns each mechanical script failure into a hint that says how to fix it", async () => {
    for (const [code, fix] of [
      [`async () => { return await scout.notAnOperation({}); }`, "operation ids are exact-match"],
      [`async () => { return (await fetch("https://example.com")).status; }`, "the sandbox has no network"],
      [`async () => { const x: number = 1; return x; }`, "plain JavaScript"],
      [`async () => { return await Promise.all({ a: 1 }); }`, "\`Promise.all\` takes an array"]
    ] as const) {
      const outcome = await run(code);
      expect(outcome.ok, code).toBe(false);
      if (!outcome.ok) expect(outcome.error, code).toContain(fix);
    }
  });

  it("in-sandbox discovery works offline: codemode.search + catalog() + skill.read", async () => {
    const outcome = await run(`async () => {
      const found = await codemode.search("projects search");
      const catalog = await codemode.catalog();
      const skill = await codemode.skill.read("skills.stellar-dev.stellar-assets");
      return {
        topHit: found.ok ? found.hits[0]?.id ?? null : null,
        confidence: found.ok ? found.confidence : null,
        recoveryMetadata: found.ok ? found.recoveryMetadata : null,
        allCallable: catalog.entries.every((e) => !("policy" in e)), // ADR-0003: no policy layer
        skillOk: skill.ok === true && skill.data.availableSections.length > 0
      };
    }`);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      const parsed = JSON.parse(outcome.result) as {
        topHit: string | null;
        confidence: { hitCount: number; topScoreGap: number | null } | null;
        recoveryMetadata: { serviceFilterExcludedSkills: unknown[] } | null;
        allCallable: boolean;
        skillOk: boolean;
      };
      expect(parsed.topHit).toBe("lumenloop.projects_search");
      expect(parsed.confidence?.hitCount).toBeGreaterThan(0);
      const gap = parsed.confidence?.topScoreGap;
      expect(gap === null || gap === undefined || gap >= 0).toBe(true);
      expect(parsed.recoveryMetadata?.serviceFilterExcludedSkills).toEqual([]);
      expect(parsed.allCallable).toBe(true);
      expect(parsed.skillOk).toBe(true);
      expect(outcome.evidenceSummary.kind).toBe("skill-content");
    }
  });

  it("captures console output as shaped logs", async () => {
    const outcome = await run(`async () => {
      console.log("smoke line one");
      console.error("smoke line two");
      return "done";
    }`);
    expect(outcome.ok).toBe(true);
    const joined = outcome.logs.join("\n");
    expect(joined).toContain("smoke line one");
    expect(joined).toContain("smoke line two");
  });

  it("surfaces sandbox throws as { ok: false } with the error text", async () => {
    const outcome = await run(`async () => { throw new Error("smoke-kaboom"); }`);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error).toContain("smoke-kaboom");
      expect(outcome.operationSummary).toEqual({ total: 0, ok: 0, error: 0, softEmpty: 0 });
      expect(outcome.evidenceSummary).toEqual({
        kind: "none",
        skillRead: false,
        buildAuthoritySkillIds: [],
        buildAuthorityRoles: [],
        artifactReads: 0
      });
    }
  });
});

describe("skills are read-only at the real worker boundary (ADR-0012)", () => {
  it("exposes codemode.skill.read and no codemode.skill.run", async () => {
    const outcome = await run(`async () => ({
      read: typeof codemode.skill.read,
      run: typeof codemode.skill.run,
      keys: Object.keys(codemode.skill)
    })`);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(JSON.parse(outcome.result)).toEqual({ read: "function", run: "undefined", keys: ["read"] });
  });
});

describe("execute runner: unawaited provider call (codemode 0.5.5 compatibility)", () => {
  it("an unawaited provider call does not break the run", async () => {
    const outcome = await run(`async () => { codemode.search("x"); return 1; }`);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      // A footer may follow the value; the first line is exactly the returned value.
      expect(outcome.result.split("\n")[0]).toBe("1");
    }
  });
});

describe("execute argument normalization and failure-reason footers", () => {
  it("does not append a failure footer for a compact soft-empty result", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "unknown project" }, { status: 404 }));
    const outcome = await runWithSmallBoundary(`async () => {
      const r = await scout.getHackathon({ slug: "unknown" });
      return { ok: r.ok, kind: r.error.kind };
    }`);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.result).toBe('{"ok":false,"kind":"soft-empty"}');
    expect(outcome.truncated).toBe(false);
    expect(outcome.sourceBasis).toBeUndefined();
  });

  it.each([
    { name: "existing source alias", args: { source: "cap, sep" }, ok: true, wire: "cap,sep", reason: undefined },
    { name: "unknown source", args: { sources: "cap,unknown" }, ok: false, wire: undefined, reason: "invalid-args: sources" }
  ] as const)("executes the documented comma form: $name", async ({ args, ok, wire, reason }) => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (wire !== undefined) expect(url.searchParams.get("sources")).toBe(wire);
      expect(url.searchParams.has("source")).toBe(false);
      return Response.json({ results: [{ id: "cap-1" }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    const outcome = await runWithSmallBoundary(`async () => {
      const r = await scout.searchResearch(${JSON.stringify({ q: "base reserve", ...args })});
      return { ok: r.ok };
    }`);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.result).toContain(`"ok":${ok}`);
    expect(fetchMock).toHaveBeenCalledTimes(ok ? 1 : 0);
    if (!ok) expect(outcome.sourceBasis?.calls[0]?.reason).toBe(reason);
  });

  it("keeps a rejection reason after truncation drops its branch", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1000);
    const outcome = await runWithSmallBoundary(`async () => {
      const rejected = await scout.searchResearch({ q: "base reserve", sources: ["unknown"] });
      return { pad: "x".repeat(6000), rejected };
    }`);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(true);
    expect(outcome.result.slice(0, 4000)).not.toContain('"rejected"');
    expect(outcome.result.split("\n").find((line) => line.startsWith("calls:"))).toBe(
      "calls: scout.searchResearch=error/0ms [invalid-args: sources] (totals ok=0 error=1 soft-empty=0)"
    );
  });

  it.each([
    { name: "filtered HTTP failure", timeout: false, pad: true, reason: "http-404" },
    { name: "filtered timeout", timeout: true, pad: true, reason: "timeout" },
    { name: "compact filtered HTTP failure", timeout: false, pad: false, reason: "http-404" }
  ])("keeps the reason for $name", async ({ timeout, pad, reason }) => {
    vi.spyOn(Date, "now").mockReturnValue(1000);
    vi.stubGlobal("fetch", async () => {
      if (timeout) throw new DOMException("timeout https://example.test/?key=smoke-test-lumenloop-key", "TimeoutError");
      return Response.json({ error: "private upstream body https://example.test/?key=smoke-test-lumenloop-key" }, { status: 404 });
    });
    const outcome = await runWithSmallBoundary(`async () => {
      const docs = [];
      const d = await lumenloop.documents_get({ document: "doc-123" });
      if (d.ok) docs.push(d.data);
      return { docs${pad ? ', pad: "x".repeat(6000)' : ""} };
    }`);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.truncated).toBe(pad);
    expect(outcome.result).toContain('"docs":[]');
    expect(outcome.result.split("\n").find((line) => line.startsWith("calls:"))).toBe(
      `calls: lumenloop.documents_get=error/0ms [${reason}] (totals ok=0 error=1 soft-empty=0)`
    );
    const marker = pad ? "--- SOURCE BASIS ---" : "--- SOURCE METADATA ---";
    expect(outcome.result).toContain(marker);
    expect(outcome.result).not.toContain("private upstream body");
    expect(outcome.result).not.toContain("example.test");
    expect(outcome.result).not.toContain("smoke-test-lumenloop-key");
    const block = outcome.result.slice(outcome.result.lastIndexOf(marker));
    expect(block.length).toBeLessThanOrEqual(SOURCE_BASIS_MANIFEST_MAX_CHARS);
  });

  it("normalizes canonical numeric strings and exact-origin or slash-less docs paths inside execute", async () => {
    const seenBodies: unknown[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      seenBodies.push(body);
      if (new URL(url).hostname === "api.mintlify.com") {
        return Response.json({ path: "docs/build/smart-contracts", content: "# Smart Contracts\nBody" });
      }
      return Response.json({ success: true, data: { items: [], total: 0 } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await runWithSmallBoundary(`async () => {
      const okNum = await lumenloop.projects_search({ query: "soroban", limit: "5" });
      const badNum = await lumenloop.projects_search({ query: "soroban", limit: "05" });
      const okSlashless = await stellarDocs.get_doc_page({ path: "docs/build/smart-contracts" });
      const okOrigin = await stellarDocs.get_doc_page({ path: "https://developers.stellar.org/docs/build/smart-contracts" });
      const badOrigin = await stellarDocs.get_doc_page({ path: "https://evil.example/docs/build/smart-contracts" });
      return {
        okNum: okNum.ok,
        badNum: badNum.ok,
        okSlashless: okSlashless.ok,
        okOrigin: okOrigin.ok,
        badOrigin: badOrigin.ok
      };
    }`);
    if (!outcome.ok) throw new Error(outcome.error);
    expect(outcome.result).toContain('{"okNum":true,"badNum":false,"okSlashless":true,"okOrigin":true,"badOrigin":false}');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(seenBodies).toEqual([
      { query: "soroban", limit: 5 },
      { path: "docs/build/smart-contracts" },
      { path: "docs/build/smart-contracts" }
    ]);
  });
});

describe("audit hardening regressions (2026-12-08)", () => {
  it("reports non-Error and empty-message throws as ok: false with preserved logs while keeping genuine return undefined ok: true", async () => {
    const undef = await run(`async () => { return undefined; }`);
    expect(undef.ok).toBe(true);
    if (undef.ok) expect(undef.result).toBe("undefined");

    const cases = [
      { label: "string", code: `async () => { console.log("seen"); throw "boom"; }`, match: /boom/ },
      { label: "empty-string", code: `async () => { console.log("seen"); throw ""; }`, match: /empty string/ },
      { label: "zero", code: `async () => { console.log("seen"); throw 0; }`, match: /0/ },
      { label: "plain-object", code: `async () => { console.log("seen"); throw { a: 1 }; }`, match: /"a":1/ },
      { label: "empty-Error", code: `async () => { console.log("seen"); throw new Error(""); }`, match: /Error/ },
      { label: "null", code: `async () => { console.log("seen"); throw null; }`, match: /null/ },
      { label: "undefined", code: `async () => { console.log("seen"); throw undefined; }`, match: /undefined/ },
      {
        label: "mutating-message-getter",
        code: `async () => { console.log("seen"); let n = 0; const e = new Error("x"); Object.defineProperty(e, "message", { get() { return ++n === 1 ? "first-read" : ""; } }); throw e; }`,
        match: /first-read/
      },
      {
        label: "throwing-message-getter",
        code: `async () => { console.log("seen"); const e = new Error("x"); Object.defineProperty(e, "message", { get() { throw new Error("getter-boom"); } }); throw e; }`,
        match: /Error/
      },
      {
        label: "throwing-instanceof-proxy",
        code: `async () => { console.log("seen"); const p = new Proxy({}, { getPrototypeOf() { throw new Error("proto-boom"); } }); throw p; }`,
        match: /\{\}/
      },
      {
        label: "uninspectable-proxy",
        code: `async () => { console.log("seen"); const p = new Proxy({}, { getPrototypeOf() { throw new Error("p"); }, ownKeys() { throw new Error("k"); }, get() { throw new Error("g"); } }); throw p; }`,
        match: /unprintable thrown value/
      },
      {
        label: "inherited-name-setter",
        code: `async () => { console.log("seen"); Object.defineProperty(Error.prototype, "name", { set() { throw new Error("setter-hijack"); }, get() { return "CustomError"; }, configurable: true }); throw new Error("kept-message"); }`,
        match: /kept-message/
      }
    ];
    for (const c of cases) {
      const out = await run(c.code);
      expect(out.ok, c.label).toBe(false);
      if (!out.ok) {
        expect(out.error, c.label).toMatch(c.match);
        expect(out.logs, c.label).toEqual(["seen"]);
      }
    }

    // Lexical isolation: wrapper helper names must not leak as free bindings into user code.
    const freeNames = await run(
      `async () => ({ run: typeof __run, err: typeof __Error, json: typeof __JSON, str: typeof __String, fn: typeof __fn })`
    );
    expect(freeNames.ok).toBe(true);
    if (freeNames.ok) {
      expect(JSON.parse(freeNames.result)).toEqual({
        run: "undefined",
        err: "undefined",
        json: "undefined",
        str: "undefined",
        fn: "undefined"
      });
    }
  });

  it("does not classify failed or ownerless artifact.read calls as artifact-data evidence", async () => {
    const ownerless = await run(`async () => codemode.artifact.read("${crypto.randomUUID()}")`);
    expect(ownerless.ok).toBe(true);
    if (ownerless.ok) {
      expect(ownerless.evidenceSummary.kind).toBe("none");
      expect(ownerless.evidenceSummary.artifactReads).toBe(1);
    }

    const missing = await run(
      `async () => codemode.artifact.read("${crypto.randomUUID()}")`,
      { artifactOwner: "owner-audit-test" }
    );
    expect(missing.ok).toBe(true);
    if (missing.ok) {
      expect(missing.evidenceSummary.kind).toBe("none");
      expect(missing.evidenceSummary.artifactReads).toBe(1);
    }
  });

  it("prepends a leading truncation + artifact-id notice on truncated results so tail clips stay informed", async () => {
    const out = await runWithSmallBoundary(
      `async () => ({ pad: "x".repeat(8000) })`,
      { artifactOwner: "owner-leading-notice" }
    );
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.truncated).toBe(true);
      const firstLine = out.result.split("\n")[0] ?? "";
      expect(firstLine).toMatch(/^\[TRUNCATED ~\d+ tok -> \d+; artifact=[0-9a-f-]+; see SOURCE BASIS at end\]$/);
      expect(out.result).toContain("\n--- SOURCE BASIS ---\n");
    }
  });

  it("tracks codemodeHelpers counts on both ok and failed executes while lazy-loading codemode.spec()", async () => {
    const okRun = await run(`async () => {
      const s = await codemode.spec();
      await codemode.search({ query: "soroban", limit: 2 });
      await codemode.describe("scout.searchProjects");
      await codemode.catalog({ compact: true });
      await codemode.catalog({ service: "stellarOrg" });
      return Object.keys(s.paths).sort();
    }`);
    expect(okRun.ok).toBe(true);
    if (okRun.ok) {
      const expectedPaths = Object.keys(superSpec.paths).sort();
      expect(expectedPaths.length).toBeGreaterThan(0);
      expect(JSON.parse(okRun.result)).toEqual(expectedPaths);
      expect(okRun.codemodeHelpers).toEqual({
        spec: 1,
        catalogFull: 1,
        catalogCompact: 1,
        describe: 1,
        search: 1
      });
    }

    const failedRun = await run(`async () => {
      await codemode.describe("scout.searchProjects");
      await codemode.describe("lumenloop.projects_search");
      throw new Error("after-describe");
    }`);
    expect(failedRun.ok).toBe(false);
    if (!failedRun.ok) {
      expect(failedRun.codemodeHelpers).toEqual({
        spec: 0,
        catalogFull: 0,
        catalogCompact: 0,
        describe: 2,
        search: 0
      });
    }
  });

  it("handles concurrent first executes on a fresh runner without duplicate verification failures", async () => {
    const fresh = createExecuteRunner(env as unknown as Env);
    const [first, second] = await Promise.all([
      fresh("async () => ({ call: 1 })"),
      fresh("async () => ({ call: 2 })")
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(JSON.parse(first.result)).toEqual({ call: 1 });
      expect(JSON.parse(second.result)).toEqual({ call: 2 });
    }
  });

  it("caps per-execute detail logs and emits execute_detail_logs_capped only when omitted > 0", async () => {
    const captureEvents = async (code: string) => {
      const events: Array<Record<string, unknown>> = [];
      const spy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
        try {
          events.push(JSON.parse(String(line)) as Record<string, unknown>);
        } catch {
          // Ignore non-JSON log lines.
        }
      });
      try {
        const outcome = await run(code);
        return { outcome, events };
      } finally {
        spy.mockRestore();
      }
    };

    const small = await captureEvents(`async () => {
      await codemode.search({ query: "stellar" });
      return { ok: true };
    }`);
    expect(small.outcome.ok).toBe(true);
    expect(small.events.filter((e) => e.evt === "search")).toHaveLength(1);
    expect(small.events.filter((e) => e.evt === "execute_detail_logs_capped")).toHaveLength(0);

    const heavy = await captureEvents(`async () => {
      for (let i = 0; i < 50; i += 1) {
        await codemode.search({ query: "stellar" });
      }
      return { done: 50 };
    }`);
    expect(heavy.outcome.ok).toBe(true);
    expect(heavy.outcome.codemodeHelpers?.search).toBe(50);
    expect(heavy.events.filter((e) => e.evt === "search")).toHaveLength(40);
    expect(heavy.events.filter((e) => e.evt === "execute_detail_logs_capped")).toEqual([
      { evt: "execute_detail_logs_capped", cap: 40, emitted: 40, omitted: 10 }
    ]);

    // A shared per-request detailLogBudget caps detail logs across multiple execute calls
    // (batched /mcp requests and multi-execute /playground/chat turns).
    const sharedBudget = createDetailLogBudget();
    const sharedEvents: Array<Record<string, unknown>> = [];
    const sharedSpy = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      try {
        sharedEvents.push(JSON.parse(String(line)) as Record<string, unknown>);
      } catch {
        // Ignore non-JSON log lines.
      }
    });
    try {
      const first = await run(
        `async () => {
          for (let i = 0; i < 25; i += 1) {
            await codemode.search({ query: "stellar" });
          }
          return { batch: 1 };
        }`,
        undefined,
        sharedBudget
      );
      const second = await run(
        `async () => {
          for (let i = 0; i < 25; i += 1) {
            await codemode.search({ query: "stellar" });
          }
          return { batch: 2 };
        }`,
        undefined,
        sharedBudget
      );
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      expect(first.codemodeHelpers?.search).toBe(25);
      expect(second.codemodeHelpers?.search).toBe(25);
    } finally {
      sharedSpy.mockRestore();
    }
    expect(sharedEvents.filter((e) => e.evt === "search")).toHaveLength(40);
    expect(sharedEvents.filter((e) => e.evt === "execute_detail_logs_capped")).toEqual([
      { evt: "execute_detail_logs_capped", cap: 40, emitted: 40, omitted: 10 }
    ]);
  });
});
