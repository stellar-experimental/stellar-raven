import { UNTRUSTED_DATA_GUIDANCE } from "./evidence-checkpoint.ts";
import type { ResultCaveat } from "../adapters/types.ts";
import { CHARS_PER_TOKEN, type Truncated } from "./truncate.ts";

export const SOURCE_BASIS_MANIFEST_MAX_CHARS = 1600;
export const SOURCE_BASIS_REASON_MAX_CHARS = 64;
export const SOURCE_BASIS_MARKER = "--- SOURCE BASIS ---";
export const SOURCE_METADATA_MARKER = "--- SOURCE METADATA ---";

const MAX_URLS = 5;
const INITIAL_MAX_CALLS = 14;
const INITIAL_MAX_SOURCE_METADATA = 12;
const INITIAL_SHAPE_DETAIL_CHARS = 420;
const MIN_SHAPE_DETAIL_CHARS = 120;
const MAX_ATOM_CHARS = 96;

/**
 * Host-captured metadata is restricted to these exact payload locations.
 * The op dispatcher owns the matching traversal rules; the source-basis
 * formatter rejects every path outside this list as a second guard.
 */
export const SOURCE_METADATA_PATHS = [
  "data.generatedAt",
  "data.dataAsOf",
  "data.asOf",
  "data.matchMode",
  "data.count",
  "data.total",
  "data.meta.generatedAt",
  "data.meta.dataAsOf",
  "data.meta.asOf",
  "data.meta.scfReadAt",
  "data.meta.matchMode",
  "data.meta.count",
  "data.meta.total",
  "data.meta.counts.count",
  "data.meta.counts.total",
  "data.meta.scfRound.asOf",
  "data.meta.scfRound.currentRound",
  "data.meta.scfRound.currentPhase",
  "data.meta.scfRound.submissionWindow.closes"
] as const;

export type SourceMetadataPath = (typeof SOURCE_METADATA_PATHS)[number];
export type SourceMetadataValue = string | number | null;
export type SourceMetadataField = {
  path: SourceMetadataPath;
  value: SourceMetadataValue;
};
export type SourceMetadataEntry = SourceMetadataField & {
  op: string;
};

export type SourceBasisShapeKind = "object" | "array" | "string";

type SourceBasisShapeBase = {
  serializedChars: number;
  approxTokens?: number;
  /**
   * Human-readable loss detail derived from truncateForModel's existing
   * loss-detail/key-segment machinery. Do not build a parallel key-span
   * summarizer here.
   */
  lossDetail?: string;
};

export type SourceBasisShape = SourceBasisShapeBase &
  (
    | { kind: "object"; totalKeys: number; totalItems?: never; stringChars?: never }
    | { kind: "array"; totalItems: number; totalKeys?: never; stringChars?: never }
    | { kind: "string"; stringChars: number; totalKeys?: never; totalItems?: never }
  );

export type SourceBasisCallOutcome = "ok" | "error" | "soft-empty";

export type SourceBasisCall = {
  op: string;
  outcome: SourceBasisCallOutcome;
  ms: number;
  /** Host-generated failure label, excluding upstream text and argument values. */
  reason?: string;
  /** Host-derived caveat on an ok call: no rows, or only unverified matches. */
  caveat?: ResultCaveat;
  untrustedData?: boolean;
  wordsOnlyFallback?: boolean;
  /** Rows the host recognized as the document the query names by identifier. */
  exactRows?: Array<{ index: number; key: string }>;
};

export type SourceBasisArtifact =
  | {
      state: "available";
      id: string;
      sha256: string;
      bytes: number;
      expiresAt: string;
    }
  | { state: "skipped"; reason: string }
  | { state: "absent"; reason?: string };

export type BuildSourceBasisManifestInput = {
  shape: SourceBasisShape;
  calls: SourceBasisCall[];
  sourceMetadata?: SourceMetadataEntry[];
  /** Latest host observation time across ok service calls (ISO-8601). */
  observedAt?: string;
  canonicalUrls?: string[];
  artifact?: SourceBasisArtifact;
  skillSectionAdvice?: boolean;
  /** False when source metadata or error calls cause an untruncated SOURCE METADATA footer. */
  truncated?: boolean;
};

export type BuildSourceBasisManifestOptions = {
  maxChars?: number;
};

