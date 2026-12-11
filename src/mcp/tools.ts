/**
 * MCP tool registration for `search` and `execute` (ARCHITECTURE.md, ADR-0001).
 * `runExecute` is injected so this module stays plain-Node-testable without importing
 * `@cloudflare/codemode` (`cloudflare:workers`). Errors never throw across the tool boundary.
 */
import * as z from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import {
  clipProse,
  renderSignature,
  type RecoveryCandidate,
  type SearchConfidence,
  type SearchHit,
  type SearchPage,
  type SearchRecoveryMetadata,
  type WiderCandidate
} from "../catalog/search.ts";
import type { Catalog } from "../catalog/types.ts";
import { prepareCatalogSearch } from "../catalog/search-resolution.ts";
import { loadCatalog } from "../catalog/load.ts";
import { SEARCH_KINDS, RETRIEVAL_REASONS } from "../catalog/types.ts";
import type { ExecuteCallContext, ExecuteRunner } from "../executor/run.ts";
import { projectSourceBasisTelemetry } from "../policy/source-basis.ts";
import { logEvent } from "../observability.ts";
import { searchEventFields } from "../observability-search.ts";
import {
  EXECUTE_ERROR_MAX_TOKENS,
  EXECUTE_LOGS_MAX_TOKENS,
  truncateErrorForModel,
  truncateLogsForModel
} from "../policy/truncate.ts";
import {
  candidateEvidenceSection,
  evidenceCheckpointBlock,
  UNTRUSTED_DATA_GUIDANCE
} from "../policy/evidence-checkpoint.ts";
import { FAMILY_LINE, SEARCH_OPENING } from "./family-text.ts";

export { SEARCH_KINDS };

export const SEARCH_TOOL_NAME = "search";
export const EXECUTE_TOOL_NAME = "execute";
const SEARCH_TOOL_TITLE = "Discover Stellar tools and skills";
const EXECUTE_TOOL_TITLE = "Run Stellar research code";
const SOURCE_BASIS_TELEMETRY_CALL_LIMIT = 12;
/** The public page is seven cards; `limit` changes it. The catalog default stays the ranker's own. */
export const SEARCH_DEFAULT_LIMIT = 7;
export const SEARCH_MAX_LIMIT = 50;
export const SEARCH_CARD_DESCRIPTION_CHARS = 220;
export const SEARCH_NEXT_STEPS_MAX_CHARS = 400;

/** The `limit` input, telling the model the default and max of the surface that serves it. */
export function searchLimitSchema(defaultLimit: number, maxLimit = SEARCH_MAX_LIMIT) {
  return z
    .number()
    .int()
    .min(1)
    .max(maxLimit)
    .optional()
    .describe(`Maximum number of hits to return (default ${defaultLimit}, max ${maxLimit}).`);
}

export const rankedSearchInputSchema = {
  query: z
    .string()
    .min(1)
    .describe(
      "Targeted search query for one candidate source family, e.g. \"soroban contract storage\" or \"validator directory\"."
    ),
  kind: z
    .enum(SEARCH_KINDS)
    .optional()
    .describe(
      "Restrict ranked results to a service operation or a whole skill. Skill sections are exact-read affordances exposed on whole-skill hits through availableSections, not independent search hits."
    ),
  service: z
    .string()
    .optional()
    .describe(
      "Restrict results to one service namespace, e.g. \"lumenloop\", \"scout\", \"stellarDocs\", or \"stellarOrg\"."
    ),
  limit: searchLimitSchema(SEARCH_DEFAULT_LIMIT),
  recoverFrom: z
    .array(z.string().min(1))
    .max(10)
    .optional()
    .describe(
      "Caller-reported exact operation ids already attempted. The host validates exact ids and exposure, not an execution ledger. Returns bounded recovery candidates separately from ranked hits; ids are never fuzzy-resolved."
    ),
  reason: z
    .enum(RETRIEVAL_REASONS)
    .optional()
    .describe(
      "Why the caller reports the operation was insufficient: empty, weak, adjacent, ambiguous, or partial. Filters recovery candidates without changing hit ranking."
    )
};

export const executeInputSchema = {
  code: z
    .string()
    .min(1)
    .describe(
      "JavaScript async arrow function to execute in the sandbox, e.g. async () => { ... return result; }"
    )
};

