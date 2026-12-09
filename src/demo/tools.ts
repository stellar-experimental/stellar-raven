/**
 * AI SDK `search` and `execute` tools for `/playground`, calling the in-process catalog
 * and executor directly (no HTTP hop to `/mcp`). Mirrors `src/mcp/tools.ts` with turn-scoped
 * demo caps enforced in-closure because `stepCountIs` does not cap tool calls within one step.
 * Worker-only: imports `src/executor/run.ts` (`cloudflare:workers`).
 */
import { tool } from "ai";
import * as z from "zod";
import { parseExpressionAt } from "acorn";
import {
  type RecoveryCandidate,
  type SearchConfidence,
  type SearchHit,
  type SearchPage,
  type SearchRecoveryMetadata,
  type WiderCandidate
} from "../catalog/search.ts";
import { prepareCatalogSearch } from "../catalog/search-resolution.ts";
import { loadCatalog } from "../catalog/load.ts";
import {
  SEARCH_DESCRIPTION,
  EXECUTE_DESCRIPTION,
  compactCard,
  hasBuildPlaybookHit,
  rankedSearchInputSchema,
  searchLimitSchema,
  searchNextSteps,
  executeInputSchema
} from "../mcp/tools.ts";
import type {
  ExecuteEvidenceSummary,
  ExecuteOperationSummary,
  ExecuteOutcome,
  ExecuteRunner
} from "../executor/run.ts";
import { getExecuteRunner } from "../executor/runner.ts";
import { createDetailLogBudget, type DetailLogBudget } from "../executor/providers.ts";
import { logEvent } from "../observability.ts";
import { searchEventFields } from "../observability-search.ts";
import {
  EXECUTE_ERROR_MAX_TOKENS,
  EXECUTE_LOGS_MAX_TOKENS,
  modelBoundaryMaxTokensFromEnv,
  truncateErrorForModel,
  truncateLogsForModel
} from "../policy/truncate.ts";
import { projectSourceBasisTelemetry } from "../policy/source-basis.ts";
import {
  candidateEvidenceSection,
  UNTRUSTED_DATA_GUIDANCE,
  detailOnlyHint,
  evidenceCheckpointBlock,
  type EvidenceRecoveryHint
} from "../policy/evidence-checkpoint.ts";
import { DEMO_CAPS, createDemoToolBudget, type DemoToolBudget } from "./budget.ts";
import type { DemoFrame } from "./frames.ts";

type SearchStructured = {
  hits: SearchHit[];
  total: number;
  truncated: boolean;
  recovery: RecoveryCandidate[];
  widerCandidates: WiderCandidate[];
  confidence: SearchConfidence;
  recoveryMetadata: SearchRecoveryMetadata;
  nextSteps: string;
};

const SOURCE_BASIS_CALL_LIMIT = 8;

export function evidenceOutcome(
  outcome: {
    ok: boolean;
    operationSummary: ExecuteOperationSummary;
    evidenceSummary: ExecuteEvidenceSummary;
  }
):
  | "execute-error"
  | "no-operations"
  | "data"
  | "empty-success"
  | "soft-empty"
  | "error"
  | "mixed" {
  if (!outcome.ok) return "execute-error";
  const summary = outcome.operationSummary;
  if (summary.total === 0) return "no-operations";
  const problemCount = summary.error + summary.softEmpty;
  if (summary.ok > 0 && problemCount > 0) return "mixed";
  if (summary.ok > 0 && outcome.evidenceSummary?.kind === "service-inconclusive") {
    return "empty-success";
  }
  if (summary.ok > 0) return "data";
  if (summary.error > 0 && summary.softEmpty > 0) return "mixed";
  return summary.error > 0 ? "error" : "soft-empty";
}

/**
 * Model-visible evidence label. The executor's "service-inconclusive" kind
 * covers ok calls with no rows, soft-empty calls, and errors together, so the
 * label names the outcomes that occurred instead of one shared word.
 */
