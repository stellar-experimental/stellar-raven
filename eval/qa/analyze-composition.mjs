#!/usr/bin/env node
/**
 * Per-case composition analyzer over a QA results file's transcripts.
 * Usage: `node eval/qa/analyze-composition.mjs <results-file.json>`
 *
 * Reuses `extractExecuteOps` from `eval/plan/grade-plan.mjs`, tallies truncation footers and
 * execution failures from whole execute results, prints tables, and writes
 * `<results-file>.composition.json`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { extractExecuteOps } from "../plan/grade-plan.mjs";
import { assertNotPlaygroundQuarantine } from "../playground/artifact-contract.mjs";

/**
 * SOURCE BASIS and TRUNCATED both mark a loss boundary. Historical composition
 * stamps from before 2026-07-10 are not comparable on truncation counts.
 */
const LEADING_TRUNCATION_RE =
  /^\[TRUNCATED ~\d+ tok -> \d+; artifact=(?:[0-9a-f-]{36}|absent|skipped); see SOURCE BASIS at end\](?:\n|$)/;
const TRUNCATION_LINE_RE = /(?:^|\n)(?:--- TRUNCATED ---(?:\s|$)|--- SOURCE BASIS ---(?:\n|$))/;
const CONSOLE_HEADER_RE = /\n\n--- console \(\d+(?: lines)?\) ---(?:\n|$)/;
const isExecuteEntry = (t) => (t?.tool ?? "").endsWith("execute");

/** Analyze one results row; returns the per-case record. */
export function analyzeRow(row) {
  const executeEntries = (row.transcript ?? []).filter(isExecuteEntry);

  let truncatedInputs = 0;
  const extracted = [];
  for (const e of executeEntries) {
    const { ops, truncated } = extractExecuteOps(e.input);
    if (truncated) truncatedInputs++;
    extracted.push(...ops);
  }
  const opCounts = {};
  for (const o of extracted) opCounts[`${o.service}.${o.op}`] = (opCounts[`${o.service}.${o.op}`] ?? 0) + 1;

  // Results side — needs whole execute results (entry.result); older files
  // only carry resultChars and degrade to resultsCaptured < scripts.
  let resultsCaptured = 0;
  let truncatedResults = 0;
  let executionFailures = 0;
  for (const e of executeEntries) {
    if (typeof e.result !== "string") continue;
    resultsCaptured++;
    const consoleMatch = CONSOLE_HEADER_RE.exec(e.result);
    const beforeConsole = consoleMatch ? e.result.slice(0, consoleMatch.index) : e.result;
    if (LEADING_TRUNCATION_RE.test(beforeConsole) || TRUNCATION_LINE_RE.test(beforeConsole)) truncatedResults++;
    if (e.isError || e.result.startsWith("Execution failed:")) executionFailures++;
  }

  return {
    id: row.id,
    truth: row.truth ?? null,
    verdict: row.verdict?.score ?? null,
    executeScripts: executeEntries.length,
    ops: extracted,
    opCounts,
    opCallsTotal: extracted.filter((o) => o.service !== "meta-discovery").length,
    truncatedInputs,
    resultsCaptured,
    truncatedResults,
    executionFailures,
    turns: row.agent?.turns ?? null,
    costUsd: row.agent?.costUsd ?? null
  };
}

/** Aggregate the per-case records. */
export function summarizeComposition(caseRows) {
  const sum = (f) => caseRows.reduce((s, r) => s + (f(r) ?? 0), 0);
  const byService = {};
  for (const r of caseRows) {
    for (const o of r.ops) byService[o.service] = (byService[o.service] ?? 0) + 1;
  }
  const executeScripts = sum((r) => r.executeScripts);
  return {
    cases: caseRows.length,
    executeScripts,
    meanScriptsPerCase: caseRows.length ? executeScripts / caseRows.length : null,
    opCallsTotal: sum((r) => r.opCallsTotal),
    opCallsByService: byService,
    truncatedInputCases: caseRows.filter((r) => r.truncatedInputs > 0).length,
    resultsCaptured: sum((r) => r.resultsCaptured),
    truncatedResultCases: caseRows.filter((r) => r.truncatedResults > 0).length,
    executionFailures: sum((r) => r.executionFailures),
    meanTurns: caseRows.length ? sum((r) => r.turns) / caseRows.length : null,
    totalCostUsd: sum((r) => r.costUsd)
  };
}

/** Aggregate table, formatPlanSummaryTable style (padded label lines). */
export function formatCompositionTable(summary, notes) {
  const line = (label, value) => `${label.padEnd(30)} ${value}`;
  const out = [
    "COMPOSITION (aggregate)",
    line("cases", String(summary.cases)),
    line("execute scripts", `${summary.executeScripts} total  (mean ${summary.meanScriptsPerCase === null ? "n/a" : summary.meanScriptsPerCase.toFixed(2)}/case)`),
    line("op calls (non-meta)", `${summary.opCallsTotal} total`),
    line("op calls by service", Object.entries(summary.opCallsByService).sort().map(([s, n]) => `${s}:${n}`).join("  ") || "none")
  ];
  const r = summary.resultsCaptured;
  if (r > 0) {
    out.push(line("truncation footers", `${summary.truncatedResultCases}/${summary.cases} case(s) with a truncated execute result`));
    out.push(line("execution failures", String(summary.executionFailures)));
    out.push(line("execute results captured", `${r} whole result(s) across ${summary.cases} cases`));
  } else {
    out.push(line("results-side metrics", "n/a — no whole execute results in this file (pre-instrument run-qa.mjs)"));
  }
  out.push(line("agent turns", summary.meanTurns === null ? "n/a" : `mean ${summary.meanTurns.toFixed(1)}/case`));
  out.push(line("agent cost", `$${summary.totalCostUsd.toFixed(2)} total`));
  for (const n of notes) out.push(`NOTE: ${n}`);
  return out.join("\n");
}

function main() {
  const resultsPath = process.argv[2];
  if (!resultsPath || resultsPath.startsWith("--")) {
    console.error("usage: node eval/qa/analyze-composition.mjs <results-file.json>");
    process.exit(1);
  }
  const results = JSON.parse(readFileSync(resultsPath, "utf8"));
  assertNotPlaygroundQuarantine(results, resultsPath);
  if (!Array.isArray(results.rows)) throw new Error(`${resultsPath}: missing rows[]`);

  const notes = [];
  const caseRows = results.rows.map((row) => analyzeRow(row));
  const summary = summarizeComposition(caseRows);
  if (summary.resultsCaptured < summary.executeScripts) {
    notes.push(
      `${summary.executeScripts - summary.resultsCaptured}/${summary.executeScripts} execute results not captured whole (pre-instrument run-qa.mjs) — truncation and failure tallies cover only the captured ones`
    );
  }

  console.table(
    caseRows.map((r) => ({
      id: r.id,
      verdict: r.verdict ?? "n/a",
      scripts: r.executeScripts,
      ops: r.opCallsTotal,
      truncRes: r.resultsCaptured > 0 ? r.truncatedResults : "n/a",
      turns: r.turns ?? "n/a",
      costUsd: r.costUsd === null ? "n/a" : r.costUsd.toFixed(3)
    }))
  );

  const outPath = resultsPath.replace(/\.json$/, "") + ".composition.json";
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        meta: {
          resultsPath,
          analyzedAt: new Date().toISOString()
        },
        summary,
        notes,
        rows: caseRows
      },
      null,
      2
    ) + "\n"
  );
  console.log(`wrote ${outPath}\n`);
  console.log(formatCompositionTable(summary, notes));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main();