// Model-facing strings stay within the binding client cuts (test/mcp-instructions.test.ts,
// test/helpers/mcp-tool-metadata.ts: 2,033 chars overall; 117-char first line on descriptions;
// 200-char first line on server instructions) and name only exposed operations/skills (ADR-0003).
// Mistake recovery lives on host errors (src/executor), not here. Shared with the Playground.
export const UPSTREAM_DOC_LINKS = `Upstream docs: Lumenloop https://api.lumenloop.com/v1/docs; Scout https://stellarlight.xyz/api/openapi.json; Stellar Docs https://developers.stellar.org/docs.`;

export const SEARCH_DESCRIPTION = `${SEARCH_OPENING}

## Workflow

1. Plan which source families could ground the answer before searching:
${FAMILY_LINE}
Most questions have a primary family and a corroborating one — pick both up front.
2. \`search\` once per candidate family: two or three targeted queries (with \`service\`/\`kind\` filters where the family is known) beat one broad phrase. Vary vocabulary: an entity name first, then a capability phrase.
3. Write ONE \`execute\` script that composes SEVERAL relevant operations: fan out broad calls with Promise.all, then make targeted follow-up calls from what comes back.
4. Match breadth to the claim: an exact directory/index lookup can answer a closed-world membership question, but an open-world identity, history, or obscure-topic question needs a broad content/research family in the same script.

## Hits

Each hit has its exact \`id\`, a short description, a \`signature\` (input type and call line), and the payload field names under \`r.data\` (\`outputKeys\`, \`outputItemKeys\`). Skill hits list \`availableSections\` for \`codemode.skill.read\`. \`codemode.describe("<exact id>")\` inside \`execute\` returns the full description and bounded types. Hit order is the ranking. \`widerCandidates\` are advisory directory or broad operations for when no hit fits. Never guess ids.

${UPSTREAM_DOC_LINKS}`;

export const EXECUTE_DESCRIPTION = `Run one JavaScript async arrow function in a sandbox with no network. It calls only operations found with \`search\`.

The ONLY globals are \`lumenloop\`, \`scout\`, \`stellarDocs\`, \`stellarOrg\`, \`codemode\`, and standard JavaScript (\`fetch()\` fails). Call operation ids like \`scout.searchResearch\` inside this script, never as top-level tools. Ids are exact-match: copy them from search hits.

Compose in ONE script: independent calls in parallel, then follow-ups built from their results, then return a small projection. The return value is the result, capped near 6k tokens: select fields and slice arrays. A list row is a summary; call the detail operation before answering specifics.

async () => {
  const [dir, docs] = await Promise.all([
    lumenloop.projects_search({ query: "soroswap", match: "words", limit: 3 }),
    stellarDocs.search_docs({ query: "AMM liquidity pool", hitsPerPage: 3 })
  ]);
  const top = dir.ok ? dir.data.items[0] : null;
  const detail = top ? await lumenloop.projects_get({ project: top.slug }) : null;
  return { project: detail?.ok ? detail.data.item : null, docs: docs.ok ? docs.data.hits.map(h => h.url) : docs.error };
}

Every call resolves, never throws, to { ok: true, data, asOf, asOfBasis, caveat? } or { ok: false, error: { kind, message, code?, field?, hint? } }. Check \`r.ok\` first. Payload fields live under \`.data\`: \`r.data.<outputKey>\` (\`items\` or \`documents\`, per \`outputKeys\`), never \`r.items\`. Artifact reads use the same envelope. \`error.kind\` "soft-empty" means the service had nothing for that lookup: inconclusive, not evidence of absence. \`caveat\` "no-rows" is ok data with no rows, true only at that source's scope; "unverified-match" marks semantic candidates, not confirmed identity.

Helpers:
- \`codemode.describe(id)\`: full prose & output types (\`{ includeOutputSchema: true }\` for JSON).
- \`codemode.search(query)\`: search mid-script.
- \`codemode.skill.read(id, { sections: [...] })\`: playbook sections; \`r.data.sections\` is an ARRAY of { section, content, url }.`;

