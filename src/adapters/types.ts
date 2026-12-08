/**
 * Uniform result envelope across all four service adapters (ARCHITECTURE.md).
 * Expected adapter contract: return `{ ok: true, data }` or `{ ok: false, error }` envelopes
 * (`error.kind` `"error"` or `"soft-empty"`) for upstream/validation outcomes rather than throwing.
 * Exposure is filtered at build time (ADR-0003), so there is no `"denied"` kind.
 * Node-testable: no `cloudflare:workers` imports in any adapter.
 */

/** The Worker env slice adapters need. Structurally satisfied by the real Env. */
export type AdapterEnv = {
  LUMENLOOP_API_KEY?: string;
  /** Optional host-side Lumenloop origin override (strictly allowlisted to approved origins). */
  LUMENLOOP_API_BASE?: string;
  /** developers.stellar.org Mintlify project (assistant key: search and page content). */
  MINTLIFY_ASSISTANT_API_KEY?: string;
};

/**
 * Wall-clock budget for one operation call (ms), covering headers, body, retries, and redirects.
 * Any retry must use the remaining budget, never a fresh one, so timeouts cannot multiply.
 */
export const OPERATION_BUDGET_MS = 24_000;

/** Injectable fetch so unit tests run against recorded fixtures, no network. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type AdapterErrorKind = "error" | "soft-empty";

export type AdapterError = {
  service: string;
  kind: AdapterErrorKind;
  message: string;
  /** HTTP status when the upstream answered; absent for network/validation errors. */
  status?: number;
  /** Upstream machine code (lumenloop `code`), when present. */
  code?: string;
  /** Validated NG machine fields. Human-readable upstream hints and details stay out. */
  reason?: string;
  retry?: "never" | "after_fix" | "later";
  retryAfter?: number;
  field?: string;
  /** Bounded untrusted suggestions (`machineLabel`, max 3) from Lumenloop 400 errors; never logged. */
  didYouMean?: string[];
  /** Bounded untrusted recovery calls from Lumenloop `data.next` (max 3; filtered to exposed tools by host). */
  next?: Array<{ tool: string; args: Record<string, unknown> }>;
  /** Upstream hint / valid-value lists — model-actionable retry guidance. */
  hint?: string;
  details?: unknown;
};

/**
 * Host-derived evidence caveat on ok results, set by src/executor/providers.ts (never adapters).
 * Values stay disjoint from `soft-empty` so an empty ok result cannot read as a failed call.
 */
export type ResultCaveat = "no-rows" | "unverified-match";

/**
 * Candidate-lane row whose source label and URL slug match an identifier named in the query.
 * Reports agreement only, never relevance.
 */
export type ExactRow = { index: number; key: string };

/** A symbol keeps host observations out of adapter envelope keys and JSON serialization. */
export const lumenloopObservation = Symbol("lumenloopObservation");

export type LumenloopObservation = {
  untrustedData?: boolean;
  /** True when upstream explicitly marked response paths untrusted via `meta.untrusted`. */
  metaUntrusted?: boolean;
  wordsOnlyFallback?: boolean;
};

export type AdapterErrorResult = {
  ok: false;
  error: AdapterError;
  [lumenloopObservation]?: LumenloopObservation;
};

export type AdapterResult =
  | {
      ok: true;
      data: unknown;
      [lumenloopObservation]?: LumenloopObservation;
      /** Upstream-stated data date, else the host observation time (ISO-8601). */
      asOf?: string;
      /** The allowlisted payload path that supplied `asOf`, or "observed". */
      asOfBasis?: string;
      /** Present only when the payload has no rows, or its rows are unverified matches. */
      caveat?: ResultCaveat;
      /** Present only when a row is the document the query names by identifier. `caveat` is unchanged. */
      exactRows?: ExactRow[];
    }
  | AdapterErrorResult;

export function okResult(data: unknown): AdapterResult {
  return { ok: true, data };
}

export function errResult(error: AdapterError): AdapterErrorResult {
  return { ok: false, error };
}

/** Uncaught adapter failure (network, JSON parse, bug) → error-as-data. */
export function caughtResult(service: string, e: unknown): AdapterErrorResult {
  const message = e instanceof Error ? e.message : String(e);
  return errResult({ service, kind: "error", message });
}