export function evidenceLabel(operations: ExecuteOperationSummary, evidence: ExecuteEvidenceSummary): string {
  if (evidence.kind !== "service-inconclusive") return evidence.kind;
  const outcomes = [
    operations.ok > 0 ? "no-rows" : undefined,
    operations.softEmpty > 0 ? "soft-empty" : undefined,
    operations.error > 0 ? "error" : undefined
  ].filter((outcome) => outcome !== undefined);
  return `service-${outcomes.join("+")}`;
}

function hostEvidenceSummary(
  operations: ExecuteOperationSummary,
  evidence: ExecuteEvidenceSummary,
  truncated: boolean
): string {
  return [
    "--- host evidence summary ---",
    `evidence: ${evidenceLabel(operations, evidence)}`,
    `service operations: total=${operations.total} ok=${operations.ok} error=${operations.error} soft-empty=${operations.softEmpty}`,
    `skill content read: ${evidence.skillRead ? "yes" : "no"}; artifact reads: ${evidence.artifactReads}`,
    `model boundary: ${truncated ? "truncated; inspect the source-basis manifest above" : "complete"}`
  ].join("\n");
}

// Demo delta over the production page shape: a smaller default page (5, max 7).
// Cards reuse MCP's input-only `compactCard` so pagination/filtering inputs
// (`limit`, `hitsPerPage`, `query`) stay intact instead of being middle-clipped.
const DEMO_SEARCH_DEFAULT_LIMIT = 5;

// Both tools opt out of provider strict mode on purpose. The Playground sends
// the production MCP input schemas, and MCP clients call them best-effort, so
// strict decoding would measure a different contract. Strict mode would also
// need every `search` field required and nullable, and the schemas use
// `minLength`, which OpenAI does not list as a supported strict keyword.
// The OpenAI Responses provider sends `strict: false` for an omitted value too;
// stating it here keeps a provider default from making the choice.
const DEMO_TOOL_STRICT = false;

type AstNode = {
  type?: string;
  callee?: AstNode;
  object?: AstNode;
  property?: AstNode;
  computed?: boolean;
  name?: string;
  value?: unknown;
  arguments?: AstNode[];
  [key: string]: unknown;
};

function isIdentifier(node: AstNode | undefined, name: string): boolean {
  return node?.type === "Identifier" && node.name === name;
}

function isPromiseAllObjectCall(node: AstNode): boolean {
  const callee = node.callee;
  if (node.type !== "CallExpression" || callee?.type !== "MemberExpression") return false;
  if (!isIdentifier(callee.object, "Promise")) return false;
  const property = callee.property;
  const allProperty =
    callee.computed === true
      ? property?.type === "Literal" && property.value === "all"
      : isIdentifier(property, "all");
  return allProperty && node.arguments?.[0]?.type === "ObjectExpression";
}

function walkAst(node: AstNode, visit: (node: AstNode) => boolean): boolean {
  if (visit(node)) return true;
  for (const [key, value] of Object.entries(node)) {
    if (key === "parent") continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === "object" && walkAst(item as AstNode, visit)) return true;
      }
    } else if (value && typeof value === "object" && walkAst(value as AstNode, visit)) {
      return true;
    }
  }
  return false;
}

function demoExecutePreflightError(code: string): string | null {
  try {
    const ast = parseExpressionAt(code, 0, { ecmaVersion: "latest" }) as unknown as AstNode;
    if (!walkAst(ast, isPromiseAllObjectCall)) return null;
    return "invalid demo execute script: `Promise.all({ ... })` is not valid JavaScript fanout because `Promise.all` requires an array/iterable. Rewrite as `const [a, b] = await Promise.all([callA, callB])`, then build a named result object from those values.";
  } catch {
    // Let the real sandbox return syntax/runtime diagnostics; this preflight
    // only catches a known-good parse with a known-bad Promise.all shape.
    return null;
  }
}