export type SourceBasisTelemetry = {
  shape: SourceBasisShapeKind;
  calls: {
    first: SourceBasisCall[];
    total: number;
    omitted: number;
    totals: Record<SourceBasisCallOutcome, number>;
  };
  canonicalUrlCount: number;
  artifactState: SourceBasisArtifact["state"];
  skillSectionAdvice: boolean;
};

export function projectSourceBasisTelemetry(
  input: BuildSourceBasisManifestInput | undefined,
  callLimit: number
): SourceBasisTelemetry | null {
  if (!input) return null;
  const calls = input.calls ?? [];
  return {
    shape: input.shape.kind,
    calls: {
      // The runtime ledger also holds source metadata and exact-row URLs. Project host fields explicitly.
      first: calls.slice(0, callLimit).map(({ op, outcome, ms, reason, caveat, untrustedData, wordsOnlyFallback }) =>
        ({ op, outcome, ms, reason, caveat, untrustedData, wordsOnlyFallback })
      ),
      total: calls.length,
      omitted: Math.max(0, calls.length - callLimit),
      totals: sourceBasisCallTotals(calls)
    },
    canonicalUrlCount: input.canonicalUrls?.length ?? 0,
    artifactState: input.artifact?.state ?? "absent",
    skillSectionAdvice: input.skillSectionAdvice === true
  };
}

export function sourceBasisShapeFromTruncation(value: unknown, truncated: Truncated): SourceBasisShape {
  const base = {
    serializedChars: truncated.originalChars,
    approxTokens: truncated.approxOriginalTokens,
    lossDetail: truncated.lossDetail
  };

  if (Array.isArray(value)) return { ...base, kind: "array", totalItems: value.length };
  if (typeof value === "string") return { ...base, kind: "string", stringChars: value.length };
  if (value !== null && typeof value === "object") {
    return { ...base, kind: "object", totalKeys: Object.keys(value).length };
  }
  return { ...base, kind: "string", stringChars: truncated.originalChars };
}

/** Reserved block names, written as the host emits them between `--- ` and ` ---`. */
const HOST_BLOCK_NAMES = [
  "SOURCE BASIS",
  "SOURCE METADATA",
  "CANDIDATE EVIDENCE",
  "EVIDENCE CHECKPOINT",
  "EVIDENCE RECOVERY",
  "SERVICE ERRORS",
  "INCONCLUSIVE SERVICE OUTCOMES",
  "PRIOR-ART CANDIDATES",
  "TRUNCATED",
  "demo advisory",
  "host evidence summary"
];

/*
 * Character classes for matching near-copies of host markers. They list UTF-16 ranges (from
 * Unicode 17) and the patterns below run without the `u` flag on purpose: error text reaches
 * the escape uncut, and on text with characters past Latin-1 a `u` pattern spends regex stack
 * on every character of a long run until it overflows. A repeated plain class does not.
 */
/** A marker or notice never spans one of these. */
const LINE_BREAK = "\\n\\r\\u2028\\u2029";
/**
 * Where a line ends for the notice, which must stand on a line of its own: vertical tab, form
 * feed and U+0085 count too, so text before one cannot hide a notice after it.
 */
const LINE_END = `${LINE_BREAK}\\u000b\\u000c\\u0085`;
/** The dashes of the Basic Multilingual Plane (Unicode `Dash`). */
const DASH =
  "\\u002d\\u058a\\u05be\\u1400\\u1806\\u2010-\\u2015\\u2053\\u207b\\u208b\\u2212\\u2e17\\u2e1a\\u2e3a-\\u2e3b" +
  "\\u2e40\\u2e5d\\u301c\\u3030\\u30a0\\ufe31-\\ufe32\\ufe58\\ufe63\\uff0d";
/**
 * The spacing, control and invisible characters of the Basic Multilingual Plane (Unicode
 * `White_Space`, `Cc`, `Cf` and `Default_Ignorable_Code_Point`), without the line breaks. The
 * last two ranges are the UTF-16 halves of U+E0000 to U+E0FFF, the invisible tag characters
 * and variation selectors.
 */
