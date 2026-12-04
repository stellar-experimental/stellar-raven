#!/usr/bin/env node
/**
 * Multi-tool plan grader over golden Q→A transcripts (`eval/qa/`).
 * Grades touched service sets against `eval/plan/coverage-rules.json`, broad→detail progression
 * against `eval/plan/op-classes.json`, and correlation with judge verdicts.
 *
 * Usage: `node eval/plan/grade-plan.mjs <results-file.json> [--rules eval/plan/coverage-rules.json]`
 * Writes `<results-file>.plan.json` and prints a summary table.
 *
 * Extracts ops via regex from execute `{code}` inputs (`service.op`, `codemode.skill.read`,
 * `codemode.search|catalog|spec|describe`). An op in `ARGUMENT_CLASSED_OPS` is classed per call
 * from its arguments, in execute code and in plain-operation tool inputs.
 * Meta-discovery is excluded from touched services; 600-char/unparseable inputs are flagged truncated.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { QA_CATEGORIES, QA_SERVICES } from "../qa/lib.mjs";
import { assertNotPlaygroundQuarantine } from "../playground/artifact-contract.mjs";

const PLAN_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_RULES_PATH = path.join(PLAN_DIR, "coverage-rules.json");
export const OP_CLASSES_PATH = path.join(PLAN_DIR, "op-classes.json");

/** Services that count toward the plan set; meta-discovery is bookkeeping. */
const PLAN_SERVICES = new Set([...QA_SERVICES].filter((service) => service !== "none"));
export const PLAN_CATEGORIES = new Set(QA_CATEGORIES);

