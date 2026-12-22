/**
 * Tests for eval/qa/analyze-composition.mjs over synthetic run-qa.mjs transcripts:
 * op extraction, truncation flags, execution failures, and aggregation.
 */
import { describe, expect, it } from "vitest";
import {
  analyzeRow,
  summarizeComposition,
  formatCompositionTable
} from "../eval/qa/analyze-composition.mjs";

/** Transcript entries store execute inputs JSON-stringified, per run-qa.mjs. */
const executeEntry = (code, result, extra = {}) => ({
  tool: "mcp__stellar-raven__execute",
  input: JSON.stringify({ code }),
  ...(result !== undefined ? { result } : {}),
  ...extra
});

const skillReadRow = {
  id: "q-fixture-skill-read",
  verdict: { score: "correct" },
  agent: { turns: 4, costUsd: 0.12 },
  transcript: [
    { tool: "mcp__stellar-raven__search", input: JSON.stringify({ query: "deploy a contract" }) },
    executeEntry(
      `const s = await codemode.skill.read("skills.stellar-dev.stellar-smart-contracts", { sections: ["build-deploy-invoke"] });\nconst d = await stellarDocs.search_docs({ query: "deploy" });\nreturn { s, d };`,
      // whole execute result (the run-qa.mjs instrument) with a truncation footer
      `${JSON.stringify({ s: { ok: true }, d: { ok: true } })}\n--- TRUNCATED ---\n(output capped)`
    )
  ]
};

const plainOpsRow = {
  id: "q-fixture-plain-ops",
  verdict: { score: "correct" },
  agent: { turns: 3, costUsd: 0.08 },
  transcript: [
    executeEntry(
      `const d = await lumenloop.projects_search({ query: "blend" });\nconst p = await lumenloop.projects_get({ slug: "blend" });\nreturn { d, p };`,
      JSON.stringify({ d: { ok: true, data: { count: 1 } }, p: { ok: true, data: { slug: "blend" } } })
    )
  ]
};

const failedRow = {
  id: "q-fixture-failed",
  verdict: { score: "wrong" },
  agent: { turns: 2, costUsd: 0.05 },
  transcript: [
    executeEntry(`return await scout.searchProjects({ q: "x" });`, "Execution failed: TypeError"),
    executeEntry(`return await scout.searchProjects({ q: "y" });`)
  ]
};

describe("analyzeRow — fixture transcript", () => {
  it("skill-read case: ops in source order, truncation footer detected", () => {
    const r = analyzeRow(skillReadRow);
    expect(r.id).toBe("q-fixture-skill-read");
    expect(r.executeScripts).toBe(1); // the search entry is not an execute entry
    expect(r.ops).toEqual([
      { service: "skills", op: "skill.read" },
      { service: "stellarDocs", op: "search_docs" }
    ]);
    expect(r.opCounts).toEqual({ "skills.skill.read": 1, "stellarDocs.search_docs": 1 });
    expect(r.opCallsTotal).toBe(2);
    expect(r.resultsCaptured).toBe(1);
    expect(r.truncatedResults).toBe(1);
    expect(r.executionFailures).toBe(0);
    expect(r.turns).toBe(4);
    expect(r.costUsd).toBe(0.12);
  });

  it("plain-ops case: ops counted verbatim, no truncation", () => {
    const r = analyzeRow(plainOpsRow);
    expect(r.opCounts).toEqual({ "lumenloop.projects_search": 1, "lumenloop.projects_get": 1 });
    expect(r.truncatedResults).toBe(0);
  });

  it("counts execution failures only on captured results", () => {
    const r = analyzeRow(failedRow);
    expect(r.executeScripts).toBe(2);
    expect(r.resultsCaptured).toBe(1);
    expect(r.executionFailures).toBe(1);
  });
});

describe("summarizeComposition + formatCompositionTable", () => {
  it("aggregates ops, truncation, and failures across the fixture rows", () => {
    const rows = [analyzeRow(skillReadRow), analyzeRow(plainOpsRow), analyzeRow(failedRow)];
    const summary = summarizeComposition(rows);
    expect(summary.cases).toBe(3);
    expect(summary.executeScripts).toBe(4);
    expect(summary.opCallsTotal).toBe(6);
    expect(summary.opCallsByService).toEqual({ lumenloop: 2, scout: 2, skills: 1, stellarDocs: 1 });
    expect(summary.truncatedResultCases).toBe(1);
    expect(summary.executionFailures).toBe(1);
    expect(summary.totalCostUsd).toBeCloseTo(0.25);

    const table = formatCompositionTable(summary, ["fixture note"]);
    expect(table).toContain("op calls (non-meta)");
    expect(table).toContain("1/3 case(s) with a truncated execute result");
    expect(table).toContain("NOTE: fixture note");
  });
});
