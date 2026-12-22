/**
 * Sandbox surface globals for `execute` (ARCHITECTURE.md). Pure module (no `cloudflare:workers`).
 * Each service namespace exposes one async fn per manifest operation (`guard -> callService -> redact`,
 * returning `{ ok }` envelopes for validation and handled adapter outcomes). `codemode` exposes
 * mid-script discovery (`spec`, `search`, `catalog`, `describe`) plus nested `skill.*` and `artifact.*`
 * helpers wired through sandbox-side preludes because nested objects cannot cross Proxy dispatch.
 */
import {
  CATALOG_KINDS,
  SEARCH_KINDS,
  RETRIEVAL_REASONS,
  type BuildAuthorityRole,
  type Catalog,
  type CatalogEntry,
  type CatalogKind,
  type SearchKind,
  type RetrievalReason
} from "../catalog/types.ts";
import {
  catalogServices,
  describeOutputSchema,
  fitEntryOutputSchema,
  renderSignature,
  sectionKeysOf
} from "../catalog/search.ts";
import { prepareCatalogSearch } from "../catalog/search-resolution.ts";
import { lastIdSegment, VALID_IDENT } from "../catalog/id.ts";
import { detailJoinKeys, rowsCarryJoinKeys } from "../catalog/detail-relation.ts";
import { identifierTokens, stripLeadingZeros } from "../policy/identifier-token.ts";
import { callService } from "../adapters/index.ts";
import { filterLumenloopNextTools, hasUnverifiedLumenloopMatch } from "../adapters/lumenloop-shape.ts";
import {
  lumenloopObservation,
  type AdapterEnv,
  type AdapterResult,
  type ExactRow,
  type FetchLike,
  type ResultCaveat
} from "../adapters/types.ts";
import { guard } from "../policy/guard.ts";
import { validateArgs } from "../policy/validate.ts";
import { applyArgumentAliases } from "../policy/argument-aliases.ts";
import { redactSecrets, secretsFromEnv } from "../policy/redact.ts";
import { SOURCE_BASIS_REASON_MAX_CHARS, type SourceMetadataField, type SourceMetadataPath } from "../policy/source-basis.ts";
import { readSkill } from "../skills/store.ts";
import type { SkillRetrievalFrom, SkillSource } from "../skills/source.ts";
import { resolveSpecRefs } from "./spec-sandbox.ts";
import { logArtifactRead, logEvent, logSkillRead } from "../observability.ts";
import { searchEventFields } from "../observability-search.ts";
import { info as artifactInfo, read as artifactRead } from "../artifacts/store.ts";

/** Structurally identical to @cloudflare/codemode's ResolvedProvider. */
export type SandboxProvider = {
  name: string;
  fns: Record<string, (...args: unknown[]) => Promise<unknown>>;
  prelude?: string;
};

export const ARTIFACT_INFO_CAP = 8;
export const ARTIFACT_READ_CAP = 4;

/**
 * Cap on per-call diagnostic `console.log` lines (`op`, `codemode.search`, `skill_read`,
 * `artifact_read`) for one HTTP invocation: a `/mcp` request, including every `execute` in a
 * batch, or one `/playground/chat` turn. Cloudflare truncates an invocation's Tail Worker
 * trace at 256 KB (`trace.truncated = true`) and drops subsequent logs — including
 * the trailing `execute`/`demo-execute` event counted by `stellar-raven-usage`.
 * 40 detail lines keeps even 3 worst-case executes in one `/playground/chat` turn
 * well below 256 KB while preserving complete `operationSummary`/`sources` totals.
 */
export const SANDBOX_DETAIL_LOG_CAP = 40;

/**
 * Extra lines kept for failed calls once the cap is spent, so a failure that follows many
 * successes still names its operation or skill. These lines are small and bounded, so the
 * trace stays well below the limit above.
 */
export const SANDBOX_DETAIL_LOG_ERROR_ALLOWANCE = 8;

export type DetailLogBudget = {
  readonly cap: number;
  /** Lines written so far, including failed-call lines written past the cap. */
  emitted: number;
  omitted: number;
  /** `failed` marks the line of a call that ended in an error; only such a line may pass the cap. */
  tryConsume(line?: { failed: boolean }): boolean;
};

export function createDetailLogBudget(
  cap = SANDBOX_DETAIL_LOG_CAP,
  errorAllowance = SANDBOX_DETAIL_LOG_ERROR_ALLOWANCE
): DetailLogBudget {
  let errorAllowanceLeft = errorAllowance;
  return {
    cap,
    emitted: 0,
    omitted: 0,
    tryConsume(line) {
      if (this.emitted >= this.cap) {
        if (!line?.failed || errorAllowanceLeft <= 0) {
          this.omitted += 1;
          return false;
        }
        errorAllowanceLeft -= 1;
      }
      this.emitted += 1;
      return true;
    }
  };
}

export type OpLedgerCall = {
  op: string;
  outcome: "ok" | "error" | "soft-empty";
  /** Host-only structural evidence signal. It never changes the service envelope. */
  hasServiceData?: boolean;
  /** Host observations retained even when a script returns only a projection. */
  untrustedData?: boolean;
  wordsOnlyFallback?: boolean;
  /**
   * The `detail` targets of this operation whose join keys at least one returned row carries. Set
   * only for an operation with a `detail` edge; absent means the result was not checked.
   */
  detailReady?: string[];
  /** Exact allowlisted response metadata captured before sandbox projection. */
  sourceMetadata?: SourceMetadataField[];
  /** The same host-derived caveat the ok envelope carries. */
  caveat?: ResultCaveat;
  /** Rows the host recognized as the document the query names; `url` only when it is a plain https URL. */
  exactRows?: Array<ExactRow & { url?: string }>;
  /** Host clock when an ok response arrived (ISO-8601). */
  observedAt?: string;
  /** Bounded host label; never an upstream message, body, URL, or argument value. */
  reason?: string;
  /**
   * Upstream HTTP requests this call made, counting the Docs `/index` retry, the site redirect
   * probe, and stellar.org redirect hops. Zero for a call the guard refused or a missing key.
   */
  attempts: number;
  /**
   * How the call ended, never upstream text: the adapter's HTTP status; else for an ok result the
   * last response status; else `timeout` (the last request's signal aborted), `network` (the last
   * request threw), or `none` (no request was made).
   */
  finalStatus: string;
  ms: number;
};

type SourceMetadataRule = {
  path: SourceMetadataPath;
  segments: readonly string[];
  kind: "string" | "number" | "string-or-number";
};

/**
 * These are the only response locations the host may copy into the provenance
 * sidecar. They cover payload-root metadata, the standard `meta` block and its
 * `counts` block, plus Scout's named `meta.scfRound` scheduling summary and `meta.scfReadAt` timestamp.
 * No recursive walk occurs, so row content, credentials and partner details
 * cannot enter through an unexpected nested field with a familiar name.
 */