/**
 * MCP initialize-time instructions (SDK ServerOptions.instructions). Clients
 * that inject them put them in the system prompt, where they outlive per-tool
 * descriptions over a long session. This is the complete workflow and evidence
 * contract and fits inside Grok's 2,033-character cut; it names the envelope
 * without restating the payload-access rule (owned by EXECUTE_DESCRIPTION).
 * Per-family orientation lives in the `search` description (FAMILY_LINE).
 */
export const SERVER_INSTRUCTIONS = `Unified Stellar-ecosystem gateway: \`search\` discovers service operations and skills. \`execute\` composes them in sandboxed JavaScript.

Workflow: classify claim scope; plan source families; \`search\` each family with vocabulary; write ONE \`execute\` script. Use Promise.all for independent calls, then follow up from results. Use \`codemode.describe("<exact id>")\` for full prose and bounded output types (pass \`{ includeOutputSchema: true }\` for JSON schema). Filter raw list rows (and nested field variants) before projecting compact columns. Read sections via \`codemode.skill.read(id, { sections })\`.

Every service call resolves to { ok: true, data, asOf, asOfBasis, caveat? } or { ok: false, error: { kind, message, code?, field?, hint? } }. error.kind is "error" or "soft-empty" (inconclusive, NOT evidence of absence). \`asOf\` is an upstream-stated date, or the observation time when \`asOfBasis\` is "observed". An ok \`caveat\` is "no-rows" or "unverified-match". A closed-world exact empty applies only there. For an open-world identity, history, or topic question, ok results with a \`caveat\`, or off-target or adjacent rows, ground nothing: make one broad pass. Use \`lumenloop.documents_search\` for content and speech, \`scout.searchResearch\` for history, and \`stellarDocs.search_docs\` for technical text. Require exact identity or canonical slug plus source and date before attribution; otherwise say unverified or ask for context.

Evidence discipline: copy exact symbols, types, formulas, and identifiers from results. State visible source conflicts instead of choosing silently.

Host blocks preserve metadata and truncation. Read listed artifacts with \`codemode.artifact.info(id)\` / \`codemode.artifact.read(id)\`, then return a compact projection. Operation and skill ids are exact-match — never guess them; discover via \`search\` or \`codemode.search\` mid-script.`;

type SearchCard = { id: string; description: string; signature?: string };

/**
 * The public search page shows each entry as a card: a short description and
 * an input-only signature with short field prose. `outputKeys` and
 * `outputItemKeys` already name the payload fields, and `codemode.describe(id)`
 * returns the full description and the output type within its size bound. An entry's `cardCaveat` is the one line the cut
 * must not drop: it takes its room out of the same description budget.
 */
export function compactCardDescription(catalog: Catalog, id: string, description: string): string {
  const caveat = catalog.entries.find((e) => e.id === id)?.cardCaveat;
  return caveat
    ? `${clipProse(description, SEARCH_CARD_DESCRIPTION_CHARS - caveat.length - 1)} ${caveat}`
    : clipProse(description, SEARCH_CARD_DESCRIPTION_CHARS);
}

export function compactCard<T extends SearchCard>(catalog: Catalog, card: T): T {
  const entry = catalog.entries.find((e) => e.id === card.id);
  const signature = entry && card.signature !== undefined && renderSignature(entry, { inputOnly: true });
  return {
    ...card,
    description: compactCardDescription(catalog, card.id, card.description),
    ...(signature ? { signature } : {})
  };
}

/**
 * A conditional reminder for a page that shows a build playbook: if the caller is designing
 * something new, run the prior-art pass first. A playbook hit does not show design intent, so the
 * sentence asks. It rides only on a page with no wider-candidate advice, which keeps the hint in bound.
 */
const PRIOR_ART_NEXT_STEP =
  " Designing something new? Before the architecture, make one bounded prior-art pass in the same script: `scout.searchRepos`, `scout.searchProjects`.";

export function hasBuildPlaybookHit(
  catalog: Catalog,
  hits: ReadonlyArray<Pick<SearchHit, "id">>
): boolean {
  return hits.some(
    (hit) => catalog.entries.find((e) => e.id === hit.id)?.buildAuthorityRoles !== undefined
  );
}

export type SearchNextStepsOptions = {
  buildPlaybookHit?: boolean;
  /** False when the caller already hit the surface's maximum page limit. */
  canRaiseLimit?: boolean;
  /** False when the surface has no further top-level `search` calls left. */
  canSearchAgain?: boolean;
};