const IGNORABLE =
  "\\u0000-\\u0009\\u000b\\u000c\\u000e-\\u0020\\u007f-\\u00a0\\u00ad\\u034f\\u0600-\\u0605\\u061c\\u06dd\\u070f" +
  "\\u0890-\\u0891\\u08e2\\u115f-\\u1160\\u1680\\u17b4-\\u17b5\\u180b-\\u180f\\u2000-\\u200f\\u202a-\\u202f" +
  "\\u205f-\\u206f\\u3000\\u3164\\ufe00-\\ufe0f\\ufeff\\uffa0\\ufff0-\\ufffb\\udb40-\\udb43\\udc00-\\udfff";

const GAP = `[${IGNORABLE}]*`;
/** Digits with GAPs between and after them. */
const DIGITS = `\\d[\\d${IGNORABLE}]*`;
/** What may share a line with a notice without making the line prose: no ASCII letter or digit. */
const FILLER = `[^0-9A-Za-z${LINE_END}]`;

/**
 * Pattern source for `text` and its near-copies: the spaces in `text` are optional, a GAP may
 * sit between any two of its characters, and any dash stands for a hyphen. The patterns below
 * add the `i` flag, so letter case does not matter either.
 */
function nearCopy(text: string): string {
  return [...text.replaceAll(" ", "")]
    .map((char) => (char === "-" ? `[${DASH}]` : char.replace(/[\\^$.*+?()[\]{}|]/, "\\$&")))
    .join(GAP);
}

/**
 * `--- NAME` for a reserved name, `--- console (N)` or `--- console (N lines)`, when ` ---`
 * follows. The closing dashes are not consumed, so they can also open the next marker.
 */
const HOST_BLOCK_MARKER = new RegExp(
  `(${nearCopy("---")}${GAP}(?:${[
    ...HOST_BLOCK_NAMES.map(nearCopy),
    `${nearCopy("console (")}${GAP}${DIGITS}(?:${nearCopy("lines")}${GAP})?\\)`
  ].join("|")}))(?=${GAP}${nearCopy("---")})`,
  "gi"
);

const ARTIFACT_STATE =
  `(?:(?:[0-9a-f${DASH}]${GAP}){36}|${nearCopy("absent")}${GAP}|${nearCopy("skipped")}${GAP})`;
/**
 * `[TRUNCATED ~N tok -> M; artifact=<uuid|absent|skipped>; see SOURCE BASIS at end]` on a line
 * that holds nothing else but FILLER. A line that quotes the notice inside a sentence is prose.
 */
const TRUNCATION_NOTICE = new RegExp(
  `(?<![^${LINE_END}])(${FILLER}*?)(` +
    `${nearCopy("[TRUNCATED ~")}${GAP}${DIGITS}${nearCopy("tok ->")}${GAP}${DIGITS}` +
    `${nearCopy("; artifact=")}${GAP}${ARTIFACT_STATE}${nearCopy("; see SOURCE BASIS at end]")}` +
    `)(?=${FILLER}*(?![^${LINE_END}]))`,
  "gi"
);

/**
 * A model-returned string, log line, or error message must not impersonate a
 * host-appended boundary or leading truncation notice. Every reserved host
 * marker is escaped so host-emitted blocks remain authoritative.
 *
 * A near-copy is escaped too: one that differs from the host form only in letter case, in the
 * dash used, or by spacing, control or invisible characters in or around it. The notice is
 * escaped whenever its line holds no ASCII letter or digit besides it. Text that only looks
 * alike is not caught: full-width letters and other compatibility (NFKC) forms, letters from
 * other scripts, or different wording. The text itself is never changed; it only gains the
 * label, after the block name or before the notice.
 */
export function escapeSourceManifestMarkerCollisions(text: string): string {
  return text
    .replace(HOST_BLOCK_MARKER, "$1 (result text)")
    .replace(TRUNCATION_NOTICE, "$1(result text) $2");
}