const SOURCE_METADATA_RULES: readonly SourceMetadataRule[] = [
  { path: "data.generatedAt", segments: ["generatedAt"], kind: "string" },
  { path: "data.dataAsOf", segments: ["dataAsOf"], kind: "string" },
  { path: "data.asOf", segments: ["asOf"], kind: "string" },
  { path: "data.matchMode", segments: ["matchMode"], kind: "string" },
  { path: "data.count", segments: ["count"], kind: "number" },
  { path: "data.total", segments: ["total"], kind: "number" },
  { path: "data.meta.generatedAt", segments: ["meta", "generatedAt"], kind: "string" },
  { path: "data.meta.dataAsOf", segments: ["meta", "dataAsOf"], kind: "string" },
  { path: "data.meta.asOf", segments: ["meta", "asOf"], kind: "string" },
  { path: "data.meta.scfReadAt", segments: ["meta", "scfReadAt"], kind: "string" },
  { path: "data.meta.matchMode", segments: ["meta", "matchMode"], kind: "string" },
  { path: "data.meta.count", segments: ["meta", "count"], kind: "number" },
  { path: "data.meta.total", segments: ["meta", "total"], kind: "number" },
  { path: "data.meta.counts.count", segments: ["meta", "counts", "count"], kind: "number" },
  { path: "data.meta.counts.total", segments: ["meta", "counts", "total"], kind: "number" },
  { path: "data.meta.scfRound.asOf", segments: ["meta", "scfRound", "asOf"], kind: "string" },
  {
    path: "data.meta.scfRound.currentRound",
    segments: ["meta", "scfRound", "currentRound"],
    kind: "string-or-number"
  },
  {
    path: "data.meta.scfRound.currentPhase",
    segments: ["meta", "scfRound", "currentPhase"],
    kind: "string"
  },
  {
    path: "data.meta.scfRound.submissionWindow.closes",
    segments: ["meta", "scfRound", "submissionWindow", "closes"],
    kind: "string"
  }
];

function captureSourceMetadata(payload: unknown): SourceMetadataField[] | undefined {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) return undefined;
  const fields: SourceMetadataField[] = [];
  for (const rule of SOURCE_METADATA_RULES) {
    let current: unknown = payload;
    let present = true;
    for (const segment of rule.segments) {
      if (
        current === null ||
        typeof current !== "object" ||
        Array.isArray(current) ||
        !Object.prototype.hasOwnProperty.call(current, segment)
      ) {
        present = false;
        break;
      }
      current = (current as Record<string, unknown>)[segment];
    }
    if (!present) continue;
    if (current === null) {
      fields.push({ path: rule.path, value: null });
      continue;
    }
    if (rule.kind === "number" && typeof current === "number" && Number.isFinite(current)) {
      fields.push({ path: rule.path, value: current });
    } else if (rule.kind === "string" && typeof current === "string") {
      fields.push({ path: rule.path, value: current });
    } else if (
      rule.kind === "string-or-number" &&
      (typeof current === "string" || (typeof current === "number" && Number.isFinite(current)))
    ) {
      fields.push({ path: rule.path, value: current });
    }
  }
  return fields.length > 0 ? fields : undefined;
}

/** The ledger's `detailReady` field for an operation with `detail` edges; nothing for one without. */
function detailReadyOf(catalog: Catalog, entry: CatalogEntry, data: unknown): { detailReady?: string[] } {
  const edges = (entry.retrievalProfile?.recoverWith ?? []).filter((edge) => edge.relation === "detail");
  if (edges.length === 0) return {};
  const byId = new Map(catalog.entries.map((candidate) => [candidate.id, candidate]));
  const ready: string[] = [];
  for (const edge of edges) {
    const target = byId.get(edge.id);
    const keys = target ? detailJoinKeys(entry, target) : null;
    if (keys && rowsCarryJoinKeys(data, keys)) ready.push(edge.id);
  }
  return { detailReady: ready };
}

/**
 * Named token-candidate list carried inside `meta.token.candidates`
 * (`scout.getTokenIntegrations`), which can be non-empty even when `edges` and
 * `summary` are `null` on a bare-code query so the caller can pick an issuer.
 */
function hasDisambiguationCandidates(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const meta = (value as Record<string, unknown>).meta;
  if (meta === null || typeof meta !== "object" || Array.isArray(meta)) return false;
  const token = (meta as Record<string, unknown>).token;
  return (
    token !== null &&
    typeof token === "object" &&
    !Array.isArray(token) &&
    Array.isArray((token as Record<string, unknown>).candidates) &&
    ((token as Record<string, unknown>).candidates as unknown[]).length > 0
  );
}

/**
 * An ok envelope is not by itself factual service evidence. Collections carry
 * the rows that can support a later answer. Empty collections are
 * inconclusive unless the same payload also has a meaningful scalar/detail
 * field or actionable disambiguation candidates. Other metadata branches do
 * not count as detail evidence.
 */
export function hasServiceData(value: unknown, operationId?: string): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value !== "object") return true;
  if (hasDisambiguationCandidates(value)) return true;

  // terms_list echoes the vocabulary selector even on an empty page.
  const envelope = value as Record<string, unknown>;
  const hasVocabularySelector = Array.isArray(envelope.items) && typeof envelope.vocabulary === "string";
  const seen = new Set<object>();
  const visit = (current: unknown): boolean => {
    if (current == null) return false;
    if (typeof current !== "object") return true;
    if (seen.has(current)) return false;
    seen.add(current);
    if (Array.isArray(current)) return current.length > 0;
    return Object.entries(current).some(([key, nested]) => {
      if (current === value && operationId === "lumenloop.documents_search" && key === "podcast") return false;
      if (METADATA_KEYS.has(key)) return false;
      if (current === value && (ENVELOPE_KEYS.has(key) || (hasVocabularySelector && key === "vocabulary"))) {
        return false;
      }
      return visit(nested);
    });
  };
  return visit(value);
}

const METADATA_KEYS = new Set(["meta", "metadata", "counts", "pagination", "pageInfo"]);
const ENVELOPE_KEYS = new Set(["total", "nextCursor", "prevCursor", "empty", "notice"]);

/** Catalog retrieval lanes whose rows are similarity or research matches by contract. */
const CANDIDATE_LANES = new Set(["semantic", "research"]);
/**
 * Scout rows matched through semantic search or spelling correction are candidate evidence.
 */
const CANDIDATE_MATCH_MODES = new Set(["semantic", "corrected"]);
const MATCH_MODE_PATHS = new Set<SourceMetadataPath>([
  "data.matchMode",
  "data.meta.matchMode"
]);
/**
 * Upstream data-date paths, most specific first. `generatedAt` is excluded:
 * it stamps response generation, not the data, and adds nothing over the
 * host observation time.
 */
const AS_OF_PATHS: readonly SourceMetadataPath[] = [
  "data.dataAsOf",
  "data.meta.dataAsOf",
  "data.asOf",
  "data.meta.asOf",
  "data.meta.scfReadAt"
];

/**
 * NG declares its retrieval mode per row. Other services use their catalog lane
 * and allowlisted match-mode metadata. Neither signal assesses row relevance.
 */