// Single regex preserves op order inside a script.
const OP_RE =
  /\b(lumenloop|scout|stellarDocs|stellarOrg)\.(\w+)\s*\(|\bcodemode\.skill(?:\.read|_read)\s*\(|\bcodemode\.(search|catalog|spec|describe)\s*\(/g;

/**
 * Ops whose class depends on the call. `lumenloop.funding_search` lists SCF submissions (its
 * op-classes.json default, broad), and with a `record` it returns that one full application, a detail
 * read (scripts/description-notes.mjs). Extraction marks each such call `addressed`: true when it
 * names the key, false when it does not, null when its arguments cannot be read.
 */
export const ARGUMENT_CLASSED_OPS = Object.freeze({ "lumenloop.funding_search": "record" });

/** The argument text of a call whose `(` is at `open`, or null when the call is not closed. */
function callArgumentsAt(code, open) {
  let depth = 0;
  let quote = "";
  for (let at = open; at < code.length; at += 1) {
    const ch = code[at];
    if (quote) {
      if (ch === "\\") at += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) return code.slice(open + 1, at);
    }
  }
  return null;
}

/** Split text on commas outside strings and brackets. */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    const ch = text[at];
    if (quote) {
      if (ch === "\\") at += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, at));
      start = at + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * Whether execute-code call arguments name `key` with a value: true for a non-empty literal, a
 * shorthand, or an expression; false for an empty literal or an object literal without the key;
 * null for arguments that cannot be read (a variable, a spread or computed key, a clipped call).
 */
export function codeArgumentsName(argsText, key) {
  if (argsText === null || argsText === undefined) return null;
  const args = splitTopLevel(argsText);
  if (args.length === 0) return false;
  // Only a single object literal is readable: `{ ... }` spanning the whole first argument.
  const first = args[0];
  const body = first.startsWith("{") ? callArgumentsAt(first, 0) : null;
  if (body === null || body.length !== first.length - 2) return null;
  let unreadable = false;
  for (const member of splitTopLevel(body)) {
    if (member.startsWith("...") || member.startsWith("[")) {
      unreadable = true;
      continue;
    }
    const match = /^(?:(["'])((?:\\.|(?!\1).)*)\1|([A-Za-z_$][\w$]*))\s*(?::\s*([\s\S]*))?$/.exec(member);
    if (!match) {
      unreadable = true;
      continue;
    }
    if ((match[2] ?? match[3]) !== key) continue;
    const value = match[4]?.trim();
    if (value === undefined) return true; // shorthand: `{ record }`
    if (/^(?:null|undefined|""|''|``)$/.test(value)) return false;
    const literal = /^(["'])((?:\\.|(?!\1).)*)\1$/.exec(value);
    return literal ? literal[2].trim().length > 0 : true;
  }
  return unreadable ? null : false;
}

/** Whether a plain-operation tool input names `key` with a non-empty string; null when unreadable. */
export function toolInputNames(inputStr, key) {
  let input;
  try {
    input = typeof inputStr === "string" ? JSON.parse(inputStr) : inputStr;
  } catch {
    return null;
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  return typeof input[key] === "string" && input[key].trim().length > 0;
}

/**
 * Extract service ops in source order from a JSON-stringified execute `{code}` input.
 * Flags legacy 600-char slices or unparseable JSON as `truncated`. An `ARGUMENT_CLASSED_OPS` call
 * also carries `addressed`; it is null in an unparseable slice, whose code text is still escaped.
 */
export function extractExecuteOps(inputStr) {
  const raw = String(inputStr ?? "");
  let code = raw;
  let truncated = raw.length === 600; // pre-patch slice width; endsWith mid-token implied
  let readable = true;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.code === "string") code = parsed.code;
  } catch {
    truncated = true; // slice cut the JSON mid-token; regex the raw string instead
    readable = false;
  }
  const ops = [];
  for (const m of code.matchAll(OP_RE)) {
    const key = m[1] ? ARGUMENT_CLASSED_OPS[`${m[1]}.${m[2]}`] : undefined;
    if (key) {
      const addressed = readable ? codeArgumentsName(callArgumentsAt(code, m.index + m[0].length - 1), key) : null;
      ops.push({ service: m[1], op: m[2], addressed });
    } else if (m[1]) ops.push({ service: m[1], op: m[2] });
    else if (m[3]) ops.push({ service: "meta-discovery", op: m[3] });
    else ops.push({ service: "skills", op: "skill.read" });
  }
  return { ops, truncated };
}

/**
 * Class for one extracted op; falls back for the virtual services. An `ARGUMENT_CLASSED_OPS` call
 * with `addressed` true is detail, and with `addressed` null is "indeterminate", which like
 * "unknown" never counts on a progression. Without `addressed`, the op keeps its default class.
 */
export function classOf(service, op, opClasses, addressed) {
  if (ARGUMENT_CLASSED_OPS[`${service}.${op}`] && addressed !== undefined) {
    if (addressed === true) return "detail";
    if (addressed === null) return "indeterminate";
  }
  const cls = opClasses[`${service}.${op}`];
  if (cls) return cls;
  if (service === "skills") return "detail"; // skill.read = one skill by exact name
  if (service === "meta-discovery") return op === "search" || op === "catalog" ? "broad" : "meta";
  return "unknown"; // dynamic dispatch / drift — informational, never on a progression
}

/** Normalize a rule/override plan: acceptable always ⊇ required ∪ anyOf. */
function normalizePlan(plan) {
  const required = plan.required ?? [];
  const anyOf = plan.anyOf ?? [];
  const acceptable = [...new Set([...required, ...anyOf, ...(plan.acceptable ?? [])])];
  return { required, anyOf, acceptable, progressionExpected: Boolean(plan.progressionExpected) };
}

const asArray = (v) => (Array.isArray(v) ? v : [v]);

/**
 * Match one result row (id, tags, question) to its plan: overrides first,
 * then ordered rules top-to-bottom, first match wins. Throws if nothing
 * matches — coverage-rules.json must end in a catch-all.
 */
export function matchPlanRule(row, rulesDoc) {
  const override = rulesDoc.overrides?.[row.id];
  if (override) {
    // Overrides are stop-gaps wearing their provenance: refuse entries that
    // don't cite the coverage doc justifying why the category rule is wrong
    // here.
    if (typeof override.comment !== "string" || override.comment.trim().length < 20) {
      throw new Error(
        `coverage-rules.json override "${row.id}" is missing its comment (≥20 chars citing the coverage doc)`
      );
    }
    return { ruleId: `override:${row.id}`, plan: normalizePlan(override) };
  }
  for (const rule of rulesDoc.rules) {
    const m = rule.match ?? {};
    if (m.category !== undefined && !asArray(m.category).includes(row.tags?.category)) continue;
    if (m.service !== undefined && !asArray(m.service).includes(row.tags?.service)) continue;
    if (m.question !== undefined && !new RegExp(m.question, "i").test(row.question ?? "")) continue;
    return { ruleId: rule.id, plan: normalizePlan(rule.plan) };
  }
  throw new Error(`no coverage rule matched case ${row.id} — rules file is missing its catch-all`);
}

/**
 * Progression per touched service over the ordered op stream: did a broad op
 * of that service precede a detail op of that service? For "skills" (which
 * has no broad op of its own) the broad half may be satisfied by any earlier
 * discovery search (MCP search tool call or codemode.search/catalog).
 * Returns { perService: {svc: {broadCalls, detailCalls, broadBeforeDetail}}, progressionUsed }.
 */
export function detectProgression(orderedOps, opClasses) {
  const perService = {};
  const firstBroadAt = {}; // service → earliest broad index
  let firstDiscoveryAt = Infinity;
  let progressionUsed = false;
  orderedOps.forEach(({ service, op, addressed }, i) => {
    const cls = classOf(service, op, opClasses, addressed);
    if (service === "meta-discovery") {
      if (cls === "broad") firstDiscoveryAt = Math.min(firstDiscoveryAt, i);
      return;
    }
    const s = (perService[service] ??= { broadCalls: 0, detailCalls: 0, broadBeforeDetail: false });
    if (cls === "broad") {
      s.broadCalls++;
      firstBroadAt[service] = Math.min(firstBroadAt[service] ?? Infinity, i);
    } else if (cls === "detail") {
      s.detailCalls++;
      const broadAt = service === "skills" ? Math.min(firstBroadAt[service] ?? Infinity, firstDiscoveryAt) : (firstBroadAt[service] ?? Infinity);
      if (broadAt < i) {
        s.broadBeforeDetail = true;
        progressionUsed = true;
      }
    }
  });
  return { perService, progressionUsed };
}

/** True for transcript entries that are catalog-search MCP tool calls. */
const isSearchToolCall = (t) => /^mcp__.+__search/.test(t.tool ?? "");
const isExecuteToolCall = (t) => (t.tool ?? "").endsWith("execute");

/** Isolated harness tool: mcp__<server>__<service>_<operation>. */
export function extractPlainOperationTool(toolName) {
  const match = /^mcp__.+__(lumenloop|scout|stellarDocs|stellarOrg)_([A-Za-z0-9_]+)$/.exec(String(toolName ?? ""));
  return match ? { service: match[1], op: match[2] } : null;
}

/** Grade one result row against the rules + op classes. */
export function gradeRow(row, rulesDoc, opClasses) {
  const { ruleId, plan } = matchPlanRule(row, rulesDoc);

  // Ordered op stream: MCP search calls count as meta-discovery broad steps;
  // execute inputs contribute their extracted ops in source order.
  const orderedOps = [];
  let searchQueries = 0;
  let executeCalls = 0;
  let operationToolCalls = 0;
  let truncatedInputs = 0;
  for (const entry of row.transcript ?? []) {
    const plainOperation = extractPlainOperationTool(entry.tool);
    if (plainOperation) {
      operationToolCalls++;
      const key = ARGUMENT_CLASSED_OPS[`${plainOperation.service}.${plainOperation.op}`];
      orderedOps.push(key ? { ...plainOperation, addressed: toolInputNames(entry.input, key) } : plainOperation);
    } else if (isSearchToolCall(entry)) {
      searchQueries++;
      orderedOps.push({ service: "meta-discovery", op: "search" });
    } else if (isExecuteToolCall(entry)) {
      executeCalls++;
      const { ops, truncated } = extractExecuteOps(entry.input);
      if (truncated) truncatedInputs++;
      for (const op of ops) {
        if (op.service === "meta-discovery" && op.op === "search") searchQueries++;
        orderedOps.push(op);
      }
    }
  }

  const touchedServices = [...new Set(orderedOps.map((o) => o.service))]
    .filter((s) => PLAN_SERVICES.has(s))
    .sort();
  const onPlanSet = new Set(plan.acceptable);
  const requiredCovered =
    plan.required.every((s) => touchedServices.includes(s)) &&
    (plan.anyOf.length === 0 || plan.anyOf.some((s) => touchedServices.includes(s)));
  const onPlanRatio =
    touchedServices.length === 0
      ? null
      : touchedServices.filter((s) => onPlanSet.has(s)).length / touchedServices.length;
  const offPlanServices = touchedServices.filter((s) => !onPlanSet.has(s));
  const progression = detectProgression(orderedOps, opClasses);

  return {
    id: row.id,
    category: row.tags?.category ?? "unknown",
    service: row.tags?.service ?? "unknown",
    ruleId,
    progressionExpected: plan.progressionExpected,
    searchQueries,
    executeCalls,
    operationToolCalls,
    truncatedInputs,
    ops: orderedOps,
    touchedServices,
    requiredCovered,
    onPlanRatio,
    offPlanServices,
    progression: progression.perService,
    progressionUsed: progression.progressionUsed,
    verdictScore: row.verdict?.score ?? null
  };
}

/** Tally plan rows into the correlation summary (verdict × plan grades). */
export function summarizePlan(planRows) {
  const bucket = () => ({ correct: 0, partial: 0, wrong: 0, error: 0, total: 0 });
  const add = (b, score) => {
    b.total++;
    b[score in b ? score : "error"]++;
  };
  const byRequired = { covered: bucket(), missed: bucket() };
  const byProgression = { used: bucket(), skipped: bucket() };
  let progressionGraded = 0;
  const offPlanCounts = {};
  let onPlanSum = 0;
  let onPlanN = 0;
  let truncatedRows = 0;
  for (const r of planRows) {
    const score = r.verdictScore ?? "error";
    add(r.requiredCovered ? byRequired.covered : byRequired.missed, score);
    if (r.progressionExpected) {
      progressionGraded++;
      add(r.progressionUsed ? byProgression.used : byProgression.skipped, score);
    }
    for (const s of r.offPlanServices) offPlanCounts[s] = (offPlanCounts[s] ?? 0) + 1;
    if (r.onPlanRatio !== null) {
      onPlanSum += r.onPlanRatio;
      onPlanN++;
    }
    if (r.truncatedInputs > 0) truncatedRows++;
  }
  return {
    cases: planRows.length,
    requiredCoveredCount: byRequired.covered.total,
    meanOnPlanRatio: onPlanN ? onPlanSum / onPlanN : null,
    progressionGraded,
    progressionUsedCount: byProgression.used.total,
    byRequired,
    byProgression,
    offPlanCounts,
    truncatedRows
  };
}

/** Console table in the eval/qa/lib.mjs formatSummaryTable style. */
export function formatPlanSummaryTable(summary) {
  const line = (label, b) =>
    `${label.padEnd(26)} ${String(b.correct).padStart(3)} correct  ${String(b.partial).padStart(3)} partial  ${String(b.wrong).padStart(3)} wrong  ${String(b.error).padStart(2)} error  / ${b.total}`;
  const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : "n/a");
  const out = [
    `PLAN                       ${summary.requiredCoveredCount}/${summary.cases} requiredCovered (${pct(summary.requiredCoveredCount, summary.cases)})  mean onPlanRatio ${summary.meanOnPlanRatio === null ? "n/a" : summary.meanOnPlanRatio.toFixed(2)}`
  ];
  out.push("-- verdict × requiredCovered --");
  out.push(line("required covered", summary.byRequired.covered));
  out.push(line("required missed", summary.byRequired.missed));
  if (summary.progressionGraded > 0) {
    out.push(`-- verdict × progression (${summary.progressionGraded} cases where expected) --`);
    out.push(line("broad→detail used", summary.byProgression.used));
    out.push(line("broad→detail skipped", summary.byProgression.skipped));
  }
  const offPlan = Object.entries(summary.offPlanCounts).sort();
  if (offPlan.length) {
    out.push("-- off-plan touches (informational) --");
    for (const [svc, n] of offPlan) out.push(`${svc.padEnd(26)} ${n} case(s)`);
  }
  if (summary.truncatedRows > 0) {
    out.push(
      `NOTE: ${summary.truncatedRows} row(s) have legacy-truncated execute inputs (600-char slice) — op extraction undercounts; re-run eval/qa/run-qa.mjs (post-patch) for full-fidelity plans.`
    );
  }
  return out.join("\n");
}

async function main() {
  const args = process.argv.slice(2);
  const argVal = (flag) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };
  const resultsPath = args.find((a) => !a.startsWith("--") && a !== argVal("--rules"));
  if (!resultsPath) {
    console.error("usage: node eval/plan/grade-plan.mjs <results-file.json> [--rules eval/plan/coverage-rules.json]");
    process.exit(1);
  }
  const rulesPath = argVal("--rules") ?? DEFAULT_RULES_PATH;
  const rulesDoc = JSON.parse(readFileSync(rulesPath, "utf8"));
  const opClasses = JSON.parse(readFileSync(OP_CLASSES_PATH, "utf8")).classes;
  const results = JSON.parse(readFileSync(resultsPath, "utf8"));
  assertNotPlaygroundQuarantine(results, resultsPath);
  if (!Array.isArray(results.rows)) throw new Error(`${resultsPath}: missing rows[]`);

  const planRows = results.rows.map((row) => gradeRow(row, rulesDoc, opClasses));
  const summary = summarizePlan(planRows);

  const outPath = resultsPath.replace(/\.json$/, "") + ".plan.json";
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        meta: {
          resultsPath,
          rulesPath,
          rulesVersion: rulesDoc.version,
          opClassesPath: OP_CLASSES_PATH,
          gradedAt: new Date().toISOString()
        },
        summary,
        rows: planRows
      },
      null,
      2
    ) + "\n"
  );
  console.log(`wrote ${outPath}\n`);
  console.log(formatPlanSummaryTable(summary));
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) await main();