/**
 * The one hint a search response carries. It says what to do with this page
 * and nothing the tool descriptions already say; test/server.test.ts holds the
 * SEARCH_NEXT_STEPS_MAX_CHARS bound for every branch.
 */
export function searchNextSteps(
  page: Pick<SearchPage, "hits" | "truncated" | "widerCandidates">,
  options: SearchNextStepsOptions = {}
): string {
  const { hits, truncated, widerCandidates } = page;
  const canRaiseLimit = options.canRaiseLimit ?? true;
  const canSearchAgain = options.canSearchAgain ?? true;
  const truncatedAdvice = !truncated
    ? ""
    : !canSearchAgain
      ? " More entries matched than shown: use `codemode.search` inside `execute` if none of these fit."
      : canRaiseLimit
        ? " More entries matched than shown: raise `limit` or vary the query if none of these fit."
        : " More entries matched than shown: vary the query if none of these fit.";
  const base =
    hits.length > 0
      ? `Compose the relevant hits in ONE \`execute\` script, copying each id and input field exactly.${truncatedAdvice}`
      : canSearchAgain
        ? "No hits. Try another source family, different vocabulary (an entity name, then a capability phrase), or drop the filters. One empty search does not show that a capability is missing."
        : "No hits. Use `codemode.search` inside `execute` with another source family, different vocabulary, or dropped filters. One empty search does not show that a capability is missing.";
  if (widerCandidates.some((candidate) => candidate.basis === "short-query-directory")) {
    return `${base} This one-word query matched no operation name: if no hit names the entity, look it up with the directory operation in \`widerCandidates\`.`;
  }
  if (widerCandidates.length === 0) return hits.length > 0 && options.buildPlaybookHit ? `${base}${PRIOR_ART_NEXT_STEP}` : base;
  return hits.length > 0
    ? `${base} No hit is a strong match: prefer the leading hit that fits, or make one bounded pass over the broad operations in \`widerCandidates\`.`
    : `${base} Before retrying, make one bounded pass over the broad operations in \`widerCandidates\`.`;
}

export type RegisterToolsOptions = {
  /**
   * The sandbox runner from src/executor/run.ts (createExecuteRunner(env)).
   * Injected by src/server.ts; omitted in plain-Node tests, where `execute`
   * answers with an error-as-data explaining the sandbox is not wired.
   */
  runExecute?: ExecuteRunner;
  executeContext?: () => ExecuteCallContext;
  /**
   * Host-side token cap for all execute model-boundary channels: final result
   * is shaped by the runner, logs/errors here.
   */
  modelBoundaryMaxTokens?: number;
};

/**
 * Register the model-facing tools on a (fresh, per-request) McpServer.
 */
