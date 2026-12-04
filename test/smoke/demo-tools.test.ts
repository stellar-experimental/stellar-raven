import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDemoTools, evidenceLabel, evidenceOutcome } from "../../src/demo/tools";
import { createDemoToolBudget, type DemoToolBudget } from "../../src/demo/budget";
import { prepareDemoStep } from "../../src/demo/steps";
import type { DemoFrame } from "../../src/demo/frames";
import type { ExecuteRunner } from "../../src/executor/run";
import { EXECUTE_DESCRIPTION, SEARCH_CARD_DESCRIPTION_CHARS } from "../../src/mcp/tools";
import { CORROBORATION_GUARD } from "../../src/policy/corroboration";

type ToolWithExecute = {
  execute: (args: Record<string, unknown>) => Promise<unknown>;
};

it("gives the Playground the complete description with the contradictory clause removed", () => {
  const built = buildDemoTools({ env: env as unknown as Env, emit: () => {} });
  expect(built.tools.execute).toMatchObject({ description: EXECUTE_DESCRIPTION });
  expect(EXECUTE_DESCRIPTION).not.toContain("purely factual questions use docs first");
});

it("tells the Playground model its own search default, not the public one", () => {
  const built = buildDemoTools({ env: env as unknown as Env, emit: () => {} });
  const search = built.tools.search as unknown as { inputSchema: { shape: { limit: { description?: string } } } };
  expect(search.inputSchema.shape.limit.description).toBe("Maximum number of hits to return (default 5, max 50).");
});

afterEach(() => {
  vi.restoreAllMocks();
});

function makeTools(budget?: DemoToolBudget, runExecute?: ExecuteRunner) {
  const frames: DemoFrame[] = [];
  const built = buildDemoTools({
    env: env as unknown as Env,
    emit: (frame) => frames.push(frame),
    budget,
    runExecute
  });
  return {
    frames,
    budgetReport: built.budgetReport,
    search: built.tools.search as ToolWithExecute,
    execute: built.tools.execute as ToolWithExecute
  };
}