export function buildSourceBasisManifest(
  input: BuildSourceBasisManifestInput,
  options: BuildSourceBasisManifestOptions = {}
): string {
  const maxChars = positiveInteger(options.maxChars) ?? SOURCE_BASIS_MANIFEST_MAX_CHARS;
  const urls = sanitizeCanonicalUrls(input.canonicalUrls ?? []);
  const sourceMetadata = normalizeSourceMetadata(input.sourceMetadata ?? []);
  let callLimit = Math.min(input.calls.length, INITIAL_MAX_CALLS);
  let sourceMetadataLimit = Math.min(sourceMetadata.entries.length, INITIAL_MAX_SOURCE_METADATA);
  let urlLimit = Math.min(urls.length, MAX_URLS);
  let shapeDetailLimit = INITIAL_SHAPE_DETAIL_CHARS;

  for (;;) {
    const text = serializeManifest(input, urls, sourceMetadata, {
      callLimit,
      sourceMetadataLimit,
      urlLimit,
      shapeDetailLimit
    });
    if (text.length <= maxChars) return text;
    if (callLimit > 0) {
      callLimit -= 1;
      continue;
    }
    if (urlLimit > 0) {
      urlLimit -= 1;
      continue;
    }
    if (sourceMetadataLimit > 1) {
      sourceMetadataLimit -= 1;
      continue;
    }
    if (shapeDetailLimit > MIN_SHAPE_DETAIL_CHARS) {
      shapeDetailLimit = Math.max(MIN_SHAPE_DETAIL_CHARS, shapeDetailLimit - 60);
      continue;
    }
    if (sourceMetadataLimit > 0) {
      sourceMetadataLimit = 0;
      continue;
    }

    const fallback = serializeManifest(input, urls, sourceMetadata, {
      callLimit: 0,
      sourceMetadataLimit: 0,
      urlLimit: 0,
      shapeDetailLimit: MIN_SHAPE_DETAIL_CHARS
    });
    return fallback.length <= maxChars ? fallback : `${fallback.slice(0, Math.max(0, maxChars - 3))}...`;
  }
}

export function sanitizeCanonicalUrls(rawUrls: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawUrls) {
    if (out.length >= MAX_URLS) break;
    let url: URL;
    try {
      url = new URL(String(raw));
    } catch {
      continue;
    }
    if (url.protocol !== "https:") continue;
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    const sanitized = url.href;
    if (seen.has(sanitized)) continue;
    seen.add(sanitized);
    out.push(sanitized);
  }
  return out;
}

function serializeManifest(
  input: BuildSourceBasisManifestInput,
  urls: string[],
  sourceMetadata: NormalizedSourceMetadata,
  limits: {
    callLimit: number;
    sourceMetadataLimit: number;
    urlLimit: number;
    shapeDetailLimit: number;
  }
): string {
  const provenance: string[] = [];
  if (input.calls.some((call) => call.untrustedData)) provenance.push(UNTRUSTED_DATA_GUIDANCE);
  if (input.calls.some((call) => call.wordsOnlyFallback)) {
    provenance.push("Lumenloop reported words_only fallback to lexical search.");
  }
  if (input.truncated === false) {
    // Untruncated results already show the full payload; shape, canonicalUrls,
    // and `artifact: absent (not-truncated)` add noise without new provenance.
    const compact = [SOURCE_METADATA_MARKER, ...provenance, `calls: ${callsLine(input.calls, limits.callLimit)}`];
    if (sourceMetadata.entries.length > 0) {
      compact.push(
        `sourceMetadata: ${sourceMetadataLine(sourceMetadata, limits.sourceMetadataLimit)}`
      );
    }
    if (input.observedAt) compact.push(`observedAt: ${truncateAtom(input.observedAt, MAX_ATOM_CHARS)}`);
    compact.push(`guidance: ${guidanceLine(input, isCompactFooter(input, sourceMetadata))}`);
    return compact.join("\n");
  }
  const lines = [
    SOURCE_BASIS_MARKER,
    ...provenance,
    `shape: ${shapeLine(input.shape, limits.shapeDetailLimit)}`,
    `calls: ${callsLine(input.calls, limits.callLimit)}`
  ];
  if (sourceMetadata.entries.length > 0) {
    lines.push(
      `sourceMetadata: ${sourceMetadataLine(sourceMetadata, limits.sourceMetadataLimit)}`
    );
  }
  if (input.observedAt) lines.push(`observedAt: ${truncateAtom(input.observedAt, MAX_ATOM_CHARS)}`);
  lines.push(
    `canonicalUrls: ${urlsLine(urls, input.canonicalUrls?.length ?? 0, limits.urlLimit)}`,
    `artifact: ${artifactLine(input.artifact)}`,
    `guidance: ${guidanceLine(input)}`
  );
  return lines.join("\n");
}