export function resultCaveat(
  entry: CatalogEntry,
  data: unknown,
  sourceMetadata: readonly SourceMetadataField[] | undefined
): ResultCaveat | undefined {
  if (!hasServiceData(data, entry.id)) return "no-rows";
  const candidateLane = CANDIDATE_LANES.has(entry.retrievalProfile?.lane ?? "");
  if (entry.service === "lumenloop") {
    return hasUnverifiedLumenloopMatch(entry.id, data, candidateLane) ? "unverified-match" : undefined;
  }
  if (candidateLane) return "unverified-match";
  const candidateMode = sourceMetadata?.some(
    (field) =>
      MATCH_MODE_PATHS.has(field.path) &&
      typeof field.value === "string" &&
      CANDIDATE_MATCH_MODES.has(field.value)
  );
  return candidateMode ? "unverified-match" : undefined;
}

const MAX_EXACT_URL_CHARS = 200;

/** The first top-level array of the payload whose items carry a string `source` and `url`. */
function sourceRowsOf(data: unknown): unknown[] | undefined {
  if (data === null || typeof data !== "object" || Array.isArray(data)) return undefined;
  return Object.values(data as Record<string, unknown>).find(
    (value): value is unknown[] =>
      Array.isArray(value) &&
      value.some(
        (item) =>
          item !== null &&
          typeof item === "object" &&
          typeof (item as { source?: unknown }).source === "string" &&
          typeof (item as { url?: unknown }).url === "string"
      )
  );
}

/** The last URL path segment without its extension, or undefined when the URL does not parse. */
function urlSlug(url: string): string | undefined {
  try {
    const segment = new URL(url).pathname.split("/").filter(Boolean).at(-1);
    return segment?.replace(/\.[A-Za-z0-9]+$/, "");
  } catch {
    return undefined;
  }
}

