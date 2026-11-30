import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MODEL_BOUNDARY_MAX_CHARS,
  PHASE1_MIN_INDEPENDENT_CASES,
  SKILL_READ_IDS,
  allowedCandidateUrl,
  baselineScripts,
  evaluateBaseline,
  matchFacts,
  parseSseJson,
  resolvedCommitForUrl,
  scoreHostText,
  stripHostFooters,
  summarize,
  validateSuite
} from "../scripts/eval-partner-docs.mjs";
import { CORROBORATION_GUARD } from "../src/policy/corroboration.ts";

const passingScore = { matched: 1, total: 1, recall: 1, detail: [] };
const losingScore = { matched: 0, total: 1, recall: 0, detail: [] };
const winningRow = (caseType) => ({
  caseType,
  baseline: { score: losingScore, error: null },
  candidate: { score: passingScore, errors: [], documents: [] }
});

describe("partner docs eval harness", () => {
  it("accepts only the two bounded public source families", () => {
    expect(allowedCandidateUrl("https://www.alchemy.com/docs/data/llms.txt", "alchemy")).toBe(true);
    expect(allowedCandidateUrl("https://www.alchemy.com/docs/reference/page.md", "alchemy")).toBe(true);
    expect(allowedCandidateUrl("https://www.alchemy.com/docs/reference/page.md?raw=1", "alchemy")).toBe(false);
    expect(allowedCandidateUrl("https://www.alchemy.com/docs/%2e%2e/page.md", "alchemy")).toBe(false);
    expect(allowedCandidateUrl("https://www.alchemy.com/api/mutate", "alchemy")).toBe(false);
    expect(allowedCandidateUrl("https://evil.example/docs/page.md", "alchemy")).toBe(false);
    expect(allowedCandidateUrl(
      "https://raw.githubusercontent.com/OpenZeppelin/docs/refs/heads/main/content/stellar-contracts/index.mdx",
      "openzeppelin"
    )).toBe(true);
    expect(allowedCandidateUrl(
      "https://raw.githubusercontent.com/OpenZeppelin/other/refs/heads/main/content/stellar-contracts/index.mdx",
      "openzeppelin"
    )).toBe(false);
  });

  it("matches fact groups with explicit alternatives", () => {
    const score = matchFacts("Native XLM; pagination uses an opaque pageKey cursor.", [
      ["native XLM"],
      ["pageKey", "cursor"],
      ["NFT holdings"]
    ]);
    expect(score.matched).toBe(2);
    expect(score.total).toBe(3);
    expect(score.recall).toBeCloseTo(2 / 3);
    expect(matchFacts("posted the update", [["POST"]]).matched).toBe(0);
    expect(matchFacts("POST the request", [["POST"]]).matched).toBe(1);
  });

  it("parses Raven's single-event SSE responses", () => {
    expect(parseSseJson('event: message\ndata: {"result":{"ok":true}}\n\n')).toEqual({ result: { ok: true } });
  });

  it("records immutable GitHub revisions and leaves branch refs unresolved", () => {
    expect(resolvedCommitForUrl(
      "https://raw.githubusercontent.com/OpenZeppelin/docs/f304ed55579dedf7ee0d2cc46982cca67c48e700/content/stellar-contracts/index.mdx"
    )).toBe("f304ed55579dedf7ee0d2cc46982cca67c48e700");
    expect(resolvedCommitForUrl(
      "https://raw.githubusercontent.com/OpenZeppelin/docs/refs/heads/main/content/stellar-contracts/index.mdx"
    )).toBeNull();
  });

  it("makes a baseline error gate-inconclusive instead of dropping the row", () => {
    const rows = [
      {
        baseline: { score: passingScore, error: null },
        candidate: { score: passingScore, errors: [], documents: [] }
      },
      {
        baseline: { score: null, error: "timeout" },
        candidate: { score: passingScore, errors: [], documents: [] }
      }
    ];
    const summary = summarize(rows);
    expect(summary.baselineCases).toBe(1);
    expect(summary.baselineErrors).toBe(1);
    expect(summary.retrievalAdmissionGate).toBe("inconclusive");
  });

  it("rejects an invalid CLI suite before making a fetch call", () => {
    const fixtureRoot = realpathSync(mkdtempSync(join(tmpdir(), "partner-docs-invalid-suite-")));
    const markerPath = join(fixtureRoot, "fetch-called");
    const scriptPath = join(fixtureRoot, "scripts/eval-partner-docs.mjs");
    const casesPath = join(fixtureRoot, "eval/partner-docs/cases.json");
    const preloadPath = join(fixtureRoot, "block-fetch.mjs");
    try {
      mkdirSync(join(fixtureRoot, "scripts"), { recursive: true });
      mkdirSync(join(fixtureRoot, "eval/partner-docs"), { recursive: true });
      copyFileSync(new URL("../scripts/eval-partner-docs.mjs", import.meta.url), scriptPath);
      writeFileSync(casesPath, JSON.stringify({
        contract: "partner-docs-retrieval-v1",
        cases: [{
          id: "invalid-url",
          partner: "alchemy",
          caseType: "page-derived",
          question: "question",
          baseline: [{ type: "operation", id: "stellarDocs.search_docs" }],
          candidateUrls: ["https://evil.example/docs/page.md"],
          facts: [["fact"]]
        }]
      }));
      writeFileSync(preloadPath, [
        'import { writeFileSync } from "node:fs";',
        `globalThis.fetch = async () => { writeFileSync(${JSON.stringify(markerPath)}, "called"); throw new Error("unexpected fetch"); };`
      ].join("\n"));

      const result = spawnSync(process.execPath, ["--import", preloadPath, scriptPath, "--json"], {
        cwd: fixtureRoot,
        encoding: "utf8"
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/candidate URL outside allowlist/);
      expect(existsSync(markerPath)).toBe(false);
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });

  it("rejects duplicate case ids and unsupported baseline calls", () => {
    const baseCase = {
      id: "case-a",
      partner: "alchemy",
      caseType: "page-derived",
      question: "question",
      baseline: [{ type: "operation", id: "stellarDocs.search_docs" }],
      candidateUrls: ["https://www.alchemy.com/docs/reference/page.md"],
      facts: [["fact"]]
    };
    expect(() => validateSuite({ contract: "partner-docs-retrieval-v1", cases: [baseCase, { ...baseCase }] })).toThrow(/duplicate/);
    expect(() => validateSuite({
      contract: "partner-docs-retrieval-v1",
      cases: [{ ...baseCase, baseline: [{ type: "operation", id: "partner.fetch_url" }] }]
    })).toThrow(/unsupported baseline/);
    expect(() => validateSuite({
      contract: "partner-docs-retrieval-v1",
      cases: [{ ...baseCase, caseType: "page derived" }]
    })).toThrow(/invalid caseType/);
    expect(() => validateSuite({
      contract: "partner-docs-retrieval-v1",
      cases: [{ ...baseCase, caseType: "conflict" }]
    })).toThrow(/needs provenance/);
    // Forward-only: the single-object form is gone, not tolerated alongside the array.
    expect(() => validateSuite({
      contract: "partner-docs-retrieval-v1",
      cases: [{ ...baseCase, baseline: { type: "operation", id: "stellarDocs.search_docs" } }]
    })).toThrow(/non-empty array/);
    expect(() => validateSuite({
      contract: "partner-docs-retrieval-v1",
      cases: [{ ...baseCase, baseline: [] }]
    })).toThrow(/non-empty array/);
  });

  it("emits one separate unclipped execute script per baseline source (never combined in Promise.all)", () => {
    const suite = validateSuite(JSON.parse(readFileSync(new URL("../eval/partner-docs/cases.json", import.meta.url), "utf8")));
    const alchemy = suite.cases.filter((testCase) => testCase.partner === "alchemy");

    // Provider-roster docs live on the research lane, so Alchemy cases must include it.
    expect(alchemy.length).toBeGreaterThan(0);
    for (const testCase of alchemy) {
      expect(testCase.baseline.map((source) => source.id)).toContain("scout.searchResearch");
    }

    // Scout takes q/limit; reusing the stellarDocs envelope would silently mis-page it.
    const scripts = baselineScripts(suite.cases.find((testCase) => testCase.id === "alchemy-stellar-data-overview"));
    expect(scripts).toHaveLength(2);
    for (const { code } of scripts) {
      expect(code).not.toContain("Promise.all([");
    }
    const docsScript = scripts.find(({ source }) => source.id === "stellarDocs.search_rpc_horizon_data_docs");
    const scoutScript = scripts.find(({ source }) => source.id === "scout.searchResearch");
    expect(docsScript?.code).toContain("stellarDocs.search_rpc_horizon_data_docs({ query:");
    expect(scoutScript?.code).toContain("scout.searchResearch({ q:");
    expect(scoutScript?.code).not.toContain("scout.searchResearch({ query:");
  });

  it("reads only allowlisted pinned SDF skill ids, each an exact catalog entry", () => {
    const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
    const catalogIds = new Set(readJson("../catalog/manifest.json").entries.map((entry) => entry.id));
    expect(SKILL_READ_IDS.size).toBeGreaterThan(0);
    for (const id of SKILL_READ_IDS) {
      expect(id.startsWith("skills.stellar-dev."), id).toBe(true);
      expect(catalogIds.has(id), `${id} is not a catalog entry`).toBe(true);
    }
    // The schema documents the same allowlist the harness enforces.
    const schemaIds = readJson("../eval/partner-docs/cases.schema.json")
      .properties.cases.items.properties.baseline.items.oneOf
      .find((source) => source.properties.type.const === "skill").properties.id.enum;
    expect(new Set(schemaIds)).toEqual(SKILL_READ_IDS);

    const suite = validateSuite(readJson("../eval/partner-docs/cases.json"));
    const used = new Set(suite.cases.flatMap((testCase) =>
      testCase.baseline.filter((source) => source.type === "skill").map((source) => source.id)));
    expect(used).toEqual(SKILL_READ_IDS);

    // OpenZeppelin cases with primary SDF skill material emit separate per-source scripts for each skill and Docs.
    const smartAccount = suite.cases.find((testCase) => testCase.id === "openzeppelin-smart-account");
    const scripts = baselineScripts(smartAccount);
    expect(scripts).toHaveLength(3);
    expect(scripts[0].code).toContain('codemode.skill.read("skills.stellar-dev.dapp#file:smart-accounts.md")');
    expect(scripts[1].code).toContain("stellarDocs.search_docs({ query:");
    expect(scripts[2].code).toContain('codemode.skill.read("skills.stellar-dev.smart-contracts")');

    for (const id of [
      "skills.openzeppelin-stellar.setup-stellar-contracts",
      "skills.stellar-dev.zk-proofs",
      "skills.stellar-dev.dapp#file:react.md"
    ]) {
      expect(() => validateSuite({
        contract: "partner-docs-retrieval-v1",
        cases: [{ ...smartAccount, baseline: [{ type: "skill", id }] }]
      }), id).toThrow(/unsupported baseline/);
    }
  });

  it("strips host-appended footers before matchFacts so CORROBORATION_GUARD never matches POST", () => {
    // Regression guard: CORROBORATION_GUARD contains "its post-mortem", which normalizes to "post mortem".
    expect(CORROBORATION_GUARD).toContain("its post-mortem");
    expect(matchFacts(CORROBORATION_GUARD, [["POST"]]).matched).toBe(1);

    const body = '{"ok":true,"data":{"hits":[{"title":"balances"}]}}';
    const withSourceBasis = `${body}\n--- SOURCE BASIS ---\nshape: object\n\n--- CANDIDATE EVIDENCE ---\nThis run used 1 research call(s). ${CORROBORATION_GUARD}`;
    const withSourceMetadata = `${body}\n--- SOURCE METADATA ---\nScout: observed 2026-11-30\n\n--- CANDIDATE EVIDENCE ---\n${CORROBORATION_GUARD}\n\n--- EVIDENCE CHECKPOINT ---\nInspect rows.`;
    const withStandaloneGuard = `${body}\n\n${CORROBORATION_GUARD}`;

    for (const raw of [withSourceBasis, withSourceMetadata, withStandaloneGuard]) {
      expect(stripHostFooters(raw)).toBe(body);
      expect(scoreHostText(raw, [["POST"], ["balances"]])).toMatchObject({
        matched: 1,
        total: 2,
        detail: [
          { alternatives: ["POST"], matched: false },
          { alternatives: ["balances"], matched: true }
        ]
      });
    }

    // Escaped collision markers inside returned payload text are not host footers and stay intact.
    const escapedPayload = '{"text":"--- SOURCE METADATA (result text) --- POST"}';
    expect(stripHostFooters(escapedPayload)).toBe(escapedPayload);
    expect(scoreHostText(escapedPayload, [["POST"]]).matched).toBe(1);
  });

  it("scores multi-source baselines separately and unclipped past 24k chars and records per-source diagnostics", async () => {
    const testCase = {
      id: "multi-source-large",
      partner: "openzeppelin",
      caseType: "page-derived",
      question: "How do smart accounts and ecosystem tooling work?",
      baseline: [
        { type: "operation", id: "stellarDocs.search_docs" },
        { type: "skill", id: "skills.stellar-dev.standards#file:ecosystem.md" },
        { type: "operation", id: "scout.searchResearch" }
      ],
      candidateUrls: ["https://raw.githubusercontent.com/OpenZeppelin/docs/f304ed55579dedf7ee0d2cc46982cca67c48e700/content/stellar-contracts/index.mdx"],
      facts: [["POST"], ["Governor"], ["Timelock Controller"], ["Fee Abstraction"]]
    };

    const pad = "x ".repeat(15_000); // 30,000 chars (> 24,000 model boundary)
    const mockProviders = {
      stellarDocs: {
        search_docs: async () => ({
          ok: true,
          data: { results: [{ content: `${pad} Governor appears past 24k chars.` }] }
        })
      },
      codemode: {
        skill: {
          read: async () => ({
            ok: true,
            data: { content: `${pad} Timelock Controller appears past 24k chars.` }
          })
        }
      },
      scout: {
        // Routine soft-empty with hint prose mentioning "POST" — must score 0/4 and NOT error.
        searchResearch: async () => ({
          ok: false,
          error: { kind: "soft-empty", message: "No hits", hint: "Try POST query terms" }
        })
      }
    };

    const executedScripts = [];
    const executeFn = async (code) => {
      executedScripts.push(code);
      const fn = new Function("stellarDocs", "codemode", "scout", `return (${code})();`);
      const value = await fn(mockProviders.stellarDocs, mockProviders.codemode, mockProviders.scout);
      const serialized = JSON.stringify(value);
      // Confirm the sandbox return value stays well below the 24k model boundary.
      expect(serialized.length).toBeLessThan(1_000);
      // Simulate host appending SOURCE METADATA + CANDIDATE EVIDENCE + CORROBORATION_GUARD ("its post-mortem").
      return `${serialized}\n--- SOURCE METADATA ---\nCalls: 1\n\n--- CANDIDATE EVIDENCE ---\n${CORROBORATION_GUARD}`;
    };

    const baseline = await evaluateBaseline(testCase, executeFn);
    expect(executedScripts).toHaveLength(3);
    expect(baseline.error).toBeNull();
    expect(baseline.score).toEqual({
      matched: 2,
      total: 4,
      recall: 0.5,
      detail: [
        { alternatives: ["POST"], matched: false },
        { alternatives: ["Governor"], matched: true },
        { alternatives: ["Timelock Controller"], matched: true },
        { alternatives: ["Fee Abstraction"], matched: false }
      ]
    });

    // Per-source char/clip diagnostics are preserved in the output schema.
    expect(baseline.sources).toHaveLength(3);
    expect(baseline.sources[0]).toMatchObject({
      type: "operation",
      id: "stellarDocs.search_docs",
      exceeds24k: true,
      matched: 1,
      total: 4,
      error: null
    });
    expect(baseline.sources[0].rawChars).toBeGreaterThan(MODEL_BOUNDARY_MAX_CHARS);
    expect(baseline.sources[1]).toMatchObject({
      type: "skill",
      id: "skills.stellar-dev.standards#file:ecosystem.md",
      exceeds24k: true,
      matched: 1,
      total: 4,
      error: null
    });
    expect(baseline.sources[1].rawChars).toBeGreaterThan(MODEL_BOUNDARY_MAX_CHARS);
    expect(baseline.sources[0].softEmpty).toBe(false);
    expect(baseline.sources[1].softEmpty).toBe(false);
    expect(baseline.sources[2]).toMatchObject({
      type: "operation",
      id: "scout.searchResearch",
      softEmpty: true,
      exceeds24k: false,
      matched: 0,
      total: 4,
      error: null
    });

    const summary = summarize([{
      caseType: "conflict",
      baseline,
      candidate: { score: passingScore, errors: [], documents: [] }
    }]);
    expect(summary.baselineSourcesExceeding24k).toBe(2);
  });

  it("marks baseline inconclusive if any source returns a non-soft-empty upstream error", async () => {
    const testCase = {
      id: "partial-source-error",
      partner: "alchemy",
      caseType: "page-derived",
      question: "question",
      baseline: [
        { type: "operation", id: "stellarDocs.search_docs" },
        { type: "operation", id: "scout.searchResearch" }
      ],
      candidateUrls: ["https://www.alchemy.com/docs/reference/page.md"],
      facts: [["native"]]
    };

    let call = 0;
    const baseline = await evaluateBaseline(testCase, async () => {
      call++;
      if (call === 1) {
        return JSON.stringify({ ok: true, softEmpty: false, rawChars: 120, exceeds24k: false, matched: 1, total: 1, detail: [true] });
      }
      return JSON.stringify({ ok: false, errorKind: "error", errorMessage: "HTTP 502", rawChars: 64, exceeds24k: false });
    });

    expect(baseline.score).toBeNull();
    expect(baseline.error).toContain("scout.searchResearch");
    expect(baseline.error).toContain("HTTP 502");
    expect(baseline.sources[0].error).toBeNull();
    expect(baseline.sources[1].error).toContain("HTTP 502");
    const summary = summarize([{
      caseType: "conflict",
      baseline,
      candidate: { score: passingScore, errors: [], documents: [] }
    }]);
    expect(summary.baselineErrors).toBe(1);
    expect(summary.retrievalAdmissionGate).toBe("inconclusive");
  });

  it("holds the phase-1 floor: independent cases are what admit the retrieval gate", () => {
    const independent = Array.from({ length: PHASE1_MIN_INDEPENDENT_CASES }, () => winningRow("conflict"));
    const summary = summarize(independent);
    expect(summary).not.toHaveProperty("allowlistViolations");
    expect(summary.retrievalAdmissionGate).toBe("pass");
    expect(summarize(independent).independentCases).toBe(PHASE1_MIN_INDEPENDENT_CASES);

    // One short of the floor fails, and page-derived cases cannot backfill it — that substitution
    // is exactly what the gate exists to forbid.
    expect(summarize(independent.slice(1)).retrievalAdmissionGate).toBe("fail");
    expect(summarize([...independent.slice(1), winningRow("page-derived")]).retrievalAdmissionGate).toBe("fail");
  });

  it("keeps the committed suite above the phase-1 floor", () => {
    const suite = validateSuite(JSON.parse(readFileSync(new URL("../eval/partner-docs/cases.json", import.meta.url), "utf8")));
    const independent = suite.cases.filter((testCase) => testCase.caseType !== "page-derived");
    expect(independent.length).toBeGreaterThanOrEqual(PHASE1_MIN_INDEPENDENT_CASES);
    // The gate asks for paraphrase/negative/conflict coverage, not four of one kind.
    expect(new Set(independent.map((testCase) => testCase.caseType))).toEqual(
      new Set(["paraphrase", "negative", "conflict"])
    );
  });
});