/** Untruncated, no failed call, and no captured source metadata. */
function isCompactFooter(input: BuildSourceBasisManifestInput, sourceMetadata: NormalizedSourceMetadata): boolean {
  return (
    input.truncated === false &&
    sourceMetadata.entries.length === 0 &&
    !input.calls.some((call) => call.outcome === "error")
  );
}

function guidanceLine(input: BuildSourceBasisManifestInput, compact = false): string {
  if (input.truncated === false) {
    if (input.calls.some((call) => call.outcome === "error")) {
      return "host-captured call failures survived sandbox projection; treat failed reads as inconclusive and preserve any source metadata.";
    }
    if (compact) {
      return "host-captured call outcomes survived sandbox projection; preserve observedAt and any caveat markers when answering.";
    }
    return "host-captured call outcomes and source metadata survived sandbox projection; preserve their dates, modes, counts, and caveat markers when answering.";
  }
  const skillClause = input.skillSectionAdvice
    ? " This run read skill content: return specific sections or aggregates, not whole skill bodies."
    : "";
  if (input.artifact?.state === "available") {
    return `prefer a narrower re-run; for full data call codemode.artifact.read(id) inside execute (data into the sandbox is never truncated; project a small answer out).${skillClause}`;
  }
  return `prefer a narrower re-run: select only the fields you need, slice arrays, or aggregate inside the sandbox before returning.${skillClause}`;
}

function shapeLine(shape: SourceBasisShape, detailLimit: number): string {
  const parts = [
    shape.kind,
    `${safeInteger(shape.serializedChars)} chars`,
    `~${safeInteger(shape.approxTokens ?? Math.round(shape.serializedChars / CHARS_PER_TOKEN))} tokens`
  ];
  if (shape.kind === "object") parts.push(`${safeInteger(shape.totalKeys)} top-level keys`);
  if (shape.kind === "array") parts.push(`${safeInteger(shape.totalItems)} items`);
  if (shape.kind === "string") parts.push(`${safeInteger(shape.stringChars)} string chars`);
  const detail = truncateAtom(shape.lossDetail ?? "", detailLimit);
  return detail ? `${parts.join("; ")}; ${detail}` : parts.join("; ");
}

function callsLine(calls: SourceBasisCall[], limit: number): string {
  if (calls.length === 0) return "none";
  const shown = calls.slice(0, Math.max(0, limit)).map((call) => {
    const op = truncateAtom(call.op, MAX_ATOM_CHARS);
    const ms = Number.isFinite(call.ms) ? `${Math.max(0, Math.round(call.ms))}ms` : "?ms";
    const reason = call.reason ? ` [${truncateAtom(call.reason, SOURCE_BASIS_REASON_MAX_CHARS)}]` : "";
    const marks = [
      call.outcome === "ok" && call.caveat ? `caveat: ${call.caveat}` : "",
      call.outcome === "ok" && call.exactRows?.length
        ? (() => {
            const shownRows = call.exactRows.slice(0, 5).map((row) => truncateAtom(row.key, MAX_ATOM_CHARS));
            const more = call.exactRows.length - shownRows.length;
            return `exact: ${shownRows.join(", ")}${more > 0 ? ` (+${more} more)` : ""}`;
          })()
        : ""
    ].filter(Boolean);
    const caveat = marks.length > 0 ? ` [${marks.join("; ")}]` : "";
    return `${op}=${call.outcome}/${ms}${reason}${caveat}`;
  });
  const totals = callTotals(calls);
  const suffix = calls.length > shown.length ? ` (+${calls.length - shown.length} more; ${totals})` : ` (${totals})`;
  return shown.length > 0 ? `${shown.join("; ")}${suffix}` : `${calls.length} calls omitted (${totals})`;
}

const SOURCE_METADATA_PATH_SET = new Set<string>(SOURCE_METADATA_PATHS);

type NormalizedSourceMetadata = {
  entries: SourceMetadataEntry[];
  duplicates: number;
};