describe("demo tools at the worker boundary", () => {
  it("reports empty successful collections separately from service data", () => {
    expect(
      evidenceOutcome({
        ok: true,
        operationSummary: { total: 1, ok: 1, error: 0, softEmpty: 0 },
        evidenceSummary: {
          kind: "service-inconclusive",
          skillRead: false,
          artifactReads: 0
        }
      })
    ).toBe("empty-success");
  });

  it.each([
    [{ total: 1, ok: 1, error: 0, softEmpty: 0 }, "service-no-rows"],
    [{ total: 1, ok: 0, error: 0, softEmpty: 1 }, "service-soft-empty"],
    [{ total: 2, ok: 0, error: 2, softEmpty: 0 }, "service-error"],
    [{ total: 3, ok: 1, error: 1, softEmpty: 1 }, "service-no-rows+soft-empty+error"]
  ] as const)("labels service evidence without rows by outcome: %j", (operations, label) => {
    const evidence = { kind: "service-inconclusive", skillRead: false, artifactReads: 0 } as const;
    expect(evidenceLabel({ ...operations }, evidence)).toBe(label);
    expect(evidenceLabel({ ...operations }, { ...evidence, kind: "service-data" })).toBe("service-data");
  });

  it("displays short-name directory advice without adding it to ranked hits", async () => {
    const { search } = makeTools();
    const result = (await search.execute({
      query: "freighter",
      limit: 5
    })) as {
      hits: Array<{ id: string; score: number; tier: string }>;
      total: number;
      truncated: boolean;
      widerCandidates: Array<{ id: string; lane: string; basis: string }>;
      nextSteps: string;
    };
    expect(result.hits.map(({ id, score, tier }) => ({ id, score, tier }))).toEqual([
      { id: "skills.stellar-dev.dapp", score: 75, tier: "gated" },
      { id: "stellarDocs.search_wallet_dapp_docs", score: 75, tier: "gated" }
    ]);
    expect(result.total).toBe(2);
    expect(result.truncated).toBe(false);
    expect(result.widerCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "scout.searchProjects",
          lane: "directory",
          basis: "short-query-directory"
        })
      ])
    );
    expect(result.nextSteps).toContain("Use the advisory directory candidate");
  });

  it("retains bounded broad guidance after a zero-hit name lookup", async () => {
    const { search } = makeTools();
    const result = (await search.execute({ query: "hypertron", limit: 5 })) as {
      hits: unknown[];
      nextSteps: string;
    };
    expect(result.hits).toEqual([]);
    expect(result.nextSteps).toContain("Use the advisory directory candidate");
    expect(result.nextSteps).toContain("use one relevant broad advisory for a bounded pass");
  });

  it("projects exact-ID recovery with the full compacted shape and MCP-compatible telemetry", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { search } = makeTools();
      const baseline = (await search.execute({
        query: "builder directory",
        limit: 5
      })) as { hits: Array<{ id: string }> };
      const result = (await search.execute({
        query: "builder directory",
        limit: 5,
        recoverFrom: ["scout.getBuilders"],
        reason: "empty"
      })) as {
        hits: Array<{ id: string }>;
        total: number;
        truncated: boolean;
        recovery: Array<{
          from: string;
          id: string;
          service: string;
          relation: string;
          reasons: string[];
          lane: string;
          description: string;
          signature?: string;
          outputKeys?: string[];
          outputItemKeys?: Record<string, string[]>;
        }>;
        widerCandidates: unknown[];
        confidence: { hitCount: number; topScoreGap: number | null };
        recoveryMetadata: { serviceFilterExcludedSkills: unknown[] };
        nextSteps: string;
      };

      expect(result.hits).toEqual(baseline.hits);
      expect(Object.keys(result).sort()).toEqual([
        "confidence",
        "hits",
        "nextSteps",
        "recovery",
        "recoveryMetadata",
        "total",
        "truncated",
        "widerCandidates"
      ]);
      expect(result.confidence.hitCount).toBe(result.hits.length);
      expect(result.confidence.topScoreGap === null || result.confidence.topScoreGap >= 0).toBe(true);
      expect(result.recoveryMetadata.serviceFilterExcludedSkills).toEqual([]);
      expect(result.recovery.map((candidate) => candidate.id)).toEqual([
        "lumenloop.documents_search",
        "scout.searchResearch"
      ]);
      expect(result.recovery.every((candidate) => candidate.from === "scout.getBuilders")).toBe(
        true
      );

      const semantic = result.recovery[0]!;
      expect(Object.keys(semantic).sort()).toEqual([
        "description",
        "from",
        "id",
        "lane",
        "outputItemKeys",
        "outputKeys",
        "reasons",
        "relation",
        "service",
        "signature"
      ]);
      expect(semantic).toMatchObject({
        from: "scout.getBuilders",
        id: "lumenloop.documents_search",
        service: "lumenloop",
        relation: "broader-semantic",
        reasons: ["empty", "weak", "adjacent", "ambiguous"],
        lane: "directory",
        outputKeys: ["counts", "documents", "empty", "nextCursor", "notice", "podcast", "prevCursor", "total"]
      });
      expect(semantic.outputItemKeys?.documents).toEqual(
        expect.arrayContaining(["id", "kind", "match", "occurredAt", "sourceUrl", "title", "url"])
      );
      expect(semantic.description.length).toBeLessThanOrEqual(244);
      expect(semantic.signature?.length).toBeLessThanOrEqual(400);
      expect(semantic.signature?.split("\n").at(-1)).toContain(
        "lumenloop.documents_search"
      );

      const event = logSpy.mock.calls
        .map(([line]) => {
          try {
            return JSON.parse(String(line)) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .find((entry) => entry?.evt === "demo-search" && entry.recovery === 2);
      expect(event).toMatchObject({
        recovery: 2,
        recoveryTop: ["lumenloop.documents_search", "scout.searchResearch"]
      });
      expect(event).not.toHaveProperty("query");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("keeps a bare recovery reason inert", async () => {
    const { search } = makeTools();
    const baseline = (await search.execute({ query: "builder directory", limit: 5 })) as {
      hits: Array<{ id: string }>;
      recovery: unknown[];
    };
    const reasonOnly = (await search.execute({
      query: "builder directory",
      limit: 5,
      reason: "empty"
    })) as { hits: Array<{ id: string }>; recovery: unknown[] };

    expect(baseline.recovery).toEqual([]);
    expect(reasonOnly.hits).toEqual(baseline.hits);
    expect(reasonOnly.recovery).toEqual([]);
  });

  it("rejects unknown recoverFrom ids by exact match after spending demo search budget", async () => {
    const { search, budgetReport } = makeTools();
    const result = (await search.execute({
      query: "builder directory",
      recoverFrom: ["scout.getBuilder"]
    })) as {
      hits: unknown[];
      recovery: unknown[];
      widerCandidates: unknown[];
      nextSteps: string;
    };

    expect(result.hits).toEqual([]);
    expect(result.recovery).toEqual([]);
    expect(result.widerCandidates).toEqual([]);
    expect(result.nextSteps).toContain("scout.getBuilder");
    expect(result.nextSteps).toContain("exact-match");
    expect(budgetReport()).toMatchObject({ searchCalls: 1, searchRefusals: 0 });
  });

  it("reports an unknown service before an unknown recovery id", async () => {
    const { search, budgetReport } = makeTools();
    const result = (await search.execute({
      query: "builder directory",
      service: "not-a-service",
      recoverFrom: ["scout.getBuilder"]
    })) as { hits: unknown[]; recovery: unknown[]; nextSteps: string };

    expect(result.hits).toEqual([]);
    expect(result.recovery).toEqual([]);
    expect(result.nextSteps).toContain('Unknown service "not-a-service"');
    expect(result.nextSteps).not.toContain("Unknown recoverFrom");
    expect(budgetReport()).toMatchObject({ searchCalls: 1, unknownServiceSearches: 1 });
  });

  it("projects clipped structural wider candidates without losing ids or output shape", async () => {
    const { search } = makeTools();
    const result = (await search.execute({
      query: "Who is Tyler van der Hoeven?"
    })) as {
      hits: Array<{ id: string }>;
      widerCandidates: Array<{
        id: string;
        description: string;
        signature?: string;
        outputKeys?: string[];
        outputItemKeys?: Record<string, string[]>;
      }>;
      nextSteps: string;
    };
    expect(result.widerCandidates.map((candidate) => candidate.id)).toEqual([
      "scout.searchResearch",
      "lumenloop.documents_search",
      "stellarDocs.search_docs"
    ]);
    const semantic = result.widerCandidates.find(
      (candidate) => candidate.id === "lumenloop.documents_search"
    );
    expect(semantic?.description.length).toBeLessThanOrEqual(244);
    expect(semantic?.signature).toContain(
      "lumenloop.documents_search"
    );
    expect(semantic?.outputKeys).toEqual([
      "counts",
      "documents",
      "empty",
      "nextCursor",
      "notice",
      "podcast",
      "prevCursor",
      "total"
    ]);
    expect(semantic?.outputItemKeys?.documents).toContain("occurredAt");
    expect(result.nextSteps).toContain("widerCandidates");
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.nextSteps).toContain("prefer the leading hit");
  });

  it("leads zero-hit wider-candidate pages with bounded broad recovery", async () => {
    const { search } = makeTools();
    const result = (await search.execute({
      query: "zzzzqqqq zzqqzzqq",
      kind: "operation"
    })) as {
      hits: unknown[];
      widerCandidates: unknown[];
      nextSteps: string;
    };

    expect(result.hits).toEqual([]);
    expect(result.widerCandidates.length).toBeGreaterThan(0);
    expect(result.nextSteps).toContain(
      "No gated operation matched either; run one bounded broad pass over the advisory widerCandidates before retrying, and still do not conclude absence."
    );
    expect(result.nextSteps).not.toContain("prefer the leading hit");
  });

  it("records truncated-search turn count and the shared bounded event fields", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { search, budgetReport } = makeTools();
      const result = (await search.execute({ query: "stellar", limit: 1 })) as {
        truncated: boolean;
      };
      expect(result.truncated).toBe(true);
      expect(budgetReport().searchTruncatedCalls).toBe(1);
      const event = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .find((candidate) => candidate?.evt === "demo-search");
      expect(event).toMatchObject({
        queryChars: 7,
        requestedLimit: 1,
        effectiveLimit: 1,
        truncated: true,
        hits: 1
      });
      expect(event).not.toHaveProperty("query");
      expect(event).not.toHaveProperty("queryPreview");
      expect(event).not.toHaveProperty("queryHash");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("removes the raw query from demo search-refusal telemetry too", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { search } = makeTools();
      await search.execute({ query: "first" });
      await search.execute({ query: "second" });
      await search.execute({ query: "third" });
      const refusedQuery = "refused sensitive query ".repeat(20);
      const refused = (await search.execute({
        query: refusedQuery,
        limit: 6,
        service: "not-a-service",
        recoverFrom: ["scout.getBuilder"]
      })) as { recovery: unknown[]; nextSteps: string };
      expect(refused.recovery).toEqual([]);
      expect(refused.nextSteps).toContain("Search call limit reached");
      expect(refused.nextSteps).not.toContain("Unknown service");
      expect(refused.nextSteps).not.toContain("Unknown recoverFrom");
      const event = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .find((candidate) => candidate?.evt === "demo-search-refused");

      expect(event).toMatchObject({
        reason: "call-limit",
        queryChars: refusedQuery.length,
        requestedLimit: 6,
        effectiveLimit: null,
        omittedCount: 0,
        gatedHits: 0,
        backfillHits: 0
      });
      expect(event).not.toHaveProperty("query");
      expect(event).not.toHaveProperty("queryPreview");
      expect(event).not.toHaveProperty("queryHash");
      expect(JSON.stringify(event)).not.toContain(refusedQuery);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("spends search budget on invalid service filters but allows bounded recovery searches", async () => {
    const { search, budgetReport } = makeTools();

    const invalid = (await search.execute({
      query: "search directory",
      service: "not-a-service"
    })) as { hits: unknown[]; nextSteps: string };
    expect(invalid.hits).toEqual([]);
    expect(invalid.nextSteps).toContain("Unknown service");
    expect(budgetReport()).toMatchObject({ searchCalls: 1, unknownServiceSearches: 1 });

    const recovery = (await search.execute({ query: "search directory" })) as { hits: unknown[]; nextSteps: string };
    expect(recovery.nextSteps).toContain("1 remain");
    expect(recovery.nextSteps).toContain("Navigation only");
    expect(recovery.nextSteps).toContain("{ ok: true, data, asOf, asOfBasis, caveat? }");
    expect(recovery.nextSteps).toContain("not factual evidence");
    expect(recovery.nextSteps).toContain("`codemode.search`");
    expect(recovery.nextSteps).toContain('`soft-empty` is inconclusive. An ok `caveat` ("no-rows" or "unverified-match") grounds no open-world negative and no identity');
    expect(recovery.nextSteps).toContain("an exact closed-world empty still holds at that source's scope");
    expect(recovery.nextSteps).toContain("Scores share one scale");
    expect(recovery.nextSteps).toContain(">=1.6x");
    expect(recovery.nextSteps).toContain("hit order is authoritative");
    expect(recovery.nextSteps).not.toMatch(/only within the same .*tier/i);
    expect(budgetReport()).toMatchObject({ searchCalls: 2, unknownServiceSearches: 1 });

    const finalAllowed = (await search.execute({ query: "search directory" })) as { hits: unknown[]; nextSteps: string };
    expect(finalAllowed.nextSteps).toContain("No search calls remain");
    expect(budgetReport()).toMatchObject({ searchCalls: 3, searchRefusals: 0 });

    const refused = (await search.execute({ query: "search directory" })) as { hits: unknown[]; nextSteps: string };
    expect(refused.hits).toEqual([]);
    expect(refused.nextSteps).toContain("Search call limit reached");
    expect(budgetReport()).toMatchObject({ searchCalls: 3, searchRefusals: 1, unknownServiceSearches: 1 });
  });

  it("shares the turn budget across buildDemoTools calls", async () => {
    const budget = createDemoToolBudget();
    const first = makeTools(budget);
    const second = makeTools(budget);

    await first.search.execute({ query: "search directory" });

    expect(first.budgetReport().searchCalls).toBe(1);

    const allowed = (await second.search.execute({ query: "search directory" })) as { hits: unknown[]; nextSteps: string };
    expect(allowed.nextSteps).toContain("1 remain");
    expect(second.budgetReport()).toMatchObject({ searchCalls: 2 });

    const finalAllowed = (await second.search.execute({ query: "search directory" })) as { hits: unknown[]; nextSteps: string };
    expect(finalAllowed.nextSteps).toContain("No search calls remain");
    expect(second.budgetReport()).toMatchObject({ searchCalls: 3 });

    const refused = (await second.search.execute({ query: "search directory" })) as { hits: unknown[]; nextSteps: string };
    expect(refused.hits).toEqual([]);
    expect(refused.nextSteps).toContain("Search call limit reached");
    expect(second.budgetReport()).toMatchObject({ searchCalls: 3, searchRefusals: 1 });
  });

  it("shares aggregate summaries and replaces the latest summary across fallback tools", async () => {
    const budget = createDemoToolBudget();
    const first = makeTools(budget, async () => ({
      ok: true,
      result: "first",
      truncated: false,
      logs: [],
      sourceSummary: {},
      operationSummary: { total: 2, ok: 1, error: 0, softEmpty: 1 },
      evidenceSummary: {
        kind: "service-data",
        skillRead: false,
        buildAuthoritySkillIds: [],
        buildAuthorityRoles: [],
        artifactReads: 0
      }
    }));
    const second = makeTools(budget, async () => ({
      ok: true,
      result: "second",
      truncated: false,
      logs: [],
      sourceSummary: {},
      operationSummary: { total: 1, ok: 0, error: 1, softEmpty: 0 },
      evidenceSummary: {
        kind: "service-inconclusive",
        skillRead: false,
        buildAuthoritySkillIds: [],
        buildAuthorityRoles: [],
        artifactReads: 0
      }
    }));

    await first.execute.execute({ code: "async () => 'first'" });
    expect(first.budgetReport()).toMatchObject({
      operations: { total: 2, ok: 1, error: 0, softEmpty: 1 },
      latestOperations: { total: 2, ok: 1, error: 0, softEmpty: 1 }
    });

    await second.execute.execute({ code: "async () => 'second'" });
    expect(second.budgetReport()).toMatchObject({
      executeCalls: 2,
      operations: { total: 3, ok: 1, error: 1, softEmpty: 1 },
      latestOperations: { total: 1, ok: 0, error: 1, softEmpty: 0 }
    });
    expect(budget.operations).not.toBe(budget.latestOperations);
    expect(prepareDemoStep({ steps: [], stepNumber: 2, budget })?.system).toContain(
      "returned only errors"
    );
  });

  it("names required input fields that a clipped signature hides", async () => {
    const { search } = makeTools();
    const result = (await search.execute({
      query: "anchor SEP-24 deposit docs",
      kind: "operation",
      service: "stellarDocs",
      limit: 5
    })) as { hits: Array<{ id: string; signature?: string }> };
    const anchor = result.hits.find((hit) => hit.id === "stellarDocs.search_anchor_sep_docs");
    expect(anchor?.signature).toBeTruthy();
    const signature = anchor!.signature!;
    // The 400-char head cut ends before `query: string;`, so only the marker
    // tells the model that `query` is required.
    expect(signature).not.toContain("query: string;");
    expect(signature).toContain("… [middle clipped for the demo] required input: query\n");
    expect(signature.length).toBeLessThanOrEqual(400);
    expect(signature.split("\n").at(-1)).toMatch(/^stellarDocs\.search_anchor_sep_docs\(input: /);
  });

  it("keeps canonical operation payload keys visible when demo signatures are clipped", async () => {
    const { search } = makeTools();
    const result = (await search.execute({
      query: "lumenloop.documents_search",
      kind: "operation",
      limit: 5
    })) as {
      hits: Array<{
        id: string;
        signature?: string;
        outputKeys?: string[];
        outputItemKeys?: Record<string, string[]>;
      }>;
    };
    const semantic = result.hits.find((hit) => hit.id === "lumenloop.documents_search");
    expect(semantic?.signature).toContain("[middle clipped for the demo]");
    expect(semantic?.outputKeys).toEqual([
      "counts",
      "documents",
      "empty",
      "nextCursor",
      "notice",
      "podcast",
      "prevCursor",
      "total"
    ]);
    expect(semantic?.outputItemKeys?.documents).toContain("occurredAt");
  });

  it("preserves NG cardCaveat guidance within 220 chars on Playground search cards", async () => {
    const { search } = makeTools();
    const cases: Array<{ id: string; snippets: string[] }> = [
      {
        id: "lumenloop.documents_search",
        snippets: [
          "Cite date, not publishedAt.",
          "documents_get({document: row.id})",
          "terms_list({vocabulary})"
        ]
      },
      {
        id: "lumenloop.knowledge_search",
        snippets: ["knowledge_get({note: row.id})"]
      },
      {
        id: "lumenloop.projects_search",
        snippets: ["projects_get({project: row.slug})", "terms_list({vocabulary})"]
      }
    ];

    for (const { id, snippets } of cases) {
      const result = (await search.execute({
        query: id,
        kind: "operation",
        limit: 5
      })) as {
        hits: Array<{ id: string; description: string }>;
        nextSteps: string;
      };
      const hit = result.hits.find((candidate) => candidate.id === id);
      expect(hit).toBeDefined();
      expect(hit!.description.length).toBeLessThanOrEqual(SEARCH_CARD_DESCRIPTION_CHARS);
      for (const snippet of snippets) {
        expect(hit!.description).toContain(snippet);
      }
      if (id === "lumenloop.documents_search") {
        expect(result.nextSteps).toContain("outputKeys");
        expect(result.nextSteps).toContain("r.data.<outputKey>");
      }
    }
  });

  it("compacts serviceFilterExcludedSkills descriptions to 220 chars when a service filter excludes skills", async () => {
    const { search } = makeTools();
    const result = (await search.execute({
      query: "soroban smart contract storage",
      service: "stellarDocs",
      limit: 5
    })) as {
      recoveryMetadata: {
        serviceFilterExcludedSkills: Array<{ id: string; description: string }>;
      };
    };

    const excluded = result.recoveryMetadata.serviceFilterExcludedSkills;
    expect(excluded.length).toBeGreaterThan(0);
    for (const skill of excluded) {
      expect(skill.description.length).toBeLessThanOrEqual(SEARCH_CARD_DESCRIPTION_CHARS);
    }
  });

  it("enables the main MCP's in-execute codemode discovery path", async () => {
    const { execute, budgetReport } = makeTools();
    const result = (await execute.execute({
      code: `async () => {
        const [search, described, catalog, spec] = await Promise.all([
          codemode.search("search directory"),
          codemode.describe("scout.searchProjects"),
          codemode.catalog(),
          codemode.spec()
        ]);
        return {
          searchOk: search.ok,
          described: described.id,
          catalogEntries: catalog.entries.length,
          specTitle: spec.info.title
        };
      }`
    })) as string;

    expect(result).toContain('"searchOk":true');
    expect(result).toContain('"described":"scout.searchProjects"');
    expect(result).toContain('"catalogEntries":');
    expect(result).toContain('"specTitle":');
    expect(result).toContain("--- host evidence summary ---");
    expect(result).toContain("evidence: none");
    expect(budgetReport()).toMatchObject({
      executeCalls: 1,
      executeFailures: 0,
      latestExecuteEvidence: "none"
    });

    const retry = (await execute.execute({
      code: `async () => {
        return "retry";
      }`
    })) as string;
    expect(retry).toContain("retry");
    expect(budgetReport()).toMatchObject({ executeCalls: 2, executeFailures: 0 });

    const third = (await execute.execute({
      code: `async () => {
        return "third";
      }`
    })) as string;
    expect(third).toContain("third");
    expect(budgetReport()).toMatchObject({ executeCalls: 3, executeFailures: 0 });

    const refused = (await execute.execute({ code: `async () => "fourth"` })) as { ok: false; error: string };
    expect(refused.error).toContain("execute call limit reached");
    expect(budgetReport()).toMatchObject({ executeCalls: 3, executeFailures: 0, executeRefusals: 1 });
  });

  it("returns zero summaries when the demo runner throws", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const { execute, budgetReport } = makeTools(undefined, async () => {
        throw new Error("demo-runner-boom");
      });
      const result = (await execute.execute({ code: "async () => 1" })) as string;

      expect(result).toContain("Execution failed: demo-runner-boom");
      expect(result).toContain("evidence: none");
      expect(result).toContain("service operations: total=0 ok=0 error=0 soft-empty=0");
      expect(result).toContain("artifact reads: 0");
      expect(budgetReport()).toMatchObject({
        executeCalls: 1,
        executeFailures: 1,
        operations: { total: 0, ok: 0, error: 0, softEmpty: 0 },
        latestOperations: { total: 0, ok: 0, error: 0, softEmpty: 0 },
        latestExecuteEvidence: "none"
      });

      const event = logSpy.mock.calls
        .map(([line]) => {
          try {
            return JSON.parse(String(line)) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .find((entry) => entry?.evt === "demo-execute");
      expect(event).toMatchObject({
        ok: false,
        errorName: "other",
        artifactReadCount: 0,
        sources: {},
        operationSummary: { total: 0, ok: 0, error: 0, softEmpty: 0 },
        evidenceSummary: {
          kind: "none",
          skillRead: false,
          artifactReads: 0
        },
        evidenceOutcome: "execute-error"
      });
    } finally {
      logSpy.mockRestore();
    }
  });

  it("refuses object-shaped Promise.all before spending an execute run", async () => {
    const { execute, budgetReport } = makeTools();
    const result = (await execute.execute({
      code: `async () => {
        const calls = await Promise.all({
          projects: scout.searchProjects({ query: "rwa", limit: 2 })
        });
        return calls;
      }`
    })) as { ok: false; error: string };

    expect(result.ok).toBe(false);
    expect(result.error).toContain("Promise.all({ ... })");
    expect(result.error).toContain("requires an array/iterable");
    expect(budgetReport()).toMatchObject({ executeCalls: 0, executeFailures: 0, executeRefusals: 1 });
  });

  it("allows exact-id codemode.describe in demo execute", async () => {
    const { execute, budgetReport } = makeTools();
    const result = (await execute.execute({
      code: `async () => {
        const d = await codemode.describe("scout.searchProjects");
        return { ok: d.ok, id: d.id, hasOutputSchema: !!d.outputSchema, usage: d.usage };
      }`
    })) as string;

    expect(result).toContain("scout.searchProjects");
    expect(result).toContain("hasOutputSchema");
    expect(result).toContain("call it exactly as the signature");
    expect(budgetReport()).toMatchObject({ executeCalls: 1 });
  });

  it("shares candidate guidance with MCP but suppresses it for build-stage prior art", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (!url.pathname.endsWith("/api/projects/search")) {
        return Response.json({ error: `unexpected ${url.pathname}` }, { status: 500 });
      }
      return Response.json({
        projects: [{ name: "Example", slug: "example" }],
        meta: { counts: { returned: 1, total: 1 }, matchMode: "semantic" }
      });
    });

    const budget = createDemoToolBudget();
    const { execute, budgetReport } = makeTools(budget);
    const ordinary = (await execute.execute({
      code: `async () => {
        const projects = await scout.searchProjects({ query: "example", limit: 1 });
        return { ok: projects.ok };
      }`
    })) as string;
    expect(ordinary).toContain("--- CANDIDATE EVIDENCE ---");
    expect(ordinary).toContain("These rows are candidates, not identity or absence proof");
    expect(ordinary).toContain("--- EVIDENCE CHECKPOINT ---");
    expect(budget.recoveryAdviceDelivered).toBe(true);

    const failed = (await execute.execute({
      code: `async () => {
        const documents = await lumenloop.documents_search({ limit: 1 });
        return { documentsOk: documents.ok };
      }`
    })) as string;
    expect(failed).toContain("evidence: service-error");
    expect(budget.latestRecoveryHint).toBeNull();
    const recoveryStep = prepareDemoStep({ steps: [], stepNumber: 2, budget });
    expect(recoveryStep?.system).toContain("returned only errors");
    expect(recoveryStep?.system).not.toContain("successful narrow, operation-scoped lookup");

    const build = (await execute.execute({
      code: `async () => {
        const [skill, projects] = await Promise.all([
          codemode.skill.read("skills.stellar-dev.smart-contracts", {}),
          scout.searchProjects({ query: "example", limit: 1 })
        ]);
        return { skillOk: skill.ok, projectsOk: projects.ok };
      }`
    })) as string;
    expect(build).not.toContain("--- CANDIDATE EVIDENCE ---");
    expect(build).not.toContain("--- EVIDENCE CHECKPOINT ---");
    // The Playground never renders the PRIOR-ART block, so the Scout rows keep the guard as its own line.
    expect(build.endsWith(`\n\n${CORROBORATION_GUARD}`)).toBe(true);
    expect(ordinary.split(CORROBORATION_GUARD)).toHaveLength(2);
    expect(budgetReport()).toMatchObject({
      recoveryHintedExecutes: 2,
      recoveryAdviceDelivered: true,
      recoveryAdviceSuppressed: 1
    });
  });

  it("never spends the turn's recovery-advice cycle on a detail pointer", async () => {
    const detail = [
      { target: "stellarDocs.get_doc_page", sourceOperations: ["stellarDocs.search_docs"], keys: ["path"] }
    ];
    const alternatives = {
      mode: "conditional-alternatives" as const,
      sourceOperations: ["stellarDocs.search_docs"],
      candidates: [{ id: "scout.searchResearch", relation: "cited-research", reasons: ["weak" as const] }]
    };
    const hints = [
      { mode: "detail-only" as const, sourceOperations: ["stellarDocs.search_docs"], candidates: [], detail },
      { ...alternatives, detail },
      { ...alternatives, detail }
    ];
    const budget = createDemoToolBudget();
    const { execute, budgetReport } = makeTools(budget, async () => ({
      ok: true,
      result: "rows",
      truncated: false,
      logs: [],
      sourceSummary: {},
      operationSummary: { total: 1, ok: 1, error: 0, softEmpty: 0 },
      evidenceSummary: {
        kind: "service-data",
        skillRead: false,
        buildAuthoritySkillIds: [],
        buildAuthorityRoles: [],
        artifactReads: 0
      },
      recoveryHint: hints.shift()
    }));

    const first = (await execute.execute({ code: "async () => 1" })) as string;
    expect(first).toContain("returned sections of pages, not whole pages");
    expect(first).not.toContain("bounded alternative pass");
    expect(budget.recoveryAdviceDelivered).toBe(false);
    expect(budget.latestRecoveryHint).toBeNull();
    expect(budgetReport()).toMatchObject({ recoveryHintedExecutes: 0, recoveryAdviceSuppressed: 0 });
    expect(prepareDemoStep({ steps: [], stepNumber: 2, budget })?.system ?? "").not.toContain(
      "bounded uncalled alternative"
    );

    // An alternatives hint after it is still shown, with the pointer first.
    const second = (await execute.execute({ code: "async () => 2" })) as string;
    expect(second).toContain("returned sections of pages, not whole pages");
    expect(second).toContain("at most one bounded alternative pass");
    expect(second.indexOf("returned sections of pages")).toBeLessThan(second.indexOf("at most one bounded"));
    expect(budget.recoveryAdviceDelivered).toBe(true);

    // The cycle is spent: the alternatives are suppressed, the pointer is not.
    const third = (await execute.execute({ code: "async () => 3" })) as string;
    expect(third).toContain("returned sections of pages, not whole pages");
    expect(third).not.toContain("bounded alternative pass");
    expect(budgetReport()).toMatchObject({ recoveryHintedExecutes: 2, recoveryAdviceSuppressed: 1 });
  });

  it("adds a demo-only advisory when execute output is truncated", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { execute, budgetReport } = makeTools();
    const result = (await execute.execute({
      code: `async () => {
        const failed = await Promise.all(
          Array.from({ length: 10 }, () => lumenloop.projects_get({}))
        );
        return { failed, padding: "x".repeat(25000) };
      }`
    })) as string;

    expect(result).toContain("--- SOURCE BASIS ---");
    expect(result).not.toContain("--- TRUNCATED ---");
    expect(result).toContain("--- demo advisory ---");
    expect(result).toContain("--- host evidence summary ---");
    expect(result).toContain("evidence: service-error");
    expect(result).toContain("service operations: total=10 ok=0 error=10 soft-empty=0");
    expect(result).toContain("Answer only from the visible returned fields");
    expect(budgetReport()).toMatchObject({
      executeCalls: 1,
      executeResultTruncated: 1,
      operations: { total: 10, ok: 0, error: 10, softEmpty: 0 },
      latestOperations: { total: 10, ok: 0, error: 10, softEmpty: 0 },
      latestExecuteEvidence: "service-inconclusive"
    });

    const event = logSpy.mock.calls
      .map(([line]) => {
        try {
          return JSON.parse(String(line)) as Record<string, unknown>;
        } catch {
          return null;
        }
      })
      .find((entry) => entry?.evt === "demo-execute");
    expect(event).toMatchObject({
      evt: "demo-execute",
      ok: true,
      evidenceOutcome: "error",
      sources: {},
      errorName: null,
      operationSummary: { total: 10, ok: 0, error: 10, softEmpty: 0 },
      evidenceSummary: {
        kind: "service-inconclusive",
        skillRead: false,
        artifactReads: 0
      },
      sourceBasis: {
        shape: "object",
        calls: {
          total: 10,
          omitted: 2,
          totals: { ok: 0, error: 10, "soft-empty": 0 }
        },
        canonicalUrlCount: 0,
        artifactState: "absent"
      }
    });
    expect(
      (event?.sourceBasis as { calls?: { first?: unknown[] } } | undefined)?.calls?.first
    ).toHaveLength(8);
    expect(event).not.toHaveProperty("code");
    expect(event).not.toHaveProperty("resultPreview");
    expect(event).not.toHaveProperty("error");
    expect(event).toHaveProperty("recoveryAdviceDelivered");
    expect(event).not.toHaveProperty("recoveryAdviceConsumed");
  });
});