/** A row URL fit to quote in host text: plain https, no whitespace, backtick, or control character. */
function quotableUrl(url: string): string | undefined {
  return url.length <= MAX_EXACT_URL_CHARS && /^https:\/\/[^\s`\u0000-\u001f\u007f]+$/.test(url) ? url : undefined;
}

/**
 * Rows of a candidate-lane result that are the document the query names by identifier.
 *
 * Identifier agreement, and nothing else: the query (`q` or `query`) holds a token of letters, an
 * optional hyphen or space, and digits; the row's `source` equals those letters, ignoring case; and
 * the last path segment of the row's URL, without its extension, is those letters, a hyphen, and the
 * same number (zero padding ignored). A row that only cites the identifier names another slug and
 * does not agree. The host judges no relevance and keeps no list of standards.
 */
export function exactRowsOf(
  entry: CatalogEntry,
  args: Record<string, unknown>,
  data: unknown
): Array<ExactRow & { url?: string }> {
  const lane = entry.retrievalProfile?.lane;
  if (lane === undefined || !CANDIDATE_LANES.has(lane)) return [];
  const query = [args.q, args.query].find((value): value is string => typeof value === "string");
  if (!query) return [];
  const wanted = identifierTokens(query);
  const rows = wanted.length > 0 ? sourceRowsOf(data) : undefined;
  if (!rows) return [];
  const out: Array<ExactRow & { url?: string }> = [];
  for (const [index, row] of rows.entries()) {
    const { source, url } = (row ?? {}) as { source?: unknown; url?: unknown };
    if (typeof source !== "string" || typeof url !== "string") continue;
    const slug = /^([A-Za-z]+)-(\d+)$/.exec(urlSlug(url) ?? "");
    if (!slug) continue;
    const letters = slug[1]!.toLowerCase();
    const number = stripLeadingZeros(slug[2]!);
    if (source.toLowerCase() !== letters) continue;
    if (!wanted.some((token) => token.letters === letters && token.number === number)) continue;
    const quoted = quotableUrl(url);
    out.push({ index, key: slug[0]!.toLowerCase(), ...(quoted ? { url: quoted } : {}) });
  }
  return out;
}

/**
 * The upstream-stated data date when an allowlisted data-date path holds a
 * parseable date string (copied exactly), else the host observation time.
 */
export function asOfSignal(
  sourceMetadata: readonly SourceMetadataField[] | undefined,
  observedAt: string
): { asOf: string; asOfBasis: SourceMetadataPath | "observed" } {
  for (const path of AS_OF_PATHS) {
    const value = sourceMetadata?.find((field) => field.path === path)?.value;
    if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
      return { asOf: value, asOfBasis: path };
    }
  }
  return { asOf: observedAt, asOfBasis: "observed" };
}

export type ArtifactReadStats = {
  count: number;
  hits: number;
  bytes: number;
};

export type ArtifactSandboxDeps = {
  bucket?: R2Bucket;
  owner?: string;
  onReadStats?: (stats: ArtifactReadStats) => void;
};

/** The nested skill helper uses the same envelope guard as service operations. */
const SKILL_PRELUDE = [
  "    codemode.skill = {",
  "      read: async (name, opts) => {",
  "        const raw = await codemode.skill_read(name, opts);",
  '        return __guardEnvelope(raw, "codemode.skill.read");',
  "      }",
  "    };"
].join("\n");

const ARTIFACT_PRELUDE = [
  "    codemode.artifact = {",
  "      info: async (id) => {",
  "        const raw = await codemode.artifact_info(id);",
  '        return __guardEnvelope(raw, "codemode.artifact.info");',
  "      },",
  "      read: async (id) => {",
  "        const raw = await codemode.artifact_read(id);",
  '        return __guardEnvelope(raw, "codemode.artifact.read");',
  "      }",
  "    };"
].join("\n");

/**
 * Sandbox-side envelope guard wrapped around every service, skill, and artifact fn.
 * Plants non-enumerable accessors so `Object.keys`/spread/JSON/structuredClone stay intact
 * (a payload Proxy cannot cross Workers RPC):
 * - `ok: true`: reading a payload key on the envelope (`r.projects`) throws; writing writes through.
 * - `ok: false`: reading/writing `r.data` logs one deduped `[envelope]` warning with the error.
 * Discovery helpers keep their top-level shapes unguarded.
 */
function envelopeGuardPrelude(opsByService: Map<string, string[]>): string {
  const wiring = [...opsByService.entries()].map(
    ([svc, ops]) =>
      `    for (const __op of ${JSON.stringify(ops)}) {\n` +
      `      const __orig = ${svc}[__op];\n` +
      `      ${svc}[__op] = async (...__a) => __guardEnvelope(await __orig(...__a), "${svc}." + __op);\n` +
      `    }`
  );
  return [
    "    const __warned = new Set();",
    '    const __envelopeKeys = new Set(["ok", "data", "error", "asOf", "asOfBasis", "caveat", "exactRows", "then", "toJSON"]);',
    "    const __guardEnvelope = (r, call) => {",
    '      if (r === null || typeof r !== "object" || typeof r.ok !== "boolean") return r;',
    "      const __trap = (key, desc) => {",
    "        try { Object.defineProperty(r, key, { ...desc, enumerable: false, configurable: true }); } catch {}",
    "      };",
    '      if (r.ok && r.data && typeof r.data === "object" && !Array.isArray(r.data)) {',
    "        for (const key of Object.keys(r.data)) {",
    '          if (__envelopeKeys.has(key)) continue;',
    '          const msg = call + \' result: ".\' + key + \'" is on the data payload, not the envelope — use r.data.\' + key + " (an ok result keeps its payload under r.data; a failure is { ok: false, error })";',
    "          __trap(key, {",
    "            get() { throw new Error(msg); },",
    "            set(value) { Object.defineProperty(this, key, { value, writable: true, enumerable: true, configurable: true }); }",
    "          });",
    "        }",
    "      } else if (!r.ok) {",
    "        const e = r.error || {};",
    "        const __warnOnce = () => {",
    "          const k = call + '|' + e.kind;",
    "          if (__warned.has(k)) return;",
    "          __warned.add(k);",
    "          const fields = ['code', 'reason', 'field'].filter(key => e[key]).map(key => ' ' + key + '=' + e[key]).join('');",
    "          console.log('[envelope] ' + call + ' returned { ok: false } — r.data is undefined. error.kind=\"' + e.kind + '\": ' + e.message + fields + (e.hint ? ' (hint: ' + e.hint + ')' : '') + (e.kind === 'soft-empty' ? ' — soft-empty is routine, not evidence of absence.' : '') + ' Branch on r.ok and read r.error.');",
    "        };",
    '        __trap("data", {',
    "          get() { __warnOnce(); return undefined; },",
    '          set(value) { __warnOnce(); Object.defineProperty(this, "data", { value, writable: true, enumerable: true, configurable: true }); }',
    "        });",
    "      }",
    "      return r;",
    "    };",
    ...wiring
  ].join("\n");
}

/** What the fetch wrapper saw of one call's upstream requests. */
type CallTrace = { attempts: number; lastStatus?: number; lastThrew: boolean; lastSignal?: AbortSignal };

/**
 * Count one call's upstream requests without changing them: `input` and `init` pass through
 * untouched, and the default `fetch` is called unbound as the adapters call it.
 */
function tracedFetch(base: FetchLike | undefined, trace: CallTrace): FetchLike {
  return async (input, init) => {
    trace.attempts += 1;
    trace.lastStatus = undefined;
    trace.lastThrew = false;
    trace.lastSignal = init?.signal ?? undefined;
    try {
      const res = await (base ?? fetch)(input, init);
      trace.lastStatus = res.status;
      return res;
    } catch (e) {
      trace.lastThrew = true;
      throw e;
    }
  };
}

function finalStatusOf(result: AdapterResult, trace: CallTrace): string {
  if (!result.ok && typeof result.error.status === "number") return String(result.error.status);
  if (result.ok) return trace.lastStatus !== undefined ? String(trace.lastStatus) : "none";
  if (trace.attempts === 0) return "none";
  if (trace.lastSignal?.aborted) return "timeout";
  if (trace.lastThrew) return "network";
  return trace.lastStatus !== undefined ? String(trace.lastStatus) : "none";
}

function failedCallReason(entry: CatalogEntry, result: AdapterResult, refused = false): string | undefined {
  if (result.ok || result.error.kind === "soft-empty") return undefined;
  if (refused) {
    // Select declared parameter names, never caller-controlled unknown keys or values.
    const issues = Array.isArray(result.error.details) ? result.error.details : [];
    const names = Object.keys(entry.inputSchema?.properties ?? {}).filter((name) =>
      issues.some((issue) => typeof issue?.path === "string" &&
        (issue.path === name || issue.path.startsWith(`${name}[`) || issue.path.startsWith(`${name}.`)))
    );
    return `invalid-args: ${names.join(", ") || "arguments"}`.slice(0, SOURCE_BASIS_REASON_MAX_CHARS);
  }
  const status = result.error.status;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599) return `http-${status}`;
  // Inspect the message only to choose a fixed label. Never copy any of its text.
  if (/\b(?:timeout|timed out)\b/i.test(result.error.message)) return "timeout";
  return "upstream-error";
}

/** Service-namespace map of host operation closures: `ops[service][operation](args)`. */
type OpsFacade = Record<
  string,
  Record<string, (args?: unknown) => Promise<AdapterResult>>
>;

/** Build one `guard -> callService -> logEvent -> redactSecrets` closure per emitted operation. */
export function buildOpsFns(
  catalog: Catalog,
  env: AdapterEnv,
  deps?: {
    fetchImpl?: FetchLike;
    onOpCall?: (call: OpLedgerCall) => void;
    detailLogBudget?: DetailLogBudget;
  }
): OpsFacade {
  const secrets = secretsFromEnv(env as Record<string, unknown>);
  const fetchImpl = deps?.fetchImpl;
  const detailLogBudget = deps?.detailLogBudget ?? createDetailLogBudget();

  const allowedLumenloopEntries = new Map<string, CatalogEntry>();
  const allowedLumenloopTools = new Set<string>();
  const byService: OpsFacade = {};
  for (const entry of catalog.entries) {
    if (entry.kind !== "operation") continue;
    const name = lastIdSegment(entry.id);
    // loadManifest (catalog/search.ts) already THROWS on an invalid ident, so a
    // real manifest can't reach here with a bad one; this stays as a belt for
    // hand-built test catalogs that skip loadManifest.
    if (!VALID_IDENT.test(entry.service) || !VALID_IDENT.test(name)) continue;
    if (entry.service === "lumenloop") {
      allowedLumenloopTools.add(name);
      allowedLumenloopEntries.set(name, entry);
    }
    (byService[entry.service] ??= {})[name] = async (rawArgs?: unknown) => {
      const t0 = Date.now();
      // Host argument normalization first (policy/argument-aliases.ts), then
      // validation of what will actually be sent.
      const args = applyArgumentAliases(entry, rawArgs);
      const refused = guard(entry, args); // arg validation only (ADR-0003)
      if (refused) {
        const ms = Date.now() - t0;
        const reason = failedCallReason(entry, refused, true);
        if (detailLogBudget.tryConsume({ failed: refused.error.kind === "error" })) {
          logEvent("op", {
            id: entry.id,
            outcome: refused.error.kind,
            ...(reason ? { reason } : {}),
            attempts: 0,
            finalStatus: "none",
            ms
          });
        }
        deps?.onOpCall?.({
          op: entry.id,
          outcome: refused.error.kind,
          reason,
          attempts: 0,
          finalStatus: "none",
          ms
        });
        return refused;
      }
      const trace: CallTrace = { attempts: 0, lastThrew: false };
      const result = await callService(
        entry,
        (args ?? {}) as Record<string, unknown>,
        env,
        tracedFetch(fetchImpl, trace)
      );
      const ms = Date.now() - t0;
      const attempts = trace.attempts;
      const finalStatus = finalStatusOf(result, trace);
      // Secret redaction may clone the envelope. Read the host-only symbol from the original.
      const observation = result[lumenloopObservation];
      const redactedResult = redactSecrets(result, secrets);
      if (!redactedResult.ok) {
        let errorEnvelope = redactedResult;
        if (entry.service === "lumenloop") {
          let nextError = redactedResult.error;
          let changed = false;
          if (nextError.next) {
            const acceptedNext: Array<{ tool: string; args: Record<string, unknown> }> = [];
            for (const suggestion of nextError.next) {
              const targetEntry = allowedLumenloopEntries.get(suggestion.tool);
              if (!targetEntry) continue;
              if (validateArgs(targetEntry.inputSchema, suggestion.args).length > 0) continue;
              acceptedNext.push(suggestion);
              if (acceptedNext.length >= 3) break;
            }
            if (acceptedNext.length !== nextError.next.length) {
              const { next: _dropped, ...restError } = nextError;
              nextError = acceptedNext.length > 0 ? { ...restError, next: acceptedNext } : restError;
              changed = true;
            }
          }
          const hasDidYouMean = Boolean(nextError.didYouMean?.length);
          const hasNext = Boolean(nextError.next?.length);
          if ((hasDidYouMean || hasNext) && !nextError.hint) {
            const parts: string[] = [];
            if (hasDidYouMean) {
              parts.push(
                allowedLumenloopTools.has("terms_list")
                  ? "didYouMean lists untrusted candidate values for field; check this operation's input schema or lumenloop.terms_list({ vocabulary }) before retrying."
                  : "didYouMean lists untrusted candidate values for field; check this operation's input schema before retrying."
              );
            }
            if (hasNext) {
              parts.push("next lists untrusted candidate lumenloop.<tool>(args) follow-ups; verify before calling.");
            }
            nextError = { ...nextError, hint: parts.join(" ") };
            changed = true;
          }
          if (changed) errorEnvelope = { ok: false, error: nextError };
        }
        const errorHasUntrusted =
          observation?.metaUntrusted === true ||
          (observation?.untrustedData === true &&
            (Boolean(errorEnvelope.error.didYouMean?.length) || Boolean(errorEnvelope.error.next?.length)));
        if (detailLogBudget.tryConsume({ failed: errorEnvelope.error.kind === "error" })) {
          logEvent("op", { id: entry.id, outcome: errorEnvelope.error.kind, attempts, finalStatus, ms });
        }
        deps?.onOpCall?.({
          op: entry.id,
          outcome: errorEnvelope.error.kind,
          reason: failedCallReason(entry, result),
          ...(errorHasUntrusted ? { untrustedData: true } : {}),
          attempts,
          finalStatus,
          ms
        });
        return errorEnvelope;
      }
      const data = entry.service === "lumenloop"
        ? filterLumenloopNextTools(redactedResult.data, allowedLumenloopTools)
        : redactedResult.data;
      const sourceMetadata = captureSourceMetadata(data);
      const observedAt = new Date().toISOString();
      const caveat = resultCaveat(entry, data, sourceMetadata);
      const exactRows = caveat === "unverified-match"
        ? exactRowsOf(entry, (args ?? {}) as Record<string, unknown>, data)
        : [];
      if (detailLogBudget.tryConsume()) {
        logEvent("op", {
          id: entry.id,
          outcome: "ok",
          attempts,
          finalStatus,
          ms,
          ...(caveat ? { caveat } : {}),
          ...(observation?.wordsOnlyFallback ? { wordsOnly: true } : {})
        });
      }
      deps?.onOpCall?.({
        op: entry.id,
        outcome: "ok",
        attempts,
        finalStatus,
        hasServiceData: caveat !== "no-rows",
        ...(observation ? { untrustedData: observation.untrustedData === true, wordsOnlyFallback: observation.wordsOnlyFallback } : {}),
        ...detailReadyOf(catalog, entry, data),
        sourceMetadata,
        ...(caveat ? { caveat } : {}),
        ...(exactRows.length > 0 ? { exactRows } : {}),
        observedAt,
        ms
      });
      return {
        ok: true,
        data,
        ...asOfSignal(
          entry.service === "lumenloop" ? undefined : sourceMetadata,
          observedAt
        ),
        ...(caveat ? { caveat } : {}),
        ...(exactRows.length > 0 ? { exactRows: exactRows.map(({ index, key }) => ({ index, key })) } : {})
      };
    };
  }
  return byService;
}

export function buildProviders(
  catalog: Catalog,
  env: AdapterEnv,
  deps?: {
    fetchImpl?: FetchLike;
    onOpCall?: (call: OpLedgerCall) => void;
    detailLogBudget?: DetailLogBudget;
  }
): SandboxProvider[] {
  const opsFns = buildOpsFns(catalog, env, deps);

  // --- service namespaces: one fn per operation entry ---------------------
  const providers: SandboxProvider[] = Object.entries(opsFns).map(([name, fns]) => ({
    name,
    fns
  }));

  // One combined guard prelude (helper + wiring for every service namespace)
  // carried by the first provider: codemode concatenates all preludes after
  // ALL proxy inits, so any prelude may reference every namespace const, but
  // the helper must be declared exactly once in that shared scope.
  if (providers.length > 0) {
    const opsByService = new Map(
      providers.map((p) => [p.name, Object.keys(p.fns)] as const)
    );
    providers[0]!.prelude = envelopeGuardPrelude(opsByService);
  }

  return providers;
}

/** codemode.search input: a bare query string or search options. */
type SearchArg = string | {
  query?: unknown;
  kind?: unknown;
  service?: unknown;
  limit?: unknown;
  recoverFrom?: unknown;
  reason?: unknown;
};
type CatalogArg = { kind?: unknown; service?: unknown; compact?: unknown };

/**
 * Sandbox-facing projection of one catalog entry for `codemode.catalog()`:
 * everything the model may reason over, nothing host-only (transport carries
 * base URLs / request mappings / env-var names; provenance is refresh
 * bookkeeping). Every entry is callable/readable — exposure is filtered at
 * build time (ADR-0003), so there is no policy to show.
 */
function catalogEntryView(entry: CatalogEntry) {
  return {
    id: entry.id,
    service: entry.service,
    kind: entry.kind,
    description: entry.description,
    inputSchema: entry.inputSchema,
    outputSchema: describeOutputSchema(entry),
    ...(entry.retrievalProfile ? { retrievalProfile: entry.retrievalProfile } : {})
  };
}

/** `catalogEntryView` without the schemas, so the compact view never fits an output type. */
function compactCatalogEntryView(entry: CatalogEntry) {
  return {
    id: entry.id,
    service: entry.service,
    kind: entry.kind,
    description: entry.description,
    ...(entry.retrievalProfile ? { retrievalProfile: entry.retrievalProfile } : {})
  };
}

function describeCatalogEntry(catalog: Catalog, id?: unknown, opts?: unknown) {
  if (typeof id !== "string" || id.length === 0) {
    return {
      ok: false,
      error: { service: "codemode", kind: "error", message: "codemode.describe needs an exact catalog id string" }
    };
  }
  const entry = catalog.entries.find((e) => e.id === id);
  if (!entry) {
    return {
      ok: false,
      error: {
        service: "codemode",
        kind: "error",
        message: `unknown id "${id}" — ids are exact-match; discover them with codemode.search or list all ids with codemode.catalog({ compact: true })`
      }
    };
  }
  const includeOutputSchema =
    opts !== null &&
    typeof opts === "object" &&
    (opts as { includeOutputSchema?: unknown }).includeOutputSchema === true;
  const base = {
    ok: true as const,
    id: entry.id,
    service: entry.service,
    kind: entry.kind,
    description: entry.fullDescription ?? entry.description,
    ...(entry.cardCaveat ? { cardCaveat: entry.cardCaveat } : {}),
    ...(entry.retrievalProfile ? { retrievalProfile: entry.retrievalProfile } : {})
  };
  if (entry.kind === "skill") {
    const availableSections = sectionKeysOf(catalog, entry.id);
    return {
      ...base,
      ...(availableSections.length > 0 ? { availableSections } : {}),
      usage:
        availableSections.length > 0
          ? `read sections via codemode.skill.read(${JSON.stringify(entry.id)}, { sections: [...] }) — section keys in availableSections; r.data.sections is an array of { section, content, url } in request order`
          : `read the whole skill via codemode.skill.read(${JSON.stringify(entry.id)}) — the result arrives under r.data.content`
    };
  }
  if (entry.kind === "skill-section") {
    const hash = entry.id.indexOf("#");
    const skillId = hash === -1 ? entry.id : entry.id.slice(0, hash);
    const section = hash === -1 ? entry.id : entry.id.slice(hash + 1);
    return {
      ...base,
      skillId,
      section,
      usage: `read this section via codemode.skill.read(${JSON.stringify(skillId)}, { sections: [${JSON.stringify(section)}] })`
    };
  }
  const fittedOutput = fitEntryOutputSchema(entry);
  const signature = renderSignature(entry, { fittedOutput });
  return {
    ...base,
    ...(signature ? { signature } : {}),
    inputSchema: entry.inputSchema,
    ...(includeOutputSchema ? { outputSchema: describeOutputSchema(entry, fittedOutput) } : {}),
    usage: "call it exactly as the signature's callable line shows — the payload arrives under r.data ({ ok: true, data, asOf, asOfBasis, caveat? } | { ok: false, error }), never at the top level"
  };
}

type CatalogView = {
  version: number;
  generatedAt: string;
  entries: Array<{ kind: string; service: string }>;
};

// Module-level caches so buildCodemodeProvider can be called PER EXECUTE RUN
// (run.ts rebuilds it to get a per-run skill-read flag — see onSkillRead)
// without redoing the expensive derivations: keyed on the source objects,
// which are module-singleton JSON imports in the Worker. Each catalog view is
// built on the first `codemode.catalog()` call that asks for it.
const catalogViewCache = new WeakMap<Catalog, CatalogView>();
const compactCatalogViewCache = new WeakMap<Catalog, CatalogView>();
const resolvedSpecCache = new WeakMap<object, unknown>();

function cachedCatalogView(catalog: Catalog, compact: boolean): CatalogView {
  const cache = compact ? compactCatalogViewCache : catalogViewCache;
  let view = cache.get(catalog);
  if (!view) {
    view = {
      version: catalog.version,
      generatedAt: catalog.generatedAt,
      entries: catalog.entries.map(compact ? compactCatalogEntryView : catalogEntryView)
    };
    cache.set(catalog, view);
  }
  return view;
}

/**
 * Per-execute counts of host-dispatched `codemode.*` discovery helpers (telemetry only).
 * Counts all host dispatches before argument validation (including rejected calls and
 * `kind`/`service`-filtered `catalog` views; non-`compact: true` `catalog` calls increment
 * `catalogFull`).
 */
export type CodemodeHelperCounts = {
  spec: number;
  /** Non-`compact: true` `codemode.catalog(...)` dispatch attempts (includes filtered/rejected calls). */
  catalogFull: number;
  catalogCompact: number;
  describe: number;
  search: number;
};

/** Preloaded super-spec object or lazy async loader. */
export type SuperSpecSource = Record<string, unknown> | (() => Promise<unknown>);

export function emptyCodemodeHelperCounts(): CodemodeHelperCounts {
  return { spec: 0, catalogFull: 0, catalogCompact: 0, describe: 0, search: 0 };
}

function artifactAgeMs(createdAt: string): number | null {
  const createdMs = Date.parse(createdAt);
  if (!Number.isFinite(createdMs)) return null;
  const age = Date.now() - createdMs;
  return age >= 0 ? age : null;
}

export function buildCodemodeProvider(
  catalog: Catalog,
  skillSource: SkillSource,
  superSpec?: SuperSpecSource,
  hooks?: {
    /**
     * Fired when skill_read successfully returns skill content. ADVICE-ONLY
     * signal: run.ts uses it to append section-read advice to the truncation
     * footer — it must never affect which result bytes are kept.
     */
    onSkillRead?: (skillId: string, roles: readonly BuildAuthorityRole[]) => void;
    /**
     * Telemetry-only dispatch hook for `codemode.spec`/`catalog`/`describe`/`search`.
     * Fires on every host dispatch before argument validation (including filtered/rejected calls).
     */
    onHelperCall?: (helper: keyof CodemodeHelperCounts) => void;
    /** Detail log budget shared across one HTTP invocation to keep Tail Worker traces under 256 KB. */
    detailLogBudget?: DetailLogBudget;
  },
  artifact?: ArtifactSandboxDeps
): SandboxProvider {
  const detailLogBudget = hooks?.detailLogBudget ?? createDetailLogBudget();
  const maybeLogArtifactRead = (fields: Parameters<typeof logArtifactRead>[0]): Promise<void> =>
    detailLogBudget.tryConsume() ? logArtifactRead(fields) : Promise.resolve();
  let artifactReads = 0;
  let artifactReadHits = 0;
  let artifactInfos = 0;
  let artifactReadBytes = 0;
  const artifactUnavailable = () => ({
    ok: false,
    error: {
      service: "artifact",
      kind: "error",
      message: "artifact is unavailable for this request"
    }
  });
  const artifactNotFound = () => ({
    ok: false,
    error: {
      service: "artifact",
      kind: "error",
      message: "artifact not found"
    }
  });
  const fns: Record<string, (...args: unknown[]) => Promise<unknown>> = {
    spec: async () => {
            hooks?.onHelperCall?.("spec");
            let rawSpec: unknown;
            if (typeof superSpec === "function") {
              try {
                rawSpec = await superSpec();
              } catch {
                return {
                  ok: false,
                  error: {
                    service: "codemode",
                    kind: "error",
                    message:
                      "the unified super spec failed to load — use codemode.catalog() / codemode.search instead"
                  }
                };
              }
            } else {
              rawSpec = superSpec;
            }
            if (rawSpec === undefined) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message:
                    "the unified super spec is not wired on this server instance — use codemode.catalog() / codemode.search instead"
                }
              };
            }
            // $refs resolved lazily on first use, then cached per spec object.
            if (typeof rawSpec !== "object" || rawSpec === null) return resolveSpecRefs(rawSpec);
            let resolved = resolvedSpecCache.get(rawSpec);
            if (resolved === undefined) {
              resolved = resolveSpecRefs(rawSpec);
              resolvedSpecCache.set(rawSpec, resolved);
            }
            return resolved;
          },

          catalog: async (arg?: unknown) => {
            // Counts all host dispatches before argument validation (including filtered/rejected calls).
            const requestedCompact =
              arg !== null && typeof arg === "object" && !Array.isArray(arg) && (arg as CatalogArg).compact === true;
            hooks?.onHelperCall?.(requestedCompact ? "catalogCompact" : "catalogFull");
            if (arg !== undefined && arg !== null && (typeof arg !== "object" || Array.isArray(arg))) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message:
                    "codemode.catalog expects an options object: catalog({ kind?, service?, compact? })"
                }
              };
            }
            const opts = (arg ?? {}) as CatalogArg;
            const kind = opts.kind ?? undefined;
            const service = opts.service ?? undefined;
            const compact = opts.compact ?? false;
            if (kind !== undefined && !CATALOG_KINDS.includes(kind as CatalogKind)) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: `unknown kind ${JSON.stringify(kind)} — valid kinds: ${CATALOG_KINDS.join(", ")}`
                }
              };
            }
            const services = catalogServices(catalog);
            if (service !== undefined && !services.includes(service as string)) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: `unknown service ${JSON.stringify(service)} — valid services: ${services.join(", ")}`
                }
              };
            }
            if (typeof compact !== "boolean") {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: `compact must be a boolean when provided, got ${JSON.stringify(compact)}`
                }
              };
            }
            const base = cachedCatalogView(catalog, compact);
            const view = kind === undefined && service === undefined ? base : {
              version: base.version,
              generatedAt: base.generatedAt,
              entries: base.entries.filter(
                (entry) =>
                  (kind === undefined || entry.kind === kind) &&
                  (service === undefined || entry.service === service)
              )
            };
            // The cached projections are shared across execute runs. Return a
            // fresh plain-data graph so model-authored code cannot mutate one
            // run's catalog view and poison subsequent runs.
            return structuredClone(view);
          },

          search: async (arg?: unknown) => {
            hooks?.onHelperCall?.("search");
            const opts = (typeof arg === "string" ? { query: arg } : (arg ?? {})) as Exclude<
              SearchArg,
              string
            >;
            if (typeof opts.query !== "string" || opts.query.length === 0) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: 'codemode.search needs a query: search("targeted query") or search({ query, kind?, service?, limit?, recoverFrom?, reason? })'
                }
              };
            }
            // searchCatalog uses silent exact-match filters. A near-miss like
            // service "stellardocs" or kind "operations" returns zero hits and reads as
            // "the capability is missing". Reject unknown filter values as an
            // error envelope that names the bad value and the real ones. The
            // service set comes from the catalog itself, never a hand-maintained
            // list. Explicit null means "no filter" (idiomatic
            // LLM code passes `maybeService ?? null`), same as `limit: null`.
            const kindFilter = opts.kind ?? undefined;
            const serviceFilter = opts.service ?? undefined;
            if (kindFilter !== undefined && !(SEARCH_KINDS as readonly unknown[]).includes(kindFilter)) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: `codemode.search: unknown kind ${JSON.stringify(kindFilter)} — valid kinds (exact-match): ${SEARCH_KINDS.join(", ")}; skill sections are selected from a whole skill's availableSections and read by exact id`
                }
              };
            }
            const prepared = prepareCatalogSearch(catalog, serviceFilter as string | undefined);
            if (!prepared.ok) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: `codemode.search: unknown service ${JSON.stringify(prepared.issue.service)} — valid services (exact-match): ${prepared.issue.validServices.join(", ")}`
                }
              };
            }
            const recoverFrom = opts.recoverFrom ?? undefined;
            if (
              recoverFrom !== undefined &&
              (!Array.isArray(recoverFrom) ||
                recoverFrom.length > 10 ||
                recoverFrom.some((id) => typeof id !== "string" || id.length === 0))
            ) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: "codemode.search: recoverFrom must be an array of at most 10 non-empty exact operation ids"
                }
              };
            }
            const recoveryStage = prepared.checkRecoveryIds(recoverFrom as string[] | undefined);
            if (!recoveryStage.ok) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: `codemode.search: unknown recoverFrom operation id(s) ${recoveryStage.issue.ids.map((id) => JSON.stringify(id)).join(", ")} — ids are exact-match`
                }
              };
            }
            const reason = opts.reason ?? undefined;
            if (reason !== undefined && !(RETRIEVAL_REASONS as readonly unknown[]).includes(reason)) {
              return {
                ok: false,
                error: {
                  service: "codemode",
                  kind: "error",
                  message: `codemode.search: unknown recovery reason ${JSON.stringify(reason)} — valid reasons: ${RETRIEVAL_REASONS.join(", ")}`
                }
              };
            }
            const t0 = Date.now();
            const rawFiniteLimit =
              typeof opts.limit === "number" && Number.isFinite(opts.limit) ? opts.limit : undefined;
            const { page, recovery } = recoveryStage.resolve({
              query: opts.query,
              kind: kindFilter as SearchKind | undefined,
              limit: rawFiniteLimit,
              reason: reason as RetrievalReason | undefined
            });
            const withCaveat = <T extends { id: string }>(card: T): T & { cardCaveat?: string } => {
              const caveat = catalog.entries.find((e) => e.id === card.id)?.cardCaveat;
              return caveat ? { ...card, cardCaveat: caveat } : card;
            };
            const hits = page.hits.map(withCaveat);
            const widerCandidates = page.widerCandidates.map(withCaveat);
            const recoveryWithCaveats = recovery.map(withCaveat);
            const { total, truncated, confidence, recoveryMetadata } = page;
            if (detailLogBudget.tryConsume()) {
              logEvent("search", {
                source: "codemode",
                ...searchEventFields({
                  query: opts.query,
                  requestedLimit: rawFiniteLimit ?? null,
                  page,
                  summary: { hits, total, truncated, recovery: recoveryWithCaveats, widerCandidates }
                }),
                responseChars: JSON.stringify({
                  hits,
                  recovery: recoveryWithCaveats,
                  widerCandidates,
                  confidence,
                  recoveryMetadata
                }).length,
                ms: Date.now() - t0
              });
            }
            return {
              ok: true,
              hits,
              total,
              truncated,
              recovery: recoveryWithCaveats,
              widerCandidates,
              confidence,
              recoveryMetadata
            };
          },

    // Canonical detail-on-demand step: renders full prose and fitted types (search hits stub oversized outputs).
    describe: async (id?: unknown, opts?: unknown) => {
      hooks?.onHelperCall?.("describe");
      return describeCatalogEntry(catalog, id, opts);
    },
    skill_read: async (name?: unknown, opts?: unknown) => {
      // Wrap the shared source for THIS call so retrieval provenance and count
      // are observable without threading a stats sink through readSkill.
      const t0 = Date.now();
      const seen: SkillRetrievalFrom[] = [];
      const instrumented: SkillSource = async (pin) => {
        const got = await skillSource(pin);
        seen.push(got.from);
        return got;
      };
      const r = await readSkill(catalog, instrumented, name, opts);
      const requestedEntry = typeof name === "string"
        ? catalog.entries.find((candidate) => candidate.id === name)
        : undefined;
      const parentEntry = r.ok
        ? catalog.entries.find((candidate) => candidate.id === r.data.id)
        : undefined;
      if (r.ok && parentEntry) hooks?.onSkillRead?.(parentEntry.id, parentEntry.buildAuthorityRoles ?? []);
      const requestedKeys = requestedSectionKeys(name, opts);
      if (detailLogBudget.tryConsume({ failed: !r.ok && r.error.kind === "error" })) {
        logSkillRead({
          id: requestedEntry?.id ?? null,
          shape: readShape(requestedKeys),
          requested: requestedKeys.length,
          retrievals: seen.length,
          // Most expensive wins: one upstream fetch is what the call actually cost.
          from: seen.includes("upstream")
            ? "upstream"
            : seen.includes("cache")
              ? "cache"
              : seen.includes("memo")
                ? "memo"
                : "none",
          ms: Date.now() - t0,
          outcome: r.ok ? "ok" : r.error.kind
        });
      }
      return r;
    },

    artifact_info: async (id?: unknown) => {
      const nextInfo = artifactInfos + 1;
      const infoOrdinal = nextInfo;
      const t0 = Date.now();
      if (!artifact?.bucket || !artifact.owner) {
        artifactInfos = nextInfo;
        await maybeLogArtifactRead({
          kind: "info",
          owner: artifact?.owner,
          bytes: 0,
          ms: Date.now() - t0,
          hit: false,
          reason: "unavailable",
          readCount: infoOrdinal
        });
        return artifactUnavailable();
      }
      if (nextInfo > ARTIFACT_INFO_CAP) {
        artifactInfos = nextInfo;
        await maybeLogArtifactRead({
          kind: "info",
          owner: artifact.owner,
          bytes: 0,
          ms: Date.now() - t0,
          hit: false,
          reason: "info-cap",
          readCount: infoOrdinal
        });
        return {
          ok: false,
          error: {
            service: "artifact",
            kind: "error",
            message: `artifact info cap exceeded: max ${ARTIFACT_INFO_CAP} info calls per execute`
          }
        };
      }

      artifactInfos = nextInfo;
      try {
        const r = await artifactInfo(artifact.bucket, artifact.owner, id);
        await maybeLogArtifactRead({
          kind: "info",
          owner: artifact.owner,
          bytes: 0,
          ms: Date.now() - t0,
          hit: r.ok,
          reason: r.ok ? undefined : "not-found",
          readCount: infoOrdinal,
          ...(r.ok ? { ageMs: artifactAgeMs(r.artifact.createdAt) } : {})
        });
        if (!r.ok) return artifactNotFound();
        return { ok: true, data: r.artifact };
      } catch {
        await maybeLogArtifactRead({
          kind: "info",
          owner: artifact.owner,
          bytes: 0,
          ms: Date.now() - t0,
          hit: false,
          reason: "error",
          readCount: infoOrdinal
        });
        return artifactUnavailable();
      }
    },

    artifact_read: async (id?: unknown) => {
      const nextRead = artifactReads + 1;
      const readOrdinal = nextRead;
      const t0 = Date.now();
      if (!artifact?.bucket || !artifact.owner) {
        artifactReads = nextRead;
        artifact?.onReadStats?.({ count: artifactReads, hits: artifactReadHits, bytes: artifactReadBytes });
        await maybeLogArtifactRead({
          kind: "read",
          owner: artifact?.owner,
          bytes: 0,
          ms: Date.now() - t0,
          hit: false,
          reason: "unavailable",
          readCount: readOrdinal
        });
        return artifactUnavailable();
      }
      if (nextRead > ARTIFACT_READ_CAP) {
        artifactReads = nextRead;
        artifact.onReadStats?.({ count: artifactReads, hits: artifactReadHits, bytes: artifactReadBytes });
        await maybeLogArtifactRead({
          kind: "read",
          owner: artifact.owner,
          bytes: 0,
          ms: Date.now() - t0,
          hit: false,
          reason: "read-cap",
          readCount: readOrdinal
        });
        return {
          ok: false,
          error: {
            service: "artifact",
            kind: "error",
            message: `artifact read cap exceeded: max ${ARTIFACT_READ_CAP} reads per execute`
          }
        };
      }

      artifactReads = nextRead;
      try {
        const r = await artifactRead(artifact.bucket, artifact.owner, id);
        if (!r.ok) {
          await maybeLogArtifactRead({
            kind: "read",
            owner: artifact.owner,
            bytes: 0,
            ms: Date.now() - t0,
            hit: false,
            reason: r.error.kind === "not-found" ? "not-found" : "error",
            readCount: readOrdinal
          });
          artifact.onReadStats?.({ count: artifactReads, hits: artifactReadHits, bytes: artifactReadBytes });
          return r.error.kind === "not-found" ? artifactNotFound() : { ok: false, error: { service: "artifact", kind: "error", message: r.error.message } };
        }
        artifactReadHits += 1;
        artifactReadBytes += r.artifact.bytes;
        await maybeLogArtifactRead({
          kind: "read",
          owner: artifact.owner,
          bytes: r.artifact.bytes,
          ms: Date.now() - t0,
          hit: true,
          readCount: readOrdinal,
          ageMs: artifactAgeMs(r.artifact.createdAt)
        });
        artifact.onReadStats?.({ count: artifactReads, hits: artifactReadHits, bytes: artifactReadBytes });
        return { ok: true, data: r.value };
      } catch {
        await maybeLogArtifactRead({
          kind: "read",
          owner: artifact.owner,
          bytes: 0,
          ms: Date.now() - t0,
          hit: false,
          reason: "error",
          readCount: readOrdinal
        });
        artifact.onReadStats?.({ count: artifactReads, hits: artifactReadHits, bytes: artifactReadBytes });
        return artifactUnavailable();
      }
    }
  };

  return {
    name: "codemode",
    // A local scope keeps helper guards available even without service providers.
    prelude: `{\n${envelopeGuardPrelude(new Map())}\n${SKILL_PRELUDE}\n${ARTIFACT_PRELUDE}\n}`,
    fns
  };
}