export function buildDemoTools(opts: {
  env: Env;
  emit: (f: DemoFrame) => void;
  budget?: DemoToolBudget;
  detailLogBudget?: DetailLogBudget;
  runExecute?: ExecuteRunner;
}): {
  tools: Record<string, unknown>;
  budgetReport: () => DemoToolBudget;
} {
  const { env, emit } = opts;
  const modelBoundaryMaxTokens = modelBoundaryMaxTokensFromEnv(env as unknown as Record<string, unknown>);
  // This object is created once by chat.ts and shared across fallback model
  // attempts. If callers omit it, a standalone turn budget is created for
  // direct smoke tests.
  const budget = opts.budget ?? createDemoToolBudget();
  const detailLogBudget = opts.detailLogBudget ?? createDetailLogBudget();

  const search = tool({
    description: `${SEARCH_DESCRIPTION}\n\nPlayground evidence rule: search hits are navigation metadata and callable signatures, not sufficient factual evidence for the answer. Use execute to obtain factual service or skill results.`,
    inputSchema: z.object({
      ...rankedSearchInputSchema,
      limit: searchLimitSchema(DEMO_SEARCH_DEFAULT_LIMIT, DEMO_CAPS.maxSearchLimit)
    }),
    strict: DEMO_TOOL_STRICT,
    execute: async (args) => {
      const id = crypto.randomUUID();
      emit({ type: "tool-start", id, tool: "search", input: args });
      const t0 = Date.now();
      const catalog = await loadCatalog();

      // Mirror the MCP handler: a near-miss
      // `service` keeps the zero-hit response SHAPE with the diagnosis in
      // nextSteps. Same event fields under a demo-distinguishable evt name.
      const respond = (structured: SearchStructured, page: SearchPage | null) => {
        logEvent("demo-search", {
          ...searchEventFields({
            query: args.query,
            requestedLimit: args.limit ?? null,
            page,
            summary: structured
          }),
          responseChars: JSON.stringify(structured).length,
          ms: Date.now() - t0
        });
        emit({ type: "tool-result", id, tool: "search", ok: true, output: structured });
        return structured;
      };

      if (budget.searchCalls >= DEMO_CAPS.maxSearchCallsPerTurn) {
        budget.searchRefusals += 1;
        const refusal: SearchStructured = {
          hits: [],
          total: 0,
          truncated: false,
          recovery: [],
          widerCandidates: [],
          confidence: { hitCount: 0, topScoreGap: null, topScoreTiers: null },
          recoveryMetadata: { serviceFilterExcludedSkills: [] },
          nextSteps: "Search call limit reached for this demo turn. Earlier hits are navigation only; use an exact discovered id in execute if an execute call remains, then summarize only from factual tool evidence."
        };
        logEvent("demo-search-refused", {
          reason: "call-limit",
          ...searchEventFields({
            query: args.query,
            requestedLimit: args.limit ?? null,
            page: null,
            summary: null
          }),
          searchCalls: budget.searchCalls,
          searchRefusals: budget.searchRefusals
        });
        emit({ type: "tool-result", id, tool: "search", ok: false, output: refusal });
        return refusal;
      }
      budget.searchCalls += 1;
      const remainingSearches = Math.max(0, DEMO_CAPS.maxSearchCallsPerTurn - budget.searchCalls);

      const prepared = prepareCatalogSearch(catalog, args.service);
      if (!prepared.ok) {
        budget.unknownServiceSearches += 1;
        return respond({
          hits: [],
          total: 0,
          truncated: false,
          recovery: [],
          widerCandidates: [],
          confidence: { hitCount: 0, topScoreGap: null, topScoreTiers: null },
          recoveryMetadata: { serviceFilterExcludedSkills: [] },
          nextSteps:
            remainingSearches > 0
              ? `Unknown service "${prepared.issue.service}" — service filter values are exact-match. Valid services: ${prepared.issue.validServices.join(", ")}. Retry with one of those exact values, or drop the \`service\` filter.`
              : `Unknown service "${prepared.issue.service}" — service filter values are exact-match. Valid services: ${prepared.issue.validServices.join(", ")}. No top-level search calls remain; use \`codemode.search\` inside \`execute\` with one of those exact values or without \`service\`.`
        }, null);
      }

      const recoveryStage = prepared.checkRecoveryIds(args.recoverFrom);
      if (!recoveryStage.ok) {
        return respond({
          hits: [],
          total: 0,
          truncated: false,
          recovery: [],
          widerCandidates: [],
          confidence: { hitCount: 0, topScoreGap: null, topScoreTiers: null },
          recoveryMetadata: { serviceFilterExcludedSkills: [] },
          nextSteps:
            remainingSearches > 0
              ? `Unknown recoverFrom operation id(s): ${recoveryStage.issue.ids.map((id) => JSON.stringify(id)).join(", ")}. Recovery ids are exact-match; discover valid operations with search first.`
              : `Unknown recoverFrom operation id(s): ${recoveryStage.issue.ids.map((id) => JSON.stringify(id)).join(", ")}. Recovery ids are exact-match; no top-level search calls remain, so discover valid operations with \`codemode.search\` inside \`execute\` first.`
        }, null);
      }

      const effectiveLimit = Math.min(args.limit ?? DEMO_SEARCH_DEFAULT_LIMIT, DEMO_CAPS.maxSearchLimit);
      const { page, recovery: rawRecovery } = recoveryStage.resolve({
        query: args.query,
        kind: args.kind,
        // Demo delta: page size clamped to DEMO_CAPS.maxSearchLimit (matching the demo inputSchema max).
        limit: effectiveLimit,
        reason: args.reason
      });
      const { total, truncated } = page;
      const compact = <T extends { id: string; description: string; signature?: string }>(card: T): T =>
        compactCard(catalog, card);
      const hits = page.hits.map(compact);
      const widerCandidates = page.widerCandidates.map(compact);
      const recovery = rawRecovery.map(compact);
      if (truncated) budget.searchTruncatedCalls += 1;
      const budgetNote =
        remainingSearches > 0
          ? ` (${remainingSearches} search call${remainingSearches === 1 ? " remains" : "s remain"}; hits are navigation only, not factual evidence.)`
          : " (No top-level search calls remain; use codemode.search inside execute if needed; hits are navigation only, not factual evidence.)";
      const nextSteps = `${searchNextSteps(page, {
        buildPlaybookHit: hasBuildPlaybookHit(catalog, page.hits),
        canRaiseLimit: effectiveLimit < DEMO_CAPS.maxSearchLimit,
        canSearchAgain: remainingSearches > 0
      })}${budgetNote}`;
      return respond({
        hits,
        total,
        truncated,
        recovery,
        widerCandidates,
        confidence: page.confidence,
        recoveryMetadata: {
          serviceFilterExcludedSkills: page.recoveryMetadata.serviceFilterExcludedSkills.map(compact)
        },
        nextSteps
      }, page);
    }
  });

  const execute = tool({
    description: EXECUTE_DESCRIPTION,
    inputSchema: z.object(executeInputSchema),
    strict: DEMO_TOOL_STRICT,
    execute: async (args) => {
      const id = crypto.randomUUID();
      emit({ type: "tool-start", id, tool: "execute", input: args });

      const refuse = (reason: string, error: string) => {
        const refusal = { ok: false as const, error };
        budget.executeRefusals += 1;
        budget.latestExecuteFailed = true;
        budget.latestExecuteTruncated = false;
        budget.latestOperations = { total: 0, ok: 0, error: 0, softEmpty: 0 };
        budget.latestExecuteEvidence = null;
        budget.latestRecoveryHint = null;
        logEvent("demo-execute-refused", {
          reason,
          codeChars: args.code.length,
          executeCalls: budget.executeCalls,
          executeRefusals: budget.executeRefusals
        });
        emit({ type: "tool-result", id, tool: "execute", ok: false, output: refusal });
        return refusal;
      };
      if (budget.executeCalls >= DEMO_CAPS.maxExecuteCallsPerTurn) {
        return refuse("call-limit", "execute call limit reached for this turn");
      }
      if (args.code.length > DEMO_CAPS.maxExecuteCodeChars) {
        return refuse(
          "code-too-long",
          `execute code too long for the demo: ${args.code.length} chars (max ${DEMO_CAPS.maxExecuteCodeChars}). Write a shorter script — select fields and aggregate in-sandbox instead of inlining data.`
        );
      }
      const preflightError = demoExecutePreflightError(args.code);
      if (preflightError) {
        return refuse("invalid-promise-all-object", preflightError);
      }
      budget.executeCalls += 1;

      const t0 = Date.now();
      let outcome: ExecuteOutcome;
      try {
        outcome = opts.runExecute
          ? await opts.runExecute(args.code)
          : await (await getExecuteRunner(env))(args.code, undefined, detailLogBudget);
      } catch (e) {
        // The runner is designed never to throw; belt-and-braces anyway.
        outcome = {
          ok: false as const,
          error: e instanceof Error ? e.message : String(e),
          errorName: "other" as const,
          logs: [],
          operationSummary: { total: 0, ok: 0, error: 0, softEmpty: 0 },
          sourceSummary: {},
          evidenceSummary: {
            kind: "none",
            skillRead: false,
            buildAuthoritySkillIds: [],
            buildAuthorityRoles: [],
            artifactReads: 0
          }
        };
      }
      if (!outcome.ok) budget.executeFailures += 1;
      if (outcome.ok && outcome.truncated) budget.executeResultTruncated += 1;
      budget.latestExecuteFailed = !outcome.ok;
      budget.latestExecuteTruncated = outcome.ok && outcome.truncated;
      budget.operations.total += outcome.operationSummary.total;
      budget.operations.ok += outcome.operationSummary.ok;
      budget.operations.error += outcome.operationSummary.error;
      budget.operations.softEmpty += outcome.operationSummary.softEmpty;
      const latest = outcome.operationSummary;
      budget.latestOperations = {
        total: latest.total,
        ok: latest.ok,
        error: latest.error,
        softEmpty: latest.softEmpty
      };
      budget.latestExecuteEvidence = outcome.evidenceSummary.kind;
      const recoveryHint = outcome.ok ? (outcome.recoveryHint ?? null) : null;
      // Detail pointers travel in the result itself and never spend the turn's single
      // recovery-advice cycle: a detail-only hint must not suppress a later alternatives hint.
      const alternativesHint = recoveryHint && recoveryHint.candidates.length > 0 ? recoveryHint : null;
      let visibleRecoveryHint: EvidenceRecoveryHint | null = null;
      if (alternativesHint) {
        budget.recoveryHintedExecutes += 1;
        if (!budget.recoveryAdviceDelivered && budget.latestRecoveryHint === null) {
          budget.latestRecoveryHint = alternativesHint;
          visibleRecoveryHint = alternativesHint;
          // The standalone checkpoint is already model-visible in this tool
          // result, so reserve the turn's single hint cycle immediately. The
          // next prepareStep may restate this same pending hint, but no later
          // execute may surface a second cycle.
          budget.recoveryAdviceDelivered = true;
        } else {
          budget.recoveryAdviceSuppressed += 1;
          // A later execute supersedes the pending "latest execute" note.
          // The first checkpoint was already delivered, so do not retain
          // stale source-operation claims for the next step boundary.
          budget.latestRecoveryHint = null;
        }
      } else {
        // Structural failure/no-evidence recovery must describe this execute,
        // not a prior hint-bearing one from the same model step.
        budget.latestRecoveryHint = null;
      }
      // Match MCP's tighter UTF-16 diagnostic log/error budgets (1,000 / 1,500 tokens).
      const logsMaxTokens = Math.min(modelBoundaryMaxTokens, EXECUTE_LOGS_MAX_TOKENS);
      const errorMaxTokens = Math.min(modelBoundaryMaxTokens, EXECUTE_ERROR_MAX_TOKENS);
      const shapedLogs = truncateLogsForModel(outcome.logs.join("\n"), logsMaxTokens);
      const shapedError = outcome.ok ? null : truncateErrorForModel(outcome.error, errorMaxTokens);

      const logsBlock =
        outcome.logs.length > 0
          ? `\n\n--- console (${outcome.logs.length} lines) ---\n${shapedLogs.text}`
          : "";
      const truncationAdvisory =
        outcome.ok && outcome.truncated
          ? "\n\n--- demo advisory ---\nThis execute result was truncated. Answer only from the visible returned fields (stating that the result was truncated if completeness is affected), or project fewer fields / slice arrays if execute budget remains."
          : "";
      const evidenceBlock = hostEvidenceSummary(
        outcome.operationSummary,
        outcome.evidenceSummary,
        outcome.ok && outcome.truncated
      );
      const evidenceCheckpoint = outcome.ok
        ? evidenceCheckpointBlock(visibleRecoveryHint ?? detailOnlyHint(recoveryHint) ?? undefined)
        : "";
      const hasPriorArtPreflight = Boolean(
        outcome.operationSummary.priorArtCandidates &&
          outcome.evidenceSummary.buildAuthoritySkillIds?.length
      );
      const candidateBlock = outcome.ok
        ? candidateEvidenceSection({
            candidateEvidence: outcome.operationSummary.candidateEvidence,
            uncorroboratedEvidence: outcome.operationSummary.uncorroboratedEvidence,
            hasPriorArtPreflight,
            // The Playground never renders the PRIOR-ART block, so a build-stage run keeps the guard line.
            priorArtBlockRenders: false,
            exactEvidence: outcome.exactEvidence
          })
        : "";

      const untrustedFailureBlock = !outcome.ok && outcome.untrustedData ? `\n\n${UNTRUSTED_DATA_GUIDANCE}` : "";
      const text = outcome.ok
        ? `${outcome.result}\n\n${evidenceBlock}${candidateBlock}${evidenceCheckpoint}${truncationAdvisory}${logsBlock}`
        : `Execution failed: ${shapedError ? shapedError.text : outcome.error}${untrustedFailureBlock}\n\n${evidenceBlock}${logsBlock}`;

      logEvent("demo-execute", {
        ok: outcome.ok,
        ms: Date.now() - t0,
        codeChars: args.code.length,
        resultOriginalChars: outcome.ok ? (outcome.resultOriginalChars ?? outcome.result.length) : null,
        resultReturnedChars: outcome.ok ? text.length : null,
        resultOriginalApproxTokens: outcome.ok ? outcome.resultApproxOriginalTokens : null,
        resultLimitTokens: outcome.ok ? outcome.resultMaxTokens : null,
        resultLimitChars: outcome.ok ? outcome.resultMaxChars : null,
        resultTruncated: outcome.ok ? outcome.truncated : null,
        logLines: outcome.logs.length,
        logsTruncated: shapedLogs.truncated,
        errorTruncated: shapedError ? shapedError.truncated : null,
        artifactReadCount: outcome.evidenceSummary.artifactReads,
        artifactReadBytes: outcome.artifactReadBytes ?? 0,
        codemodeHelpers: outcome.codemodeHelpers ?? null,
        operationSummary: outcome.operationSummary,
        sources: outcome.sourceSummary,
        errorName: outcome.ok ? null : outcome.errorName,
        evidenceSummary: outcome.evidenceSummary,
        evidenceOutcome: evidenceOutcome(outcome),
        recoveryHint,
        recoveryAdviceVisible: visibleRecoveryHint !== null,
        recoveryAdviceDelivered: budget.recoveryAdviceDelivered,
        recoveryAdviceSuppressed: budget.recoveryAdviceSuppressed,
        sourceBasis: outcome.ok
          ? projectSourceBasisTelemetry(outcome.sourceBasis, SOURCE_BASIS_CALL_LIMIT)
          : null
      });
      emit({ type: "tool-result", id, tool: "execute", ok: outcome.ok, output: text });
      return text;
    }
  });

  return {
    tools: { search, execute },
    budgetReport: () => ({
      ...budget,
      operations: { ...budget.operations },
      latestOperations: { ...budget.latestOperations }
    })
  };
}