export function registerTools(server: McpServer, options: RegisterToolsOptions = {}): void {
  server.registerTool(
    SEARCH_TOOL_NAME,
    {
      title: SEARCH_TOOL_TITLE,
      description: SEARCH_DESCRIPTION,
      inputSchema: z.object(rankedSearchInputSchema),
      annotations: {
        // Directory review reads annotations.title; clients prefer the top-level title.
        title: SEARCH_TOOL_TITLE,
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async (args) => {
      const t0 = Date.now();
      const catalog = await loadCatalog();

      const respond = (structured: {
        hits: SearchHit[];
        total: number;
        truncated: boolean;
        recovery: RecoveryCandidate[];
        widerCandidates: WiderCandidate[];
        confidence: SearchConfidence;
        recoveryMetadata: SearchRecoveryMetadata;
        nextSteps: string;
      }, page: SearchPage | null, isError?: true) => {
        const text = JSON.stringify(structured);
        logEvent("search", {
          source: "tool",
          ...searchEventFields({
            query: args.query,
            requestedLimit: args.limit ?? null,
            page,
            summary: structured
          }),
          // Keep response size observable for compaction and future limits.
          responseChars: text.length,
          ms: Date.now() - t0
        });
        return {
          content: [{ type: "text" as const, text }],
          ...(isError === undefined ? {} : { isError })
        };
      };

      const prepared = prepareCatalogSearch(catalog, args.service);
      if (!prepared.ok) {
        return respond({
          hits: [],
          total: 0,
          truncated: false,
          recovery: [],
          widerCandidates: [],
          confidence: { hitCount: 0, topScoreGap: null, topScoreTiers: null },
          recoveryMetadata: { serviceFilterExcludedSkills: [] },
          nextSteps: `Unknown service "${prepared.issue.service}" — service filter values are exact-match. Valid services: ${prepared.issue.validServices.join(", ")}. Retry with one of those exact values, or drop the \`service\` filter.`
        }, null, true);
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
          nextSteps: `Unknown recoverFrom operation id(s): ${recoveryStage.issue.ids.map((id) => JSON.stringify(id)).join(", ")}. Recovery ids are exact-match; discover valid operations with search first.`
        }, null, true);
      }

      const effectiveLimit = args.limit ?? SEARCH_DEFAULT_LIMIT;
      const { page, recovery } = recoveryStage.resolve({
        query: args.query,
        kind: args.kind,
        limit: effectiveLimit,
        reason: args.reason
      });
      const { total, truncated, confidence } = page;
      const card = <T extends SearchCard>(entry: T): T => compactCard(catalog, entry);
      return respond(
        {
          hits: page.hits.map(card),
          total,
          truncated,
          recovery: recovery.map(card),
          widerCandidates: page.widerCandidates.map(card),
          confidence,
          recoveryMetadata: {
            serviceFilterExcludedSkills: page.recoveryMetadata.serviceFilterExcludedSkills.map(card)
          },
          nextSteps: searchNextSteps(page, {
            buildPlaybookHit: hasBuildPlaybookHit(catalog, page.hits),
            canRaiseLimit: effectiveLimit < SEARCH_MAX_LIMIT
          })
        },
        page
      );
    }
  );

  server.registerTool(
    EXECUTE_TOOL_NAME,
    {
      title: EXECUTE_TOOL_TITLE,
      description: EXECUTE_DESCRIPTION,
      inputSchema: z.object(executeInputSchema),
      annotations: {
        title: EXECUTE_TOOL_TITLE,
        // A truncated result can persist a private, expiring artifact of this call's own
        // output. That cache changes no user or upstream state, so execute stays read-only.
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false
      }
    },
    async (args) => {
      const runExecute = options.runExecute;
      if (!runExecute) {
        // No runner injected (plain-Node tests / misconfigured server):
        // error as data, never a throw (ARCHITECTURE.md).
        logEvent("execute_unavailable", { codeChars: args.code.length });
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "execute is unavailable: the Dynamic Worker sandbox runner is not wired on this server instance. No code was run. Use the search tool to explore the catalog."
            }
          ]
        };
      }

      const t0 = Date.now();
      let outcome;
      try {
        outcome = await runExecute(args.code, options.executeContext?.());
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
      // Diagnostic logs and error text get tighter UTF-16 code-unit budgets than
      // normal results (1,000 / 1,500 tokens at CHARS_PER_TOKEN = 4, clamped further
      // if modelBoundaryMaxTokens is set lower). Under the default 6,000-token result
      // budget this keeps ordinary ok responses well under Claude Code's 50,000-char
      // spill cliff (adversarial repeated host-marker escaping can expand raw text)
      // and worst-case isError responses under its 11,000-char error cut (UTF-16
      // character bounds; multibyte UTF-8 text occupies more bytes).
      const logsMaxTokens =
        options.modelBoundaryMaxTokens !== undefined
          ? Math.min(options.modelBoundaryMaxTokens, EXECUTE_LOGS_MAX_TOKENS)
          : EXECUTE_LOGS_MAX_TOKENS;
      const errorMaxTokens =
        options.modelBoundaryMaxTokens !== undefined
          ? Math.min(options.modelBoundaryMaxTokens, EXECUTE_ERROR_MAX_TOKENS)
          : EXECUTE_ERROR_MAX_TOKENS;
      const shapedLogs = truncateLogsForModel(outcome.logs.join("\n"), logsMaxTokens);
      const shapedError = outcome.ok ? null : truncateErrorForModel(outcome.error, errorMaxTokens);

      const logsBlock =
        outcome.logs.length > 0 ? `\n\n--- console (${outcome.logs.length} lines) ---\n${shapedLogs.text}` : "";

      let responseText: string;
      if (!outcome.ok) {
        const untrustedBlock = outcome.untrustedData ? `\n\n${UNTRUSTED_DATA_GUIDANCE}` : "";
        responseText = `Execution failed: ${shapedError ? shapedError.text : outcome.error}${untrustedBlock}${logsBlock}`;
      } else {
        const operationSummary = outcome.operationSummary;
        const noData = operationSummary.total > 0 && operationSummary.ok === 0;
        const allSuccessfulCallsEmpty =
          operationSummary.ok > 0 && outcome.evidenceSummary.kind === "service-inconclusive";
        const recoveryBlock = allSuccessfulCallsEmpty
          ? `\n\n--- EVIDENCE RECOVERY ---\nAll ${operationSummary.ok} successful service call(s) returned structurally empty collections. Each carries \`caveat: "no-rows"\`; they do not ground an open-world negative. ${outcome.recoveryHint ? "Use the exact recovery guidance below." : "Make one broad pass before making an open-world negative."} For a closed-world question, report the empty result only at the named source's scope.`
          : !noData
            ? ""
          : operationSummary.error > 0 && operationSummary.softEmpty === 0
            ? `\n\n--- SERVICE ERRORS ---\nAll ${operationSummary.total} service calls failed. Errors do not establish absence or an open-world negative: follow each failure's hint before broadening.`
            : operationSummary.error === 0
              ? `\n\n--- EVIDENCE RECOVERY ---\nAll ${operationSummary.total} service calls soft-emptied. This cannot ground an open-world negative: follow the calls' hints and make one broad pass. For a closed-world question, report the empty result only at the named source's scope.`
              : `\n\n--- INCONCLUSIVE SERVICE OUTCOMES ---\n${operationSummary.error} service call(s) errored and ${operationSummary.softEmpty} soft-emptied. Neither outcome establishes absence or an open-world negative: follow each error's hint, then use any applicable soft-empty hint before broadening.`;

        // Scout project/repo operations serve ordinary lookup and landscape requests too. Treat
        // them as a build-stage preflight only when the same execute read an exact
        // catalog-declared build-authority playbook; any-skill reads stay off this
        // composition cue so landscape/list requests never inherit a build cap.
        const hasPriorArtPreflight = Boolean(
          outcome.operationSummary.priorArtCandidates && outcome.evidenceSummary.buildAuthoritySkillIds?.length
        );

        const candidateBlock = candidateEvidenceSection({
          candidateEvidence: outcome.operationSummary.candidateEvidence,
          uncorroboratedEvidence: outcome.operationSummary.uncorroboratedEvidence,
          hasPriorArtPreflight,
          priorArtBlockRenders: hasPriorArtPreflight,
          exactEvidence: outcome.exactEvidence
        });

        const priorArtEvidenceBlock =
          hasPriorArtPreflight
            ? `\n\n--- PRIOR-ART CANDIDATES ---\nThis build-stage run paired an implementation playbook with ${outcome.operationSummary.priorArtCandidates} Scout project/repository discovery or detail call(s). These rows are decision input, not reuse clearance: return no more than three directly relevant candidates with exact URL, role/applicability, freshness/provenance, and limitations. License, audit, deployment, compatibility, security, maintenance, and production readiness remain unknown unless the returned evidence directly establishes each claim; rank, stars, funding, directory status, and public source do not.`
            : "";
        const evidenceCheckpoint = evidenceCheckpointBlock(outcome.recoveryHint);
        responseText = `${outcome.result}${recoveryBlock}${candidateBlock}${priorArtEvidenceBlock}${evidenceCheckpoint}${logsBlock}`;
      }

      logEvent("execute", {
        ok: outcome.ok,
        ms: Date.now() - t0,
        codeChars: args.code.length,
        resultOriginalChars: outcome.ok ? (outcome.resultOriginalChars ?? outcome.result.length) : null,
        resultReturnedChars: outcome.ok ? responseText.length : null,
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
        recoveryHint: outcome.ok ? (outcome.recoveryHint ?? null) : null,
        sourceBasis: outcome.ok
          ? projectSourceBasisTelemetry(outcome.sourceBasis, SOURCE_BASIS_TELEMETRY_CALL_LIMIT)
          : null
      });

      if (!outcome.ok) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: responseText }]
        };
      }

      return {
        content: [{ type: "text" as const, text: responseText }]
      };
    }
  );
}