/**
 * Section keys a skill_read asked for — from a `#`-qualified id or `{ sections }`.
 * Telemetry only: readSkill owns validation and rejects anything malformed, so
 * this stays permissive and never throws.
 */
function requestedSectionKeys(name: unknown, opts: unknown): string[] {
  if (typeof name === "string") {
    const hash = name.indexOf("#");
    if (hash >= 0) return [name.slice(hash + 1)];
  }
  const sections =
    opts !== null && typeof opts === "object" ? (opts as { sections?: unknown }).sections : undefined;
  return Array.isArray(sections) ? sections.filter((k): k is string => typeof k === "string") : [];
}

/** Whole skill, `##` sections, companion files, or a mix. */
function readShape(keys: string[]): "whole" | "sections" | "files" | "mixed" {
  if (keys.length === 0) return "whole";
  const files = keys.filter((k) => k.startsWith("file:")).length;
  return files === keys.length ? "files" : files === 0 ? "sections" : "mixed";
}

/** The full provider set `execute` wires into the sandbox. */
export function buildSandbox(
  catalog: Catalog,
  skillSource: SkillSource,
  env: AdapterEnv,
  deps?: {
    fetchImpl?: FetchLike;
    superSpec?: SuperSpecSource;
    onSkillRead?: (skillId: string, roles: readonly BuildAuthorityRole[]) => void;
    onHelperCall?: (helper: keyof CodemodeHelperCounts) => void;
    onOpCall?: (call: OpLedgerCall) => void;
    artifact?: ArtifactSandboxDeps;
    detailLogBudget?: DetailLogBudget;
  }
): SandboxProvider[] {
  const detailLogBudget = deps?.detailLogBudget ?? createDetailLogBudget();
  return [
    ...buildProviders(catalog, env, { ...deps, detailLogBudget }),
    buildCodemodeProvider(
      catalog,
      skillSource,
      deps?.superSpec,
      { onSkillRead: deps?.onSkillRead, onHelperCall: deps?.onHelperCall, detailLogBudget },
      deps?.artifact
    )
  ];
}