function normalizeSourceMetadata(entries: SourceMetadataEntry[]): NormalizedSourceMetadata {
  const normalized: SourceMetadataEntry[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const entry of entries) {
    if (!entry || typeof entry.op !== "string" || !SOURCE_METADATA_PATH_SET.has(entry.path)) continue;
    if (
      entry.value !== null &&
      typeof entry.value !== "string" &&
      !(typeof entry.value === "number" && Number.isFinite(entry.value))
    ) {
      continue;
    }
    // The manifest renders only this prefix. Tail-only differences can share one bounded entry.
    const opKey = `${entry.op.length}:${entry.op.slice(0, MAX_ATOM_CHARS)}`;
    const valueKey = typeof entry.value === "string"
      ? `${entry.value.length}:${entry.value.slice(0, MAX_ATOM_CHARS)}`
      : String(entry.value);
    const key = `${opKey}\u0000${entry.path}\u0000${typeof entry.value}\u0000${valueKey}`;
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    normalized.push(entry);
  }
  return { entries: normalized, duplicates };
}

function sourceMetadataLine(metadata: NormalizedSourceMetadata, limit: number): string {
  const shown = metadata.entries.slice(0, Math.max(0, limit)).map((entry) => {
    const op = truncateAtom(entry.op, MAX_ATOM_CHARS);
    return `${op} ${entry.path}=${sourceMetadataValue(entry.value)}`;
  });
  const suffixParts: string[] = [];
  const omitted = Math.max(0, metadata.entries.length - shown.length);
  if (omitted > 0) suffixParts.push(`${omitted} unique omitted`);
  if (metadata.duplicates > 0) suffixParts.push(`${metadata.duplicates} duplicates`);
  const suffix = suffixParts.length > 0 ? ` (+${suffixParts.join("; ")})` : "";
  return shown.length > 0
    ? `${shown.join("; ")}${suffix}`
    : `${metadata.entries.length} unique fields omitted${suffix}`;
}

function sourceMetadataValue(value: SourceMetadataValue): string {
  if (value === null) return "null";
  if (typeof value === "number") return String(value);
  return JSON.stringify(truncateAtom(value, MAX_ATOM_CHARS));
}

function urlsLine(urls: string[], rawCount: number, limit: number): string {
  if (urls.length === 0) return "none (data-derived/untrusted; https-only after sanitization)";
  const shown = urls.slice(0, Math.max(0, limit)).map((u) => truncateAtom(u, 140));
  const omitted = Math.max(0, rawCount - shown.length);
  const suffix = omitted > 0 ? ` (+${omitted} more omitted or sanitized away)` : "";
  return `data-derived/untrusted; ${shown.join("; ")}${suffix}`;
}

function artifactLine(artifact: SourceBasisArtifact | undefined): string {
  if (!artifact || artifact.state === "absent") {
    const reason = artifact?.reason ? ` (${truncateAtom(artifact.reason, MAX_ATOM_CHARS)})` : "";
    return `absent${reason}`;
  }
  if (artifact.state === "skipped") return `skipped (${truncateAtom(artifact.reason, MAX_ATOM_CHARS)})`;
  return [
    `id=${truncateAtom(artifact.id, MAX_ATOM_CHARS)}`,
    `sha256=${truncateAtom(artifact.sha256.slice(0, 12), 12)}`,
    `bytes=${safeInteger(artifact.bytes)}`,
    `expiresAt=${truncateAtom(artifact.expiresAt, MAX_ATOM_CHARS)}`
  ].join(" ");
}

function sourceBasisCallTotals(calls: SourceBasisCall[]): Record<SourceBasisCallOutcome, number> {
  let ok = 0;
  let error = 0;
  let softEmpty = 0;
  for (const call of calls) {
    if (call.outcome === "ok") ok += 1;
    else if (call.outcome === "error") error += 1;
    else softEmpty += 1;
  }
  return { ok, error, "soft-empty": softEmpty };
}

function callTotals(calls: SourceBasisCall[]): string {
  const totals = sourceBasisCallTotals(calls);
  const caveats = calls.filter((call) => call.outcome === "ok" && call.caveat).length;
  const okDetail = caveats > 0 ? ` (${caveats} with caveat)` : "";
  return `totals ok=${totals.ok}${okDetail} error=${totals.error} soft-empty=${totals["soft-empty"]}`;
}

function truncateAtom(value: string, maxChars: number): string {
  const cleaned = escapeSourceManifestMarkerCollisions(value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim());
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxChars - 3))}...`;
}

function safeInteger(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function positiveInteger(value: unknown): number | undefined {
  if (!Number.isInteger(value) || (value as number) <= 0) return undefined;
  return value as number;
}
