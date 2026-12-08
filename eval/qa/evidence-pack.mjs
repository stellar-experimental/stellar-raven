const EVIDENCE_PACK_MAX_CHARS = 12000;
// p10 treats Lumenloop NG media records as A/V: a row's own `kind: "media"`, a kindless row with a
// `media` object or `match.passage.startOffset`, or a kindless row of a media-only documents_search
// script. It dates a NG recording only by its own `occurredAt`, never by Lumen Loop's `publishedAt`
// or a `date` that falls back to it, in clipped objects too. It keeps V1 A/V detection, so stored V1
// transcripts build the same evidence, plus the p9 entity lists, the p8 claim-word fallback, the p7
// claim-support spans, the audit-only omissions, the p6 A/V created_at exclusions, and the p5
// evidence boundaries.
// p11 strips the leading single-line truncation+artifact notice before JSON parsing, ignores
// escaped console headers, and scopes result-truncation markers strictly before the console block
// so clipped console logs cannot mark an untruncated result as truncated.
export const PACK_VERSION = "p11";
const MAX_CANONICAL_URLS = 8;
const MAX_CITED_SOURCE_TITLES = 24;
const MAX_CITED_SOURCE_FIELDS = 24;
const INITIAL_MAX_ITEMS = 18;
const INITIAL_MAX_FACTS = 28;
const INITIAL_MAX_CASE_SNIPPETS = 4;
const INITIAL_SUMMARY_CHARS = 520;
const MIN_SUMMARY_CHARS = 180;
const INITIAL_CLAIM_SNIPPET_CHARS = 520;
const MIN_CLAIM_SNIPPET_CHARS = 260;
const INITIAL_SUPPORT_SPAN_CHARS = 360;
const MID_SUPPORT_SPAN_CHARS = 200;
const MIN_SUPPORT_SPAN_CHARS = 120;
// Support units drop to this count before source items drop below 8, so roster answers keep records.
const SUPPORT_UNIT_ITEM_FLOOR = 28;
const SUPPORT_UNIT_FLOOR = 12;
const MAX_SUPPORT_OCCURRENCES_PER_ANCHOR = 24;
const MAX_ALTERNATE_SUPPORT_UNITS = 6;
const MAX_PHRASE_ANCHORS = 24;
const MAX_PHRASE_ANCHORS_PER_CLAIM = 3;
const PHRASE_ANCHOR_MIN_TOKENS = 4;
const MAX_FALLBACK_UNITS = 16;
const MAX_FALLBACK_UNITS_PER_CLAIM = 2;
const FALLBACK_MIN_CLAIM_WORDS = 3;
const FALLBACK_STOP_WORDS = new Set([
  "about", "after", "also", "been", "before", "being", "both", "could", "does", "each", "from",
  "have", "here", "into", "just", "like", "made", "make", "many", "more", "most", "much", "must",
  "only", "other", "over", "same", "should", "some", "such", "than", "that", "their", "them",
  "then", "there", "these", "they", "this", "those", "through", "under", "very", "were", "what",
  "when", "where", "which", "while", "will", "with", "would", "your"
]);
const LEADING_TRUNCATION_RE =
  /^\[TRUNCATED ~\d+ tok -> \d+; artifact=(?:[0-9a-f-]{36}|absent|skipped); see SOURCE BASIS at end\](?:\n|$)/;
const SOURCE_BASIS_RE = /\n--- SOURCE BASIS ---(?:\n|$)/;
// Host provenance sidecar on untruncated results (src/policy/source-basis.ts).
// It does not signal a loss boundary or set `truncated`, unlike SOURCE BASIS.
const SOURCE_METADATA_RE = /\n--- SOURCE METADATA ---(?:\n|$)/;
const LEGACY_TRUNCATION_RE = /\n--- TRUNCATED ---(?:\s|$)/;
const CONSOLE_HEADER_RE = /\n\n--- console \(\d+(?: lines)?\) ---(?:\n|$)/;

function stripAnsi(value) {
  return String(value ?? "").replace(/\u001b\[[0-9;]*m/g, "");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termMatchRegExp(term, flags = "gi") {
  const escaped = escapeRegExp(term);
  if (/^\d{4}-\d{2}-\d{2}$/.test(term)) {
    return new RegExp(
      `(?<![\\p{L}\\p{N},.])${escaped}(?=T\\d{2}:|[^\\p{L}\\p{N},.]|$)`,
      flags.includes("u") ? flags : `${flags}u`
    );
  }
  if (isNumericLikeClaimTerm(term)) {
    return new RegExp(`(?<![\\p{L}\\p{N},.])${escaped}(?![\\p{L}\\p{N},.])`, flags.includes("u") ? flags : `${flags}u`);
  }
  return new RegExp(escaped, flags);
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function cleanText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value, maxChars) {
  const text = cleanText(value);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(0, maxChars - 3))}...`;
}

function truncateAroundTerm(value, term, maxChars) {
  const text = cleanText(value);
  if (text.length <= maxChars) return text;
  const match = termMatchRegExp(term, "i").exec(text);
  if (!match) return truncate(text, maxChars);
  const room = Math.max(0, maxChars - 6);
  const before = Math.floor((room - match[0].length) / 2);
  const start = Math.max(0, match.index - Math.max(0, before));
  const end = Math.min(text.length, start + room);
  return `${start > 0 ? "..." : ""}${text.slice(start, end)}${end < text.length ? "..." : ""}`;
}

function sanitizeUrl(raw) {
  if (!raw) return "";
  try {
    let value = String(raw);
    value = value.replace(/[.,;:!?]+$/g, "");
    while (value.endsWith(")") && (value.match(/\)/g)?.length ?? 0) > (value.match(/\(/g)?.length ?? 0)) {
      value = value.slice(0, -1);
    }
    while (value.endsWith("]") && (value.match(/\]/g)?.length ?? 0) > (value.match(/\[/g)?.length ?? 0)) {
      value = value.slice(0, -1);
    }
    const url = new URL(value);
    if (url.protocol !== "https:") return "";
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

function sanitizeUrlsInText(value) {
  return String(value ?? "").replace(/https?:\/\/[^\s"'<>\\]+/g, (raw) => sanitizeUrl(raw) || "");
}

export function extractEvidenceTerms({ candidateAnswer = "", golden }) {
  const text = `${candidateAnswer}\n${golden?.answer ?? ""}\n${(golden?.keyFacts ?? []).join("\n")}\n${(golden?.avoid ?? []).join("\n")}\n${golden?.notes ?? ""}`;
  const terms = [];

  for (const match of text.matchAll(/`([^`\n]{3,80})`/g)) terms.push(match[1]);
  for (const match of text.matchAll(/\b[a-z]+[A-Z][A-Za-z0-9_]{2,}\b/g)) terms.push(match[0]);
  for (const match of text.matchAll(/\b[A-Z][A-Za-z0-9]+(?:[- ][A-Z0-9][A-Za-z0-9]+){0,5}\b/g)) {
    const term = cleanText(match[0]);
    if (
      term.length >= 4 &&
      !/^(The|This|That|When|Where|Which|What|With|Source|Sources|Grade|Golden|Question|Candidate|Answer)$/i.test(term)
    ) {
      terms.push(term);
    }
  }
  for (const match of text.matchAll(/\b(?:status|asOf|source|url|amount|round|date|version|limit|summary|title|rank|count|window)\b/gi)) {
    terms.push(match[0]);
  }
  for (const term of exactSupportTerms(text)) {
    terms.push(term);
    if (/^\$?\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:USD|USDC|XLM|EURC|%|[KMB]))?$/i.test(term)) {
      terms.push(term.replace(/[$,\s]/g, ""));
    }
  }

  return unique(terms)
    .sort((a, b) => b.length - a.length || a.localeCompare(b))
    .slice(0, 90);
}

function orderedUnique(values) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const cleaned = cleanText(value);
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function claimTermPriority(term) {
  if (/^\$\s?\d/i.test(term)) return 5;
  if (/%$/.test(term)) return 4;
  if (/\b(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/i.test(term)) return 4;
  if (/^\d/.test(term)) return 3;
  return 2;
}

function exactClaimTermPriority(term) {
  if (/^https:\/\//i.test(term)) return 7;
  if (/\b\d{4}-\d{2}-\d{2}/.test(term)) return 13;
  if (/\b(?:id\d{6,}|(?:[a-z][a-z0-9-]*\.){2,}[a-z0-9-]+)\b/i.test(term)) return 13;
  if (/\b[a-z]+[A-Z][A-Za-z0-9]+\b/.test(term)) return 12;
  if (/^\$?\s?\d/i.test(term)) return 11;
  if (/\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\b/.test(term)) return 10;
  return 8;
}

export const GENERIC_CANDIDATE_CLAIM_STOP_RE =
  /^(?:The|This|That|Source|Sources|Article|Articles|Event|Events|Most|Recent|Overall|Net|Question|Answer|Candidate|Golden)$/i;

function isNumericLikeClaimTerm(value) {
  return /^\$?\s?\d/i.test(value) || /\d/.test(value) && /(?:%|[KMB]\b|seconds?|minutes?|hours?|days?|weeks?|months?|years?)$/i.test(value);
}

function isIdentifierLikeClaimTerm(value) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) ||
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value) ||
    /^(?:[a-z][a-z0-9-]*\.){2,}[a-z0-9-]+$/i.test(value) ||
    /^[a-z]+[A-Z][A-Za-z0-9]+$/.test(value) ||
    /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/i.test(value)
  );
}

function isProperNounPhrase(value) {
  return /\b[A-Z][A-Za-z0-9]+(?:[- ][A-Z0-9][A-Za-z0-9]+)+\b/.test(value);
}

function literalCaseContext({ question = "", golden }) {
  return cleanText(
    `${question}\n${golden?.answer ?? ""}\n${(golden?.keyFacts ?? []).join("\n")}\n${(golden?.avoid ?? []).join("\n")}`
  );
}

function appearsLiterallyInQuestionOrGoldenEntity(term, contextText) {
  if (!isProperNounPhrase(term)) return false;
  return contextText.includes(term);
}

function extractCandidateClaimTerms({ candidateAnswer = "", question = "", golden } = {}) {
  const text = String(candidateAnswer ?? "");
  const contextText = literalCaseContext({ question, golden });
  const found = [];
  for (const value of exactSupportTerms(text)) {
    found.push({
      value,
      index: text.toLowerCase().indexOf(value.toLowerCase()),
      priority: exactClaimTermPriority(value),
      exact: true
    });
  }
  const addMatches = (regex) => {
    for (const match of text.matchAll(regex)) {
      const value = match[0];
      found.push({ value, index: match.index ?? 0, priority: claimTermPriority(value) });
    }
  };

  addMatches(/\$\s?\d[\d,]*(?:\.\d+)?\s?(?:[KMB])?\b/gi);
  addMatches(/\b\d+(?:\.\d+)?%\b/g);
  addMatches(/\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|sixty|ninety|\d+(?:\.\d+)?)\s*[- ]\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b/gi);
  addMatches(/\b\d{2,}[\d,]*(?:\.\d+)?\s?(?:[KMB])?\b/g);
  addMatches(/\b[A-Z][A-Za-z0-9]+(?:[- ][A-Z0-9][A-Za-z0-9]+){0,6}\b/g);

  return orderedUnique(
    found
      .filter((term) => {
        const value = cleanText(term.value);
        if (value.length < 2 || value.length > 90) return false;
        if (/^(?:19|20)\d{2}$/.test(value)) return false;
        if (/^0\d/.test(value)) return false;
        if (/^\d[\d,]*(?:\.\d+)?\s?(?:[KMB])?$/i.test(value)) {
          const numeric = Number(value.replace(/,/g, "").replace(/[KMB]$/i, ""));
          if (Number.isFinite(numeric) && numeric < 100 && !/[KMB]$/i.test(value) && !term.exact) return false;
        }
        if (GENERIC_CANDIDATE_CLAIM_STOP_RE.test(value)) return false;
        return !appearsLiterallyInQuestionOrGoldenEntity(value, contextText);
      })
      .sort((a, b) => b.priority - a.priority || a.index - b.index || a.value.localeCompare(b.value))
      .map((term) => term.value)
  ).slice(0, 160);
}

function extractCaseEvidenceTerms({ candidateAnswer = "", question = "", golden } = {}) {
  const caseText = literalCaseContext({ question, golden });
  const candidateText = cleanText(candidateAnswer).toLowerCase();
  const found = [];
  const add = (value, index, basePriority) => {
    const cleaned = cleanText(value);
    if (cleaned.length < 3 || cleaned.length > 90) return;
    if (candidateText.includes(cleaned.toLowerCase())) return;
    if (GENERIC_CANDIDATE_CLAIM_STOP_RE.test(cleaned)) return;
    const occurrences = caseText.match(termMatchRegExp(cleaned, "gi"))?.length ?? 1;
    found.push({ value: cleaned, index, priority: basePriority + Math.min(4, occurrences) });
  };
  for (const value of exactSupportTerms(caseText)) {
    add(value, caseText.toLowerCase().indexOf(value.toLowerCase()), 10);
  }
  for (const match of caseText.matchAll(/\b[A-Z][A-Za-z0-9]+(?:[- ][A-Z0-9][A-Za-z0-9]+){0,6}\b/g)) {
    add(match[0], match.index ?? 0, 4);
  }
  return orderedUnique(
    found
      .sort((a, b) => b.priority - a.priority || a.index - b.index || a.value.localeCompare(b.value))
      .map((term) => term.value)
  ).slice(0, 40);
}

function shouldIncludeTranscriptEvidence(tags = {}) {
  return tags.freshness !== "stable";
}

function splitExecuteResult(result) {
  const text = stripAnsi(result);
  const leadingMatch = LEADING_TRUNCATION_RE.exec(text);
  const bodyStart = leadingMatch ? leadingMatch[0].length : 0;
  const matchIndex = (re, haystack) => {
    const match = re.exec(haystack);
    return match ? match.index : -1;
  };
  const consoleAt = matchIndex(CONSOLE_HEADER_RE, text);
  // Result-boundary markers only live before the console block; a clipped
  // console log carries its own `--- TRUNCATED --- console output was ...`
  // footer and must not mark an untruncated result body as truncated.
  const beforeConsole = consoleAt >= 0 ? text.slice(0, consoleAt) : text;
  const sourceBasisAt = matchIndex(SOURCE_BASIS_RE, beforeConsole);
  const sourceMetadataAt = matchIndex(SOURCE_METADATA_RE, beforeConsole);
  const legacyTruncationAt = matchIndex(LEGACY_TRUNCATION_RE, beforeConsole);
  const bodyEnd = [sourceBasisAt, sourceMetadataAt, legacyTruncationAt, consoleAt]
    .filter((index) => index >= bodyStart)
    .reduce((earliest, index) => Math.min(earliest, index), text.length);
  const sectionEnd = (start) => {
    if (start < 0) return -1;
    const nextSectionAt = beforeConsole.indexOf("\n\n--- ", start + 2);
    const candidates = [nextSectionAt, consoleAt].filter((index) => index > start);
    return candidates.length ? Math.min(...candidates) : beforeConsole.length;
  };
  return {
    body: text.slice(bodyStart, bodyEnd),
    sourceBasis:
      sourceBasisAt >= 0 ? text.slice(sourceBasisAt + 1, sectionEnd(sourceBasisAt)) : "",
    sourceMetadata:
      sourceMetadataAt >= 0 ? text.slice(sourceMetadataAt + 1, sectionEnd(sourceMetadataAt)) : "",
    legacyTruncation:
      legacyTruncationAt >= 0 ? text.slice(legacyTruncationAt + 1, sectionEnd(legacyTruncationAt)) : "",
    truncated: leadingMatch !== null || sourceBasisAt >= 0 || legacyTruncationAt >= 0
  };
}

function executeEntries(transcript) {
  return (Array.isArray(transcript) ? transcript : []).filter(
    (entry) =>
      (String(entry.tool ?? "").endsWith("execute") ||
        /^mcp__.+__(?:lumenloop|scout|stellarDocs|stellarOrg)_/.test(String(entry.tool ?? ""))) &&
      typeof entry.result === "string"
  );
}

function tryParseJsonPrefix(result) {
  const jsonText = splitExecuteResult(result).body;
  try {
    return JSON.parse(jsonText);
  } catch {
    return null;
  }
}

function sourceTitle(value) {
  return cleanText(value?.title ?? value?.name ?? value?.fullName ?? value?.label ?? value?.slug ?? "");
}

const AV_COLLECTION_VALUES = new Set(["av", "videos"]);

function isSupportedAvCollection(value) {
  return AV_COLLECTION_VALUES.has(cleanText(value).toLowerCase());
}

function isSupportedAvPath(path) {
  return String(path ?? "")
    .split(/[.\[\]]+/)
    .some((segment) => isSupportedAvCollection(segment));
}

function activeSupportedAvContainer(text, index) {
  const containers = [];
  let lastString = "";
  let pendingKey = "";
  let inString = false;
  let escaped = false;
  let stringStart = -1;
  for (let at = 0; at < index; at += 1) {
    const ch = text[at];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') {
        lastString = text.slice(stringStart + 1, at);
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      stringStart = at;
    } else if (ch === ":") {
      pendingKey = lastString;
    } else if (ch === "[" || ch === "{") {
      containers.push(pendingKey);
      pendingKey = "";
    } else if (ch === "]" || ch === "}") {
      containers.pop();
    } else if (ch === ",") {
      pendingKey = "";
    }
  }
  return [...containers].reverse().find((key) => isSupportedAvCollection(key)) ?? "";
}

// NG documents_search input that asks for recordings only: `kinds: ["media"]`. documents_get takes
// no `kinds`, so it never scopes an entry to media.
const NG_MEDIA_ONLY_INPUT = /["']?\bkinds["']?\s*:\s*\[\s*["']media["']\s*\]/;
// A Lumenloop NG recording, by its own row or by a media-only search entry. Truthy like the V1 A/V
// class, so every A/V rule applies, plus the NG publication-date rules in omitsAvDateField.
const NG_MEDIA = "ng-media";
const V1_AV = "av";
const SERVICE_CALL_RE = /\b(lumenloop|scout|stellarDocs|stellarOrg|skills)\.([A-Za-z_]\w*)\s*\(/g;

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

/**
 * An execute script whose every service call is `lumenloop.documents_search` with literal media-only
 * `kinds`. Each invocation counts, so a second search for other kinds, or any other service call,
 * leaves the entry unscoped and its rows are classified by their own fields.
 */
function isNgMediaOnlyScript(code) {
  const calls = [...code.matchAll(SERVICE_CALL_RE)];
  return calls.length > 0 && calls.every((call) =>
    call[1] === "lumenloop" &&
    call[2] === "documents_search" &&
    NG_MEDIA_ONLY_INPUT.test(callArgumentsAt(code, call.index + call[0].length - 1) ?? "")
  );
}

/** The entry's A/V scope: false, V1_AV for a V1 A/V call, or NG_MEDIA for a NG media-only search. */
function entryIsAv(entry) {
  const tool = String(entry.tool ?? "");
  if (/__lumenloop_find_av_passages$/.test(tool)) return V1_AV;
  const rawInput = String(entry.input ?? "");
  if (/__lumenloop_documents_search$/.test(tool) && NG_MEDIA_ONLY_INPUT.test(rawInput)) return NG_MEDIA;
  let input = rawInput;
  try {
    const parsed = JSON.parse(rawInput);
    if (typeof parsed?.code === "string") input = parsed.code;
  } catch {
    // Direct test fixtures can carry JavaScript instead of a recorded tool input.
  }
  const operations = [...new Set([...input.matchAll(/\blumenloop\.([a-z_]+)/g)].map((match) => match[1]))];
  if (operations.length !== 1) return false;
  if (operations[0] === "find_av_passages") return V1_AV;
  if (operations[0] === "documents_search") return isNgMediaOnlyScript(input) ? NG_MEDIA : false;
  return ["list_documents", "search_documents", "get_document"].includes(operations[0]) &&
    /collection\s*:\s*["'](?:av|videos)["']/i.test(input)
    ? V1_AV
    : false;
}

function explicitKind(value) {
  return typeof value?.kind === "string" ? cleanText(value.kind).toLowerCase() : "";
}

/**
 * A Lumenloop NG recording: its own `kind: "media"`, or, with no `kind`, a `media` object or a
 * transcript passage match (`match.passage.startOffset`). An explicit other `kind` wins.
 */
function isNgMediaRecord(value) {
  const kind = explicitKind(value);
  if (kind) return kind === "media";
  return (value?.media !== null && typeof value?.media === "object" && !Array.isArray(value.media)) ||
    Number.isInteger(value?.match?.passage?.startOffset);
}

/** False, V1_AV, or NG_MEDIA. A row's own explicit `kind` outranks a media-only entry scope. */
function avSourceKind(value, path, entryAv = false) {
  if (isNgMediaRecord(value)) return NG_MEDIA;
  const entryScope = entryAv === NG_MEDIA && explicitKind(value) ? false : entryAv;
  if (entryScope === NG_MEDIA) return NG_MEDIA;
  return entryScope ||
    isSupportedAvCollection(value?.collection) ||
    isSupportedAvCollection(value?.type) ||
    isSupportedAvCollection(value?.kind) ||
    isSupportedAvPath(path) ||
    "start_offset" in value
    ? V1_AV
    : false;
}

function sameDate(date, occurredAt) {
  const left = typeof date === "string" ? cleanText(date) : "";
  const right = typeof occurredAt === "string" ? cleanText(occurredAt) : "";
  if (!left || !right) return false;
  if (left === right || (/^\d{4}-\d{2}-\d{2}$/.test(left) && right.startsWith(left))) return true;
  const leftTime = Date.parse(left);
  return Number.isFinite(leftTime) && leftTime === Date.parse(right);
}

function omitsAvDateField(value, key, avKind) {
  if (!avKind) return false;
  if (key === "created_at" || key === "dateField" || (key === "date" && value?.dateField === "created_at")) {
    return true;
  }
  // Lumen Loop's `publishedAt` on a recording is when it listed the record, never the recording's
  // date, and `date` falls back to it (ll-019). Keep `date` only when it is the row's own occurredAt.
  if (avKind === NG_MEDIA) {
    return key === "publishedAt" || (key === "date" && !sameDate(value?.date, value?.occurredAt));
  }
  // A NG document carries `occurredAt` (its own date). Its `publishedAt` is when Lumen Loop published
  // the record, and its `date` falls back to that publication when `occurredAt` is null (ll-019).
  if (value && typeof value === "object" && "occurredAt" in value) {
    return key === "publishedAt" || (key === "date" && value.occurredAt == null);
  }
  return false;
}

function sourceDate(value, path, entryAv) {
  const avSource = avSourceKind(value, path, entryAv);
  const kept = (key) => (omitsAvDateField(value, key, avSource) ? undefined : value?.[key]);
  return cleanText(
    value?.occurredAt ??
      kept("date") ??
      value?.publishing_date ??
      kept("publishedAt") ??
      (avSource ? undefined : value?.created_at) ??
      value?.updated_at ??
      value?.lastCommitAt ??
      value?.checkedAt ??
      value?.asOf ??
      ""
  );
}

function sourceSummary(value) {
  return cleanText(
    value?.summary ??
      value?.description ??
      value?.excerpt ??
      value?.snippet ??
      value?.contentSummary ??
      value?.text ??
      ""
  );
}

function maybeSourceItem(value, path, entryIndex, entryAv) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const title = sourceTitle(value);
  const url = sanitizeUrl(value.url ?? value.sourceUrl ?? value.source ?? value.href);
  const alternateUrls = unique(
    [value.sourceUrl, value.href, value.externalUrl, value.githubUrl, value.demoUrl, value.videoUrl]
      .map(sanitizeUrl)
      .filter((candidate) => candidate && candidate !== url)
  );
  const summary = sourceSummary(value);
  const avSource = avSourceKind(value, path, entryAv);
  const date = sourceDate(value, path, entryAv);
  if (!title && !url && !summary) return null;
  if (!title && summary.length < 24) return null;
  return {
    title,
    url,
    alternateUrls,
    date,
    summary,
    type: cleanText(value.type ?? value.kind ?? value.domain ?? value.channel ?? ""),
    fields: scalarFactsForObject(value, avSource),
    path,
    entryIndex
  };
}

function scalarFactsForObject(value, avSource = false) {
  const skip = new Set([
    "title",
    "name",
    "fullName",
    "label",
    "slug",
    "url",
    "sourceUrl",
    "source",
    "href",
    "externalUrl",
    "githubUrl",
    "demoUrl",
    "videoUrl",
    "summary",
    "description",
    "excerpt",
    "snippet",
    "contentSummary",
    "text"
  ]);
  const facts = [];
  for (const [key, raw] of Object.entries(value)) {
    if (omitsAvDateField(value, key, avSource)) continue;
    if (skip.has(key) || raw === null || raw === undefined || typeof raw === "object") continue;
    const rendered = cleanText(raw);
    if (!rendered || rendered.length > 100) continue;
    facts.push({ key, value: rendered, priority: scalarFieldPriority(key) });
  }
  return facts
    .sort((a, b) => b.priority - a.priority || a.key.localeCompare(b.key))
    .slice(0, 8)
    .map((fact) => `${fact.key}=${JSON.stringify(fact.value)}`);
}

function scalarFieldPriority(key) {
  return /rank|placement|winner|count|date|status|round|amount|total|source|award|prize/i.test(key) ? 2 : 1;
}

function walkSourceItems(value, path, entryIndex, out, entryAv) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkSourceItems(item, `${path}[${index}]`, entryIndex, out, entryAv));
    return;
  }
  const item = maybeSourceItem(value, path, entryIndex, entryAv);
  if (item) out.push(item);
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === "object") walkSourceItems(child, path ? `${path}.${key}` : key, entryIndex, out, entryAv);
  }
}

function scanBalancedObjectAt(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return "";
}

function scanSourceItemsFromText(result, entryIndex, entryAv) {
  const text = splitExecuteResult(result).body;
  const out = [];
  const seenStarts = new Set();
  for (const marker of ["\"title\"", "\"name\"", "\"fullName\""]) {
    let index = 0;
    while ((index = text.indexOf(marker, index)) >= 0) {
      const start = text.lastIndexOf("{", index);
      index += marker.length;
      if (start < 0 || seenStarts.has(start)) continue;
      seenStarts.add(start);
      const objectText = scanBalancedObjectAt(text, start);
      if (!objectText) continue;
      try {
        const parsed = JSON.parse(objectText);
        const activeContainer = activeSupportedAvContainer(text, start);
        const path = activeContainer ? `visible-json-fragment.${activeContainer}` : "visible-json-fragment";
        const item = maybeSourceItem(parsed, path, entryIndex, entryAv);
        if (item) out.push(item);
      } catch {
        // Ignore partial/truncated fragments.
      }
    }
  }
  return out;
}

function dedupeItems(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = `${item.url || item.title}|${item.date}|${item.summary.slice(0, 80)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function termHits(text, terms) {
  const haystack = text.toLowerCase();
  const hits = [];
  for (const term of terms) {
    if (term.length < 3 && !isNumericLikeClaimTerm(term)) continue;
    if (
      isNumericLikeClaimTerm(term)
        ? containsExactSupport(text, term)
        : haystack.includes(term.toLowerCase())
    ) hits.push(term);
  }
  return unique(hits);
}

function sourceItemText(item) {
  return cleanText(
    `${item.title} ${item.date} ${item.url} ${item.alternateUrls.join(" ")} ${item.type} ${item.fields.join(" ")} ${item.summary}`
  );
}

function enclosingObjectStartAt(text, index) {
  const objects = [];
  let inString = false;
  let escaped = false;
  for (let at = 0; at < index; at += 1) {
    const ch = text[at];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") objects.push(at);
    else if (ch === "}") objects.pop();
  }
  return objects.at(-1) ?? -1;
}

function objectAt(text, index) {
  const start = enclosingObjectStartAt(text, index);
  if (start < 0) return null;
  const objectText = scanBalancedObjectAt(text, start);
  if (!objectText) return null;
  try {
    const value = JSON.parse(objectText);
    return { start, end: start + objectText.length, value };
  } catch {
    return null;
  }
}

/** The text of the complete JSON value at `start`, or "" when it is cut off or not a value. */
function jsonValueTextAt(text, start) {
  const ch = text[start];
  if (ch === "{" || ch === "[") {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let at = start; at < text.length; at += 1) {
      const next = text[at];
      if (inString) {
        if (escaped) escaped = false;
        else if (next === "\\") escaped = true;
        else if (next === '"') inString = false;
        continue;
      }
      if (next === '"') inString = true;
      else if (next === "{" || next === "[") depth += 1;
      else if (next === "}" || next === "]") {
        depth -= 1;
        if (depth === 0) return text.slice(start, at + 1);
      }
    }
    return "";
  }
  const scalarRe = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?=\s*[,}\]])|(?:true|false|null)(?=\s*[,}\]])/y;
  scalarRe.lastIndex = start;
  return scalarRe.exec(text)?.[0] ?? "";
}

/**
 * The members of the clipped object enclosing `index` that are complete before the cut. A clipped
 * body loses the closing brace that objectAt needs, and a recording's date rules still apply.
 */
function clippedObjectAt(text, index) {
  const start = enclosingObjectStartAt(text, index);
  if (start < 0 || scanBalancedObjectAt(text, start)) return null;
  const value = {};
  const memberRe = /\s*("(?:\\.|[^"\\])*")\s*:\s*/y;
  const separatorRe = /\s*,/y;
  let at = start + 1;
  while (at < text.length) {
    memberRe.lastIndex = at;
    const member = memberRe.exec(text);
    if (!member) break;
    const raw = jsonValueTextAt(text, memberRe.lastIndex);
    if (!raw) break;
    value[parseJsonText(member[1])] = parseJsonText(raw);
    separatorRe.lastIndex = memberRe.lastIndex + raw.length;
    if (!separatorRe.exec(text)) break;
    at = separatorRe.lastIndex;
  }
  return { start, end: text.length, value, clipped: true };
}

function avObjectAt(text, index, entryAv) {
  const object = objectAt(text, index) ?? clippedObjectAt(text, index);
  if (!object) return null;
  const path = activeSupportedAvContainer(text, object.start);
  const avKind = avSourceKind(object.value, path, entryAv || Boolean(path));
  // A clipped object is classified only as a NG recording, so stored V1 transcripts read as before.
  if (!avKind || (object.clipped && avKind !== NG_MEDIA)) return null;
  return { ...object, avKind };
}

function dateKeyAt(text, index, object) {
  return (
    text.slice(object.start, index).match(/"([^"]+)"\s*:\s*"[^"]*$/)?.[1] ??
    text.slice(index, object.end).match(/^"([^"]+)"\s*:/)?.[1]
  );
}

function classifiedAvDateFieldAt(text, index, entryAv) {
  const object = avObjectAt(text, index, entryAv);
  if (!object) return false;
  const key = dateKeyAt(text, index, object);
  return omitsAvDateField(object.value, key, object.avKind);
}

function classifiedAvDateFieldsInRange(text, start, end, entryAv) {
  const fields = [];
  // A value cut off by the end of a clipped body still counts as that date field.
  const dateFieldRe = /"(?:created_at|date|publishedAt)"\s*:\s*"(?:\\.|[^"\\])*(?:"|$)/g;
  let match;
  while ((match = dateFieldRe.exec(text)) && match.index < end) {
    const fieldEnd = match.index + match[0].length;
    if (fieldEnd <= start || !classifiedAvDateFieldAt(text, match.index, entryAv)) continue;
    const valueStart = match.index + match[0].indexOf('"', match[0].indexOf(":")) + 1;
    const closed = fieldEnd - 1 >= valueStart && text[fieldEnd - 1] === '"';
    fields.push({ start: match.index, end: fieldEnd, valueStart, valueEnd: closed ? fieldEnd - 1 : fieldEnd });
  }
  return fields;
}

function snippetWithClassifiedAvDatesOmitted(text, start, end, entryAv) {
  const fields = classifiedAvDateFieldsInRange(text, start, end, entryAv);
  let snippet = text.slice(start, end);
  for (const field of [...fields].reverse()) {
    let removeStart = Math.max(field.start, start) - start;
    let removeEnd = Math.min(field.end, end) - start;
    while (/\s/.test(snippet[removeEnd] ?? "")) removeEnd += 1;
    if (snippet[removeEnd] === ",") {
      removeEnd += 1;
      while (/\s/.test(snippet[removeEnd] ?? "")) removeEnd += 1;
    } else {
      let before = removeStart - 1;
      while (before >= 0 && /\s/.test(snippet[before])) before -= 1;
      if (snippet[before] === ",") removeStart = before;
    }
    snippet = `${snippet.slice(0, removeStart)}${snippet.slice(removeEnd)}`;
  }
  const prefix = start > 0 ? "..." : "";
  const suffix = end < text.length ? "..." : "";
  return cleanText(sanitizeUrlsInText(`${prefix}${snippet}${suffix}`));
}

function isClassifiedAvDateValueMatch(fields, matchStart, matchEnd) {
  return fields.some((field) => field.valueStart <= matchStart && matchEnd <= field.valueEnd);
}

function collectClaimSnippets(entries, claimTerms) {
  const snippets = [];
  const seen = new Set();
  const seenRangesByEntry = new Map();
  for (const [termIndex, term] of claimTerms.entries()) {
    const re = termMatchRegExp(term, "gi");
    for (const [entryIndex, entry] of entries.entries()) {
      const text = splitExecuteResult(entry.result).body;
      const entryAv = entryIsAv(entry);
      let match;
      let perTermEntryMatches = 0;
      while ((match = re.exec(text))) {
        const start = Math.max(0, match.index - 360);
        const end = Math.min(text.length, match.index + match[0].length + 360);
        const dateFields = classifiedAvDateFieldsInRange(text, start, end, entryAv);
        if (isClassifiedAvDateValueMatch(dateFields, match.index, match.index + match[0].length)) continue;
        const ranges = seenRangesByEntry.get(entryIndex) ?? [];
        if (ranges.some((range) => Math.max(start, range.start) < Math.min(end, range.end))) {
          perTermEntryMatches += 1;
          if (perTermEntryMatches >= 2) break;
          continue;
        }
        const snippet = snippetWithClassifiedAvDatesOmitted(text, start, end, entryAv);
        const key = snippet.slice(0, 220).toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          ranges.push({ start, end });
          seenRangesByEntry.set(entryIndex, ranges);
          snippets.push({
            term,
            termIndex,
            entryIndex,
            matchIndex: match.index,
            tool: cleanText(entry.tool ?? `entry#${entryIndex + 1}`),
            resultChars: entry.resultChars ?? text.length,
            snippet
          });
        }
        perTermEntryMatches += 1;
        if (perTermEntryMatches >= 2) break;
      }
    }
  }
  return snippets.sort(
    (a, b) =>
      a.termIndex - b.termIndex ||
      a.entryIndex - b.entryIndex ||
      a.matchIndex - b.matchIndex ||
      a.term.localeCompare(b.term)
  );
}

function selectClaimSnippetsForCoverage(snippets, terms, limit) {
  const remaining = snippets.map((snippet, index) => ({
    ...snippet,
    index,
    hits: termHits(snippet.snippet, terms)
  }));
  const covered = new Set();
  const selected = [];
  while (selected.length < limit && remaining.length) {
    remaining.sort((a, b) => {
      const aGain = a.hits.filter((term) => !covered.has(term.toLowerCase())).length;
      const bGain = b.hits.filter((term) => !covered.has(term.toLowerCase())).length;
      return bGain - aGain || b.hits.length - a.hits.length || a.index - b.index;
    });
    const next = remaining.shift();
    selected.push(next);
    next.hits.forEach((term) => covered.add(term.toLowerCase()));
  }
  return selected;
}

function scoreItem(item, terms) {
  const titleHits = termHits(item.title, terms);
  const summaryHits = termHits(item.summary, terms);
  const metaHits = termHits(`${item.date} ${item.url} ${item.type}`, terms);
  return titleHits.length * 6 + summaryHits.length * 4 + metaHits.length + Math.min(2, Math.floor(item.summary.length / 240));
}

function rankedItems(items, terms) {
  return items
    .map((item, originalIndex) => ({
      ...item,
      originalIndex,
      score: scoreItem(item, terms),
      hits: termHits(`${item.title} ${item.summary} ${item.date} ${item.url}`, terms).slice(0, 8)
    }))
    .sort((a, b) => b.score - a.score || a.entryIndex - b.entryIndex || a.originalIndex - b.originalIndex);
}

function prioritizeItemsForCandidateExactTerms(items, candidateAnswer) {
  const answer = String(candidateAnswer ?? "");
  const exactTerms = exactSupportTerms(answer);
  const supportCounts = new Map(
    exactTerms.map((term) => [
      term,
      items.filter((item) => containsExactSupport(sourceItemText(item), term)).length
    ])
  );
  const byCoverage = items
    .map((item, index) => {
      const supported = exactTerms.filter((term) => containsExactSupport(sourceItemText(item), term));
      const answerIndex = supported.reduce((earliest, term) => {
        const index = answer.toLowerCase().indexOf(term.toLowerCase());
        return index < 0 ? earliest : Math.min(earliest, index);
      }, Number.POSITIVE_INFINITY);
      return {
        item,
        index,
        coverage: supported.reduce(
          (score, term) => score + exactClaimTermPriority(term) / Math.max(1, supportCounts.get(term)),
          0
        ),
        answerIndex
      };
    })
    .sort(
      (a, b) =>
        b.coverage - a.coverage ||
        a.answerIndex - b.answerIndex ||
        a.index - b.index
    )
    .map(({ item }) => item);
  const byUrlOrder = [];
  const seenUrlItems = new Set();
  for (const url of exactTerms.filter((term) => /^https:\/\//i.test(term))) {
    const item = items.find((candidate) => containsExactSupport(candidate.url, url));
    if (!item || seenUrlItems.has(item)) continue;
    seenUrlItems.add(item);
    byUrlOrder.push(item);
  }
  const prioritized = [];
  const seen = new Set();
  const add = (item) => {
    if (!item || seen.has(item)) return;
    seen.add(item);
    prioritized.push(item);
  };
  for (let index = 0; index < Math.max(byCoverage.length, byUrlOrder.length); index += 1) {
    add(byCoverage[index]);
    add(byUrlOrder[index]);
  }
  return prioritized;
}

function collectSourceItems(entries) {
  const items = [];
  entries.forEach((entry, entryIndex) => {
    const parsed = tryParseJsonPrefix(entry.result);
    const entryAv = entryIsAv(entry);
    if (parsed) walkSourceItems(parsed, "", entryIndex, items, entryAv);
    for (const item of scanSourceItemsFromText(entry.result, entryIndex, entryAv)) items.push(item);
  });
  return dedupeItems(items);
}

function collectRelevantFactsFromParsed(value, terms, path = "", out = [], entryAv = false) {
  if (!value || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectRelevantFactsFromParsed(item, terms, `${path}[${index}]`, out, entryAv));
    return out;
  }
  const avSource = avSourceKind(value, path, entryAv);
  for (const [key, raw] of Object.entries(value)) {
    const nextPath = path ? `${path}.${key}` : key;
    if (raw && typeof raw === "object") {
      collectRelevantFactsFromParsed(raw, terms, nextPath, out, entryAv);
      continue;
    }
    if (raw === undefined) continue;
    if (omitsAvDateField(value, key, avSource)) continue;
    for (const fact of factValuesFromText(nextPath, raw, terms)) {
      if (!fact.value || fact.value.length > 120) continue;
      const score = termHits(`${fact.path} ${fact.value}`, terms).length +
        (scalarFieldPriority(fact.path) > 1 ? 1 : 0);
      if (score > 0) out.push({ ...fact, score });
    }
  }
  return out;
}

function factValuesFromText(key, raw, terms) {
  const values = [];
  const rendered = cleanText(raw);
  if (/^https?:\/\//i.test(rendered)) {
    const sanitized = sanitizeUrl(rendered);
    if (sanitized) values.push({ path: key, value: sanitized });
    for (const term of termHits(rendered, terms)) {
      if (!sanitized.toLowerCase().includes(term.toLowerCase())) {
        values.push({ path: `${key}.matchedIdentifier`, value: term });
      }
    }
    return values;
  }
  values.push({ path: key, value: rendered });
  return values;
}

function collectRelevantFactsFromText(result, terms, entryAv) {
  const body = splitExecuteResult(result).body;
  const facts = [];
  const scalarRe = /"((?:\\.|[^"\\]){1,90})"\s*:\s*("(?:\\.|[^"\\]){0,400}"|-?\d+(?:\.\d+)?|true|false|null)/g;
  for (const match of body.matchAll(scalarRe)) {
    let raw;
    try {
      raw = match[2].startsWith('"') ? JSON.parse(match[2]) : match[2];
    } catch {
      continue;
    }
    const avObject = avObjectAt(body, match.index ?? 0, entryAv);
    if (omitsAvDateField(avObject?.value, match[1], avObject?.avKind)) continue;
    for (const fact of factValuesFromText(match[1], raw, terms)) {
      if (!fact.value || fact.value.length > 200) continue;
      const hits = termHits(`${fact.path} ${fact.value}`, terms).length;
      const priority = scalarFieldPriority(fact.path);
      if (hits > 0 || priority > 1) facts.push({ ...fact, score: hits * 3 + priority });
    }
  }

  const scalarArrayRe = /"((?:\\.|[^"\\]){1,90})"\s*:\s*(\[(?:\s*(?:"(?:\\.|[^"\\]){0,120}"|-?\d+(?:\.\d+)?|true|false|null)\s*,?){1,24}\])/g;
  for (const match of body.matchAll(scalarArrayRe)) {
    let values;
    try {
      values = JSON.parse(match[2]);
    } catch {
      continue;
    }
    values.forEach((raw, index) => {
      for (const fact of factValuesFromText(`${match[1]}[${index}]`, raw, terms)) {
        const hits = termHits(`${fact.path} ${fact.value}`, terms).length;
        const priority = scalarFieldPriority(fact.path);
        if (hits > 0 || priority > 1) facts.push({ ...fact, score: hits * 3 + priority });
      }
    });
  }
  return facts;
}

function collectRelevantFacts(entries, terms) {
  const facts = [];
  entries.forEach((entry, entryIndex) => {
    const parsed = tryParseJsonPrefix(entry.result);
    const entryAv = entryIsAv(entry);
    if (parsed) {
      for (const fact of collectRelevantFactsFromParsed(parsed, terms, "", [], entryAv)) facts.push({ ...fact, entryIndex });
    }
    for (const fact of collectRelevantFactsFromText(entry.result, terms, entryAv)) facts.push({ ...fact, entryIndex });
  });
  const seen = new Set();
  return facts
    .sort((a, b) => b.score - a.score || a.entryIndex - b.entryIndex || a.path.localeCompare(b.path))
    .filter((fact) => {
      const key = `${fact.path}=${fact.value}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function collectVerbatimClaimFacts(entries, terms) {
  const facts = [];
  for (const term of terms) {
    let entryIndex = -1;
    let value = term;
    for (const [candidateEntryIndex, entry] of entries.entries()) {
      const body = splitExecuteResult(entry.result).body;
      const match = termMatchRegExp(term, "i").exec(body);
      if (!match) continue;
      entryIndex = candidateEntryIndex;
      value = `${match[0]}${body.slice(match.index + match[0].length).match(/^[.!?]/)?.[0] ?? ""}`;
      break;
    }
    if (entryIndex < 0) continue;
    facts.push({
      path: `candidateClaim[${entryIndex + 1}]`,
      value,
      score: 100,
      entryIndex
    });
  }
  return facts;
}

function prioritizeFactsForExactTerms(facts, candidateAnswer) {
  const answer = String(candidateAnswer ?? "");
  const exactTerms = exactSupportTerms(answer)
    .map((term) => ({
      term,
      priority: exactClaimTermPriority(term),
      index: answer.toLowerCase().indexOf(term.toLowerCase())
    }))
    .sort((a, b) => b.priority - a.priority || a.index - b.index || a.term.localeCompare(b.term));
  const selected = [];
  const used = new Set();
  for (const { term } of exactTerms) {
    const index = facts.findIndex(
      (fact, factIndex) =>
        !used.has(factIndex) && containsExactSupport(`${fact.path}=${fact.value}`, term)
    );
    if (index < 0) continue;
    used.add(index);
    selected.push(facts[index]);
  }
  return [...selected, ...facts.filter((_, index) => !used.has(index))];
}

function protocolVersionClaimTerms(text) {
  const input = String(text ?? "");
  const terms = [];
  // Consume each whole name once. Repeated hyphens must not create overlapping
  // ways to partition the name when the version is absent.
  const names = /\b[A-Z][A-Za-z0-9.-]*/g;
  let name;
  while ((name = names.exec(input)) !== null) {
    if (!/-[A-Z]/.test(name[0])) continue;
    const version = /^\s+\d+(?:\.\d+)+\b/.exec(input.slice(names.lastIndex));
    if (!version) continue;
    terms.push(name[0] + version[0]);
    names.lastIndex += version[0].length;
  }
  return orderedUnique(terms);
}

function verbatimClaimTerms(text) {
  const input = String(text ?? "");
  const terms = [];
  const add = (value) => {
    const cleaned = cleanText(value);
    if (cleaned.length >= 2 && cleaned.length <= 180) terms.push(cleaned);
  };
  for (const match of input.matchAll(/["“]([^"”\n]{3,600})["”]/g)) {
    for (const sentence of match[1].split(/(?<=[.!?])\s+/)) {
      if (cleanText(sentence).split(" ").length >= 3 && cleanText(sentence).length <= 90) {
        add(sentence);
      }
    }
  }
  for (const term of protocolVersionClaimTerms(input)) add(term);
  return orderedUnique(terms);
}

const PROSE_SUPPORT_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by", "for",
  "from", "has", "have", "in", "is", "it", "its", "of", "on", "or", "that", "the",
  "their", "this", "through", "to", "was", "were", "with"
]);

function proseSupportTokens(value, { contentOnly = false } = {}) {
  const tokens = String(value ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return contentOnly ? tokens.filter((token) => !PROSE_SUPPORT_STOP_WORDS.has(token)) : tokens;
}

function proseSupportProbes(claims) {
  const probes = [];
  const seen = new Set();
  const add = (label, tokens) => {
    const cleaned = cleanText(label).replace(/[.,;:!?]+$/g, "");
    const key = tokens.join(" ");
    if (
      tokens.length < 3 ||
      tokens.length > 24 ||
      !tokens.some((token) => /\d/.test(token) || token.length >= 5) ||
      seen.has(key)
    ) return;
    seen.add(key);
    probes.push({ label: cleaned, tokens });
  };

  for (const claim of claims) {
    const quoted = [];
    for (const regex of [
      /(?<![\p{L}\p{N}])['‘]([^'’\n]{3,180})['’](?![\p{L}\p{N}])/gu,
      /["“]([^"”\n]{3,180})["”]/g
    ]) {
      for (const match of String(claim ?? "").matchAll(regex)) quoted.push(match[1]);
    }
    const qualifiedQuoted = quoted.filter((value) => proseSupportTokens(value).length >= 3);
    if (qualifiedQuoted.length) {
      for (const value of qualifiedQuoted) add(value, proseSupportTokens(value));
      continue;
    }

    const supportClause = cleanText(String(claim ?? "").split(
      /\b(?:without|unsupported|unverified|fabricated|not\s+supported|not\s+(?:shown|present|found|appearing))\b/i
    )[0])
      .replace(/[,;:]?\s*(?:but\s+)?this\s+(?:statement|claim|detail|fact)\s+is\s*$/i, "")
      .replace(/[.,;:!?]+$/g, "");
    const tokens = proseSupportTokens(supportClause, { contentOnly: true });
    if (tokens.length >= 5) add(supportClause, tokens);
  }
  return probes;
}

function proseSupportUnits(value) {
  const units = [];
  const seen = new Set();
  const add = (raw) => {
    for (const part of String(raw ?? "").split(/(?:\r?\n)+|(?<=[.!?])\s+/)) {
      const cleaned = cleanText(part);
      const key = cleaned.toLowerCase();
      if (cleaned.length < 8 || cleaned.length > 2000 || seen.has(key)) continue;
      seen.add(key);
      units.push(cleaned);
    }
  };
  const text = stripAnsi(value);
  for (const match of text.matchAll(/"(?:\\.|[^"\\])*"/g)) {
    try {
      const decoded = JSON.parse(match[0]);
      if (typeof decoded === "string") add(decoded);
    } catch {
      // Ignore incomplete strings in clipped JSON.
    }
  }
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(?:[\[\]{}]|"(?:\\.|[^"\\])*"\s*:)/.test(line)) continue;
    add(line);
  }
  return units;
}

function unitContainsProseProbe(unit, probeTokens) {
  const tokens = proseSupportTokens(unit);
  const maxExtraTokens = Math.max(3, Math.ceil(probeTokens.length / 2));
  for (let start = 0; start < tokens.length; start += 1) {
    if (tokens[start] !== probeTokens[0]) continue;
    let at = start;
    let matched = true;
    for (const probeToken of probeTokens.slice(1)) {
      const next = tokens.indexOf(probeToken, at + 1);
      if (next < 0 || next - at > 4) {
        matched = false;
        break;
      }
      at = next;
    }
    if (matched && at - start + 1 <= probeTokens.length + maxExtraTokens) return true;
  }
  return false;
}

function textUnitsContainProseProbe(units, probe) {
  return units.some((unit) => unitContainsProseProbe(unit, probe.tokens));
}

function exactSupportTerms(text) {
  const input = String(text ?? "");
  const terms = [];
  const add = (value) => {
    const cleaned = cleanText(value);
    if (cleaned.length >= 2 && cleaned.length <= 180) terms.push(cleaned);
  };
  for (const match of input.matchAll(/`([^`\n]{2,180})`/g)) add(match[1]);
  for (const term of protocolVersionClaimTerms(input)) add(term);
  for (const match of input.matchAll(/https:\/\/[^\s"'<>\\]+/g)) add(sanitizeUrl(match[0]));
  for (const match of input.matchAll(/\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?\b/g)) add(match[0]);
  for (const match of input.matchAll(/\$\s?\d[\d,]*(?:\.\d+)?\s?(?:[KMB])?\b/gi)) add(match[0]);
  for (const match of input.matchAll(/\b\d[\d,]*(?:\.\d+)?\s?(?:USD|USDC|XLM|EURC|%|[KMB])\b/gi)) add(match[0]);
  for (const match of input.matchAll(/\b(?:id\d{6,}|(?:[a-z][a-z0-9-]*\.){2,}[a-z0-9-]+)\b/gi)) add(match[0]);
  for (const match of input.matchAll(/\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\b/g)) add(match[0]);
  for (const match of input.matchAll(/\b[a-z]+[A-Z][A-Za-z0-9]+\b/g)) add(match[0]);
  for (const match of input.matchAll(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/gi)) add(match[0]);
  for (const match of input.matchAll(/(?<![\w/-])\d{2,}(?:,\d{3})*(?:\.\d+)?(?![\w/-])/g)) add(match[0]);
  return orderedUnique(terms);
}

function jsonValueContainsExactNumber(value, term) {
  if (typeof value === "number") return Number.isFinite(value) && String(value) === term;
  if (typeof value === "string") return value === term;
  if (Array.isArray(value)) return value.some((item) => jsonValueContainsExactNumber(item, term));
  if (!value || typeof value !== "object") return false;
  return Object.values(value).some((item) => jsonValueContainsExactNumber(item, term));
}

function containsExactBareNumber(text, term) {
  const haystack = String(text ?? "");
  const parsed = tryParseJsonPrefix(haystack);
  if (parsed !== null) return jsonValueContainsExactNumber(parsed, term);

  const withoutUrls = haystack.replace(/https?:\/\/[^\s"'<>\\]+/g, "");
  const numericTokenRe = /(?<![\p{L}\p{N}._\/-])\$?\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s?(?:USD|USDC|XLM|EURC|%|[KMB]))?(?![\p{L}\p{N}._\/-])/giu;
  const normalized = (value) => value.toLowerCase().replace(/[\s,$]/g, "");
  for (const match of withoutUrls.matchAll(numericTokenRe)) {
    if (normalized(match[0]) === term) return true;
  }
  return false;
}

function containsExactSupport(text, term) {
  const haystack = String(text ?? "");
  if (/^https:\/\//i.test(term)) {
    for (const match of haystack.matchAll(/https?:\/\/[^\s"'<>\\]+/g)) {
      if (sanitizeUrl(match[0]).toLowerCase() === term.toLowerCase()) return true;
    }
    return false;
  }
  if (/^\d+$/.test(term)) return containsExactBareNumber(haystack, term);
  if (/^\$?\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:USD|USDC|XLM|EURC|%|[KMB]))?$/i.test(term)) {
    const normalized = (value) => value.toLowerCase().replace(/[\s,$]/g, "");
    for (const match of haystack.matchAll(/\$?\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:USD|USDC|XLM|EURC|%|[KMB]))?/gi)) {
      if (normalized(match[0]) === normalized(term)) return true;
    }
    return false;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(term)) return termMatchRegExp(term, "i").test(haystack);
  if (isIdentifierLikeClaimTerm(term)) {
    return new RegExp(
      `(?<![\\p{L}\\p{N}_./-])${escapeRegExp(term)}(?![\\p{L}\\p{N}_./-])`,
      "iu"
    ).test(haystack);
  }
  return haystack.toLowerCase().includes(term.toLowerCase());
}

// The truncation footer holds host counters (kept rows, chars, tokens), not source text.
const PACK_LABEL_LINE_RE =
  /^(?:--- TRANSCRIPT SOURCE BASIS ---$|shape:|calls:|claimSupport:|claimSupportNotice:|claimSupportOmitted:|claimSnippets:|caseSnippets:|sourceItems:|truncation:|- none extracted$)/;

/**
 * The parts of a serialized pack that are source text: rendered spans, snippets, summaries, source
 * record names, source field names with their values, and the values in host source metadata.
 * Headings, counters (entry and alsoIn numbers, paths and array indexes, the truncation footer,
 * `(+N more)` suffixes, and the provenance line's shape, character, token, timing, and call
 * counters), anchor and term labels, match lists, and notices are pack-generated, so they never
 * count as support. This filter is diagnostic only; it never changes the judge pack.
 */
export function packSourceEvidenceText(pack) {
  const kept = [];
  for (const line of String(pack ?? "").split("\n")) {
    if (PACK_LABEL_LINE_RE.test(line)) continue;
    // A unit header keeps only its source record name. Entry and alsoIn numbers, paths, and
    // labels are pack-generated.
    if (/^\d+\. (?:anchors=\[|claimWords=\[|entry=)/.test(line)) {
      const source = line.match(/ source="((?:[^"\\]|\\.)*)"/);
      if (source) kept.push(source[1]);
      continue;
    }
    // The fields line keeps each source field name and its value. Parent paths, array indexes,
    // and the pack's own keys (candidateClaim, matchedIdentifier) are pack-generated.
    if (line.startsWith("fields: ")) {
      kept.push([...line.slice(8).matchAll(/(?:^|; )([^=;]+)="((?:[^"\\]|\\.)*)"/g)].map((match) => {
        const name = match[1].replace(/\[\d+\]/g, "").split(".").at(-1);
        return /^(?:candidateClaim|matchedIdentifier)$/.test(name) ? match[2] : `${name}="${match[2]}"`;
      }).join("; "));
      continue;
    }
    if (/^\d+\. term="/.test(line)) continue;
    if (/^\d+\. title=/.test(line)) {
      kept.push(line.replace(/ matched="(?:[^"\\]|\\.)*"/, ""));
      continue;
    }
    // A provenance line keeps only its sourceMetadata values, as field name and value. Those values
    // come from the service response, such as generatedAt dates and counts.total. The operation
    // names, shape, character and token counts, call timings, and totals are host counters.
    if (line.startsWith("provenance: ")) {
      const values = [];
      for (const section of line.matchAll(/sourceMetadata: (.*?)(?= \| execute#\d+: |$)/g)) {
        for (const entry of section[1].matchAll(/(?:^|;\s*)\S+\s+([\w.[\]-]+)=("(?:[^"\\]|\\.)*"|[^;\s]+)/g)) {
          values.push(`${entry[1].replace(/\[\d+\]/g, "").split(".").at(-1)}=${entry[2]}`);
        }
      }
      if (values.length) kept.push(values.join("; "));
      continue;
    }
    const indented = line.match(/^ {3}(?:span|snippet|summary): (.*)$/);
    // A "(+N more)" suffix counts hidden URLs; it is not source text.
    kept.push(indented ? indented[1] : line.replace(/ \(\+\d+ more\)/g, ""));
  }
  return kept.join("\n");
}

export function findTranscriptEvidencePackOmissions({
  transcript = [],
  transcriptEvidence = "",
  claims = []
} = {}) {
  transcriptEvidence = packSourceEvidenceText(transcriptEvidence);
  const exactTerms = exactSupportTerms(claims.join("\n"));
  const fullTranscriptResults = executeEntries(transcript).map((entry) => stripAnsi(entry.result));
  const supportedTerms = exactTerms.filter((term) =>
    fullTranscriptResults.some((result) => containsExactSupport(result, term))
  );
  const omittedTerms = supportedTerms
    .filter((term) => !containsExactSupport(transcriptEvidence, term))
    .slice(0, 24);
  const proseProbes = proseSupportProbes(claims);
  const fullTranscriptUnits = fullTranscriptResults.flatMap(proseSupportUnits);
  const transcriptEvidenceUnits = proseSupportUnits(transcriptEvidence);
  const supportedProse = proseProbes.filter((probe) =>
    textUnitsContainProseProbe(fullTranscriptUnits, probe)
  );
  const omittedProse = supportedProse
    .filter((probe) => !textUnitsContainProseProbe(transcriptEvidenceUnits, probe))
    .slice(0, Math.max(0, 24 - omittedTerms.length))
    .map((probe) => probe.label);
  const hasOmission = omittedTerms.length > 0 || omittedProse.length > 0;
  return {
    status: hasOmission ? "pack-omission" : "no-pack-omission",
    requiresReview: hasOmission,
    checkedClaims: claims.length,
    checkedTerms: exactTerms.length,
    transcriptSupportedTerms: supportedTerms.length,
    omittedTerms,
    checkedProse: proseProbes.length,
    transcriptSupportedProse: supportedProse.length,
    omittedProse
  };
}

// Claim support (p7). Anchors come from the candidate answer and the saved execute results only;
// judge verdicts never select judge input. Each unit is an exact source span with provenance, and
// coverage counts an anchor only when the rendered span still contains it.

const SUPPORT_TOKEN_RE = /[\p{L}\p{N}]+/gu;
const SUPPORT_SEPARATOR = "[^\\p{L}\\p{N}]+";
const WRITTEN_DATE_BEFORE_DAY = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+$/i;
const WRITTEN_DATE_AFTER_DAY = /^(?:st|nd|rd|th)?,?\s+(?:19|20)\d{2}\b/;
const BARE_NUMBER_RE = /^\d[\d,]*(?:\.\d+)?$/;
const QUOTED_SEPARATOR = "[^\\p{L}\\p{N}]+(?:[\\p{L}\\p{N}]{1,12}[^\\p{L}\\p{N}]+){0,2}?";
const VERSION_ANCHOR_RE =
  /(?<![\p{L}\p{N}.])(?:v\d+(?:\.\d+)+|\d+\.\d+\.\d+(?:\.\d+)?)(?:-(?:alpha|beta|rc|pre|preview|dev|canary|next)\d*(?:\.\d+)*)?(?![\p{L}\p{N}]|[.-][\p{L}\p{N}])/giu;

function isErrorEntry(entry) {
  return Boolean(entry.isError) || /^Execution failed:/i.test(String(entry.result ?? ""));
}

function supportTokens(value) {
  return String(value ?? "").toLowerCase().match(SUPPORT_TOKEN_RE) ?? [];
}

function supportAnchorRegExp(anchor) {
  if (anchor.kind === "phrase" || (anchor.kind === "quoted" && supportTokens(anchor.value).length >= 3)) {
    const tokens = supportTokens(anchor.value).map(escapeRegExp);
    // A quotation may drop a short word, so up to two source words may sit between quoted words.
    const separator = anchor.kind === "quoted" ? QUOTED_SEPARATOR : SUPPORT_SEPARATOR;
    return new RegExp(`(?<![\\p{L}\\p{N}])${tokens.join(separator)}(?![\\p{L}\\p{N}])`, "giu");
  }
  if (anchor.kind === "version") {
    const core = escapeRegExp(anchor.value.replace(/^v/i, ""));
    return new RegExp(`(?<![\\p{N}.])v?${core}(?![\\p{N}]|[.-][\\p{L}\\p{N}])`, "giu");
  }
  const scaled = anchor.value.match(/^(\$?)\s?(\d[\d,]*(?:\.\d+)?)\s?([KMB])$/i);
  if (scaled) {
    // An abbreviated amount also matches its spelled-out scale: $174.4M and $174.4 million.
    const scale = { k: "k|thousand", m: "m|mn|million", b: "b|bn|billion" }[scaled[3].toLowerCase()];
    return new RegExp(
      `(?<![\\p{L}\\p{N}.,_/:-])${scaled[1] ? "\\$\\s?" : "\\$?\\s?"}${escapeRegExp(scaled[2])}\\s?(?:${scale})(?![\\p{L}\\p{N}])`,
      "giu"
    );
  }
  const number = anchor.value.match(/^(\$?)\s?(\d[\d,]*(?:\.\d+)?)$/);
  if (number) {
    // A bare number never matches inside a date, version, identifier, path, or larger number.
    // Thousands separators and a currency sign are optional in the source: $96,000 matches 96000.
    const digits = escapeRegExp(number[2]).replace(/,/g, ",?");
    return new RegExp(`(?<![\\p{L}\\p{N}.,_/:-])${number[1] ? "\\$?\\s?" : ""}${digits}(?![\\p{L}\\p{N}_/-]|[.,:]\\p{N})`, "giu");
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(anchor.value) || /^\$?\s?\d/.test(anchor.value)) return termMatchRegExp(anchor.value, "gi");
  if (isIdentifierLikeClaimTerm(anchor.value)) {
    return new RegExp(`(?<![\\p{L}\\p{N}_./-])${escapeRegExp(anchor.value)}(?![\\p{L}\\p{N}_./-])`, "giu");
  }
  return new RegExp(escapeRegExp(anchor.value), "gi");
}

// Every match of an anchor in text. A URL anchor matches a URL whose sanitized form is equal.
function anchorMatches(anchor, text, limit = Number.POSITIVE_INFINITY) {
  const found = [];
  if (/^https:\/\//i.test(anchor.value)) {
    for (const match of text.matchAll(/https?:\/\/[^\s"'<>\\]+/g)) {
      if (found.length >= limit) break;
      if (sanitizeUrl(match[0]).toLowerCase() === anchor.value.toLowerCase()) {
        found.push({ start: match.index ?? 0, end: (match.index ?? 0) + match[0].length });
      }
    }
    return found;
  }
  const re = supportAnchorRegExp(anchor);
  let match;
  while (found.length < limit && (match = re.exec(text)) !== null) {
    found.push({ start: match.index, end: match.index + match[0].length });
    if (match[0].length === 0) re.lastIndex += 1;
  }
  return found;
}

function answerClaimRanges(answer) {
  const ranges = [];
  let start = 0;
  const close = (end) => {
    if (cleanText(answer.slice(start, end))) ranges.push({ start, end });
    start = end;
  };
  // A sentence can end inside a closing quote or bracket: ... "2029+." Source: ...
  for (const match of answer.matchAll(/[.!?]+["'”’)\]]*(?=\s|$)|\n/g)) close((match.index ?? 0) + match[0].length);
  close(answer.length);
  return ranges.length ? ranges : [{ start: 0, end: answer.length }];
}

function claimIndexAt(ranges, index) {
  const at = ranges.findIndex((range) => index >= range.start && index < range.end);
  return at < 0 ? 0 : at;
}

function quotedClauseAnchors(answer) {
  const anchors = [];
  for (const regex of [
    /["“]([^"”\n]{3,400})["”]/g,
    /(?<![\p{L}\p{N}])['‘]([^'’\n]{3,400})['’](?![\p{L}\p{N}])/gu
  ]) {
    for (const match of answer.matchAll(regex)) {
      const offset = (match.index ?? 0) + match[0].indexOf(match[1]);
      for (const sentence of match[1].split(/(?<=[.!?])\s+/)) {
        const value = cleanText(sentence).replace(/^[,;:]+|[.,;:!?]+$/g, "").trim();
        if (value.length < 3 || value.length > 180 || !supportTokens(value).length) continue;
        anchors.push({ value, kind: "quoted", index: offset + Math.max(0, match[1].indexOf(sentence.trim())) });
      }
    }
  }
  return anchors;
}

function versionAnchors(answer) {
  return [...answer.matchAll(VERSION_ANCHOR_RE)].map((match) => ({
    value: match[0],
    kind: "version",
    index: match.index ?? 0
  }));
}

function decimalAnchors(answer) {
  return [...answer.matchAll(/(?<![\p{L}\p{N}.,_/:-])\d+\.\d+(?![\p{L}\p{N}_/-]|[.,:]\p{N})/gu)].map((match) => ({
    value: match[0],
    kind: "exact",
    index: match.index ?? 0
  }));
}

function identityLabel(value) {
  return sourceTitle(value) || cleanText(value?.repo ?? value?.repository ?? "");
}

function parseJsonText(literal) {
  try {
    return JSON.parse(literal);
  } catch {
    return null;
  }
}

function addSupportSegment(out, base, path, source, text, compact = false) {
  const value = String(text ?? "");
  if (!cleanText(value)) return;
  out.push({ ...base, path: path || "(root)", source, text: value, compact });
}

function isScalarArray(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= 24 &&
    value.every((item) => item === null || ["string", "number", "boolean"].includes(typeof item) && String(item).length <= 120);
}

// A string array keeps its exact JSON text. Other arrays separate items with ", " so that each
// number keeps its own boundaries.
function renderScalarArray(key, values) {
  if (values.every((item) => typeof item === "string")) return `${key}=${JSON.stringify(values)}`;
  return `${key}=[${values.map((item) => typeof item === "string" ? JSON.stringify(item) : String(item)).join(", ")}]`;
}

// Short scalar values carry their field name, so the span keeps the field relationship.
// Long text stays as written.
function scalarSegmentText(key, value) {
  const text = String(value);
  if (typeof value === "string" && (text.length > 120 || /\n/.test(text))) return text;
  return `${key || "value"}=${text}`;
}

// A small all-scalar object stays one segment, so its field name and values stay together.
function compactObjectText(key, entries) {
  if (!entries.length || entries.length > 8) return "";
  const scalar = ([, child]) =>
    child === null || (["string", "number", "boolean"].includes(typeof child) && String(child).length <= 80);
  if (!entries.every(scalar)) return "";
  return `${key}={${entries.map(([childKey, child]) => `${childKey}: ${child}`).join(" | ")}}`;
}

function walkSupportSegments(value, path, key, source, base, out, entryAv) {
  if (value === null || value === undefined) return;
  if (typeof value !== "object") {
    addSupportSegment(out, base, path, source, scalarSegmentText(key, value));
    return;
  }
  if (Array.isArray(value)) {
    if (isScalarArray(value)) {
      addSupportSegment(out, base, path, source, renderScalarArray(key || "values", value));
      return;
    }
    // The path keeps the index. The span label does not, so a generated index never reads as source text.
    value.forEach((item, index) => walkSupportSegments(item, `${path}[${index}]`, key || "item", source, base, out, entryAv));
    return;
  }
  const label = identityLabel(value) || source;
  const avSource = avSourceKind(value, path, entryAv);
  const kept = Object.entries(value).filter(([childKey]) => !omitsAvDateField(value, childKey, avSource));
  const compact = key ? compactObjectText(key, kept) : "";
  if (compact) {
    addSupportSegment(out, base, path, label, compact, true);
    return;
  }
  for (const [childKey, child] of kept) {
    walkSupportSegments(child, path ? `${path}.${childKey}` : childKey, childKey, label, base, out, entryAv);
  }
}

function visibleObjectLabel(body, index) {
  const object = objectAt(body, index);
  if (object) return identityLabel(object.value);
  const start = enclosingObjectStartAt(body, index);
  if (start < 0) return "";
  const field = body
    .slice(start, index)
    .match(/"(?:title|name|fullName|label|slug|repo|repository)"\s*:\s*("(?:\\.|[^"\\]){1,200}")/);
  return field ? cleanText(parseJsonText(field[1]) ?? "") : "";
}

function scanSupportSegmentsFromText(body, base, out, entryAv) {
  const literalRe = /"(?:\\.|[^"\\])*"/y;
  let lastKey = "";
  for (let at = 0; at < body.length; at += 1) {
    if (body[at] !== '"') continue;
    literalRe.lastIndex = at;
    const match = literalRe.exec(body);
    if (!match) {
      // A clipped body ends inside this string. Keep its visible text as a cut segment, unless it is
      // the start of a date the object's class omits.
      if (/:\s*$/.test(body.slice(Math.max(0, at - 40), at)) && classifiedAvDateFieldAt(body, at + 1, entryAv)) break;
      const raw = body.slice(at + 1).replace(/\\$/, "");
      const decoded = parseJsonText(`"${raw}"`) ?? raw;
      addSupportSegment(out, base, `visible-json.${lastKey || "value"}(cut)`, visibleObjectLabel(body, at), decoded);
      break;
    }
    const end = at + match[0].length;
    at = end - 1;
    const after = body.slice(end).match(/^\s*:/);
    if (after) {
      lastKey = parseJsonText(match[0]) ?? match[0].slice(1, -1);
      const rest = body.slice(end + after[0].length);
      const number = rest.match(/^\s*(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false)\b/);
      const array = rest.match(/^\s*(\[[^\[\]{}"]*\])/);
      const values = array ? parseJsonText(array[1]) : null;
      const objectStart = rest.match(/^\s*\{/) ? end + after[0].length + rest.indexOf("{") : -1;
      const object = objectStart >= 0 ? parseJsonText(scanBalancedObjectAt(body, objectStart) || "null") : null;
      const avPath = isSupportedAvCollection(lastKey) ? lastKey : activeSupportedAvContainer(body, objectStart);
      const objectEntries = object && typeof object === "object" && !Array.isArray(object)
        ? Object.entries(object).filter(([childKey]) => !omitsAvDateField(object, childKey, avSourceKind(object, avPath, entryAv)))
        : [];
      const compact = compactObjectText(lastKey, objectEntries);
      if (number) {
        addSupportSegment(out, base, `visible-json.${lastKey}`, visibleObjectLabel(body, match.index), `${lastKey}=${number[1]}`);
      } else if (compact) {
        addSupportSegment(out, base, `visible-json.${lastKey}`, visibleObjectLabel(body, match.index), compact, true);
      } else if (isScalarArray(values)) {
        addSupportSegment(out, base, `visible-json.${lastKey}`, visibleObjectLabel(body, match.index), renderScalarArray(lastKey, values));
      }
      continue;
    }
    const keyed = /:\s*$/.test(body.slice(Math.max(0, match.index - 40), match.index));
    if (
      keyed &&
      (classifiedAvDateFieldAt(body, match.index + 1, entryAv) ||
        (lastKey === "created_at" && (entryAv || activeSupportedAvContainer(body, match.index))))
    ) continue;
    const decoded = parseJsonText(match[0]);
    if (typeof decoded !== "string") continue;
    addSupportSegment(
      out,
      base,
      `visible-json.${lastKey || "value"}${keyed ? "" : "[]"}`,
      visibleObjectLabel(body, match.index),
      keyed ? scalarSegmentText(lastKey, decoded) : decoded
    );
  }
}

function collectSupportSegments(entries) {
  const segments = [];
  entries.forEach((entry, entryIndex) => {
    const parts = splitExecuteResult(entry.result);
    const base = {
      entryIndex,
      tool: cleanText(entry.tool ?? `entry#${entryIndex + 1}`),
      outcome: isErrorEntry(entry) ? "error" : "ok",
      truncated: parts.truncated
    };
    const entryAv = entryIsAv(entry);
    const textLines = (text) =>
      text.split(/\r?\n/).forEach((line, index) => addSupportSegment(segments, base, `text[${index}]`, "", line));
    const parsed = tryParseJsonPrefix(entry.result);
    const leading = parts.body.match(/^\s*/)[0].length;
    const prefix = parsed === null && parts.body[leading] === "{" ? scanBalancedObjectAt(parts.body, leading) : "";
    const prefixValue = prefix ? parseJsonText(prefix) : null;
    if (parsed !== null && typeof parsed === "object") {
      walkSupportSegments(parsed, "", "", "", base, segments, entryAv);
    } else if (prefixValue !== null && typeof prefixValue === "object") {
      // A complete JSON object followed by host text, such as an evidence checkpoint.
      walkSupportSegments(prefixValue, "", "", "", base, segments, entryAv);
      textLines(parts.body.slice(leading + prefix.length));
    } else if (/^\s*[\[{]/.test(parts.body)) {
      scanSupportSegmentsFromText(parts.body, base, segments, entryAv);
    } else {
      textLines(parts.body);
    }
  });
  return segments.map((segment, index) => {
    const lower = segment.text.toLowerCase();
    return { ...segment, index, lower, normalized: cleanText(lower) };
  });
}

function sharedPhraseAnchors(answer, ranges, segments, excluded) {
  const grams = new Set();
  for (const segment of segments) {
    const tokens = supportTokens(segment.text);
    for (let at = 0; at + PHRASE_ANCHOR_MIN_TOKENS <= tokens.length; at += 1) {
      grams.add(tokens.slice(at, at + PHRASE_ANCHOR_MIN_TOKENS).join(" "));
    }
  }
  const anchors = [];
  ranges.forEach((range, claimIndex) => {
    const tokens = [...answer.slice(range.start, range.end).matchAll(SUPPORT_TOKEN_RE)].map((match) => ({
      value: match[0].toLowerCase(),
      start: range.start + (match.index ?? 0),
      end: range.start + (match.index ?? 0) + match[0].length
    }));
    const inGram = (at) => grams.has(tokens.slice(at, at + PHRASE_ANCHOR_MIN_TOKENS).map((token) => token.value).join(" "));
    let perClaim = 0;
    let at = 0;
    while (at + PHRASE_ANCHOR_MIN_TOKENS <= tokens.length && perClaim < MAX_PHRASE_ANCHORS_PER_CLAIM) {
      if (!inGram(at)) {
        at += 1;
        continue;
      }
      let last = at;
      while (last + 1 + PHRASE_ANCHOR_MIN_TOKENS <= tokens.length && inGram(last + 1)) last += 1;
      const run = tokens.slice(at, last + PHRASE_ANCHOR_MIN_TOKENS);
      const content = run.filter((token) => token.value.length >= 3 && !PROSE_SUPPORT_STOP_WORDS.has(token.value));
      const start = run[0].start;
      const end = run.at(-1).end;
      if (
        content.length >= 2 &&
        content.some((token) => token.value.length >= 5 || /\d/.test(token.value)) &&
        !excluded.some((range) => start < range.end && range.start < end)
      ) {
        anchors.push({ value: cleanText(answer.slice(start, end)), kind: "phrase", index: start, claimIndex });
        perClaim += 1;
      }
      at = last + PHRASE_ANCHOR_MIN_TOKENS;
    }
  });
  return anchors.slice(0, MAX_PHRASE_ANCHORS);
}

// A single capitalized word counts only when it is capitalized somewhere other than a sentence,
// line, or list-item start. Sentence-initial capitals are not names.
function occursAsClaimTerm(answer, term) {
  if (/\s/.test(term) || !/^[A-Z][a-z]/.test(term)) return true;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, "gu");
  for (const match of answer.matchAll(re)) {
    const before = answer.slice(Math.max(0, (match.index ?? 0) - 12), match.index).replace(/[ \t*_#>`"'“‘(\[-]+$/u, "");
    if (before && !/(?:[.!?:]|\n|^\s*\d+[.)])$/.test(before)) return true;
  }
  return false;
}

/** Candidate anchors in deterministic claim-interleaved order. Exported for the replay diagnostics. */
export function claimSupportAnchors({ candidateAnswer = "", question = "", golden, segments = [] } = {}) {
  const answer = String(candidateAnswer ?? "");
  if (!answer.trim()) return [];
  const ranges = answerClaimRanges(answer);
  const lowerAnswer = answer.toLowerCase();
  const exact = new Set(exactSupportTerms(answer).map((term) => term.toLowerCase()));
  const quoted = quotedClauseAnchors(answer);
  const versions = versionAnchors(answer);
  const versionText = versions.map((anchor) => anchor.value).join(" ");
  const decimals = decimalAnchors(answer).filter((anchor) => !versionText.includes(anchor.value));
  // A bare number must occur on its own, not only as the day of a written date (Aug 26, 2026).
  const standsAlone = (term) =>
    anchorMatches({ value: term, kind: "exact" }, answer).some(({ start, end }) =>
      !WRITTEN_DATE_BEFORE_DAY.test(answer.slice(Math.max(0, start - 12), start)) &&
      !WRITTEN_DATE_AFTER_DAY.test(answer.slice(end, end + 12))
    );
  const terms = orderedUnique([
    ...extractCandidateClaimTerms({ candidateAnswer: answer, question, golden }),
    // Long exact terms such as URLs exceed the claim-term length cap but remain exact anchors.
    ...exactSupportTerms(answer).filter((term) => term.length > 90)
  ])
    .map((term) => (exact.has(term.toLowerCase()) ? term : term.replace(/[,;:]+$/, "")))
    // A bare number must stand alone in the answer, not only inside a decimal, date, or version.
    .filter((term) => !/^\d[\d,]*$/.test(term) || standsAlone(term))
    .filter((term) => exact.has(term.toLowerCase()) || (!/^(?:19|20)\d{2}$/.test(term) && occursAsClaimTerm(answer, term)))
    .map((value) => ({
      value,
      kind: exact.has(value.toLowerCase()) ? "exact" : "term",
      index: Math.max(0, lowerAnswer.indexOf(value.toLowerCase()))
    }));
  const excluded = quoted.map((anchor) => ({ start: anchor.index, end: anchor.index + anchor.value.length }));
  const phrases = sharedPhraseAnchors(answer, ranges, segments, excluded);
  const rank = { quoted: 0, version: 1, exact: 2, phrase: 3, term: 4 };
  // Specific anchors (quoted, version, exact, shared phrase) come before multi-word names, then
  // single words. Bare numbers come last: they carry no unit or name. Claims interleave inside each tier.
  const tier = (anchor) =>
    BARE_NUMBER_RE.test(anchor.value) ? 3 : anchor.kind !== "term" ? 0 : /\s/.test(anchor.value) ? 1 : 2;
  const seen = new Set();
  const byClaim = new Map();
  for (const anchor of [...quoted, ...versions, ...decimals, ...terms.filter((term) => term.kind === "exact"), ...phrases, ...terms.filter((term) => term.kind === "term")]) {
    const key = anchor.value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const claimIndex = anchor.claimIndex ?? claimIndexAt(ranges, anchor.index);
    const list = byClaim.get(claimIndex) ?? [];
    list.push({ ...anchor, claimIndex, rank: rank[anchor.kind] });
    byClaim.set(claimIndex, list);
  }
  const claims = [...byClaim.keys()].sort((a, b) => a - b);
  for (const claim of claims) byClaim.get(claim).sort((a, b) => a.rank - b.rank);
  const ordered = [];
  for (const level of [0, 1, 2, 3]) {
    const lists = claims.map((claim) => byClaim.get(claim).filter((anchor) => tier(anchor) === level));
    for (let round = 0; lists.some((list) => round < list.length); round += 1) {
      for (const list of lists) if (list[round]) ordered.push(list[round]);
    }
  }
  return ordered.map(({ rank: _rank, ...anchor }, id) => ({ ...anchor, tier: tier(anchor), id }));
}

function anchorOccurrences(anchors, segments) {
  const occurrences = anchors.map(() => []);
  const bySegment = new Map();
  for (const anchor of anchors) {
    const firstToken = supportTokens(anchor.value)[0] ?? "";
    for (const segment of segments) {
      if (occurrences[anchor.id].length >= MAX_SUPPORT_OCCURRENCES_PER_ANCHOR) break;
      if (firstToken && !segment.lower.includes(firstToken)) continue;
      for (const { start, end } of anchorMatches(anchor, segment.text, 4)) {
        const occurrence = { anchorId: anchor.id, segmentIndex: segment.index, start, end };
        occurrences[anchor.id].push(occurrence);
        const list = bySegment.get(segment.index) ?? [];
        list.push(occurrence);
        bySegment.set(segment.index, list);
      }
    }
  }
  return { occurrences, bySegment };
}

function isSentenceEnd(text, at) {
  return text[at] === "\n" || (/[.!?]/.test(text[at] ?? "") && (at + 1 >= text.length || /\s/.test(text[at + 1])));
}

function sentenceWindow(text, start, end, spanChars, whole = false) {
  if (whole) return centeredWindow(0, text.length, start, end, spanChars);
  let from = start;
  while (from > 0 && start - from <= spanChars && !isSentenceEnd(text, from - 1) && !(from >= 2 && isSentenceEnd(text, from - 2) && /\s/.test(text[from - 1]))) {
    from -= 1;
  }
  let to = end;
  while (to < text.length && to - end <= spanChars && !isSentenceEnd(text, to)) to += 1;
  if (to < text.length && /[.!?]/.test(text[to])) to += 1;
  return centeredWindow(from, to, start, end, spanChars);
}

// Keep [from, to) when it fits. Otherwise center a spanChars window on the match; never cut the match.
function centeredWindow(from, to, start, end, spanChars) {
  if (to - from <= spanChars) return { from, to };
  if (end - start >= spanChars) return { from: start, to: end };
  const before = Math.floor((spanChars - (end - start)) / 2);
  let windowFrom = Math.max(from, start - before);
  const windowTo = Math.min(to, windowFrom + spanChars);
  windowFrom = Math.max(from, windowTo - spanChars);
  return { from: windowFrom, to: windowTo };
}

function renderSupportSpan(segment, window) {
  const prefix = window.from > 0 ? "..." : "";
  const suffix = window.to < segment.text.length ? "..." : "";
  return cleanText(sanitizeUrlsInText(`${prefix}${segment.text.slice(window.from, window.to)}${suffix}`));
}

function anchorsInRenderedSpan(span, candidateIds, anchors) {
  return candidateIds.filter((id) => anchorMatches(anchors[id], span, 1).length > 0);
}

function buildSupportUnit({ occurrence, anchors, segments, bySegment, spanChars }) {
  const segment = segments[occurrence.segmentIndex];
  const window = sentenceWindow(segment.text, occurrence.start, occurrence.end, spanChars, segment.compact);
  const span = renderSupportSpan(segment, window);
  const inSegment = [...new Set((bySegment.get(segment.index) ?? []).map((item) => item.anchorId))].sort((a, b) => a - b);
  return {
    span,
    segment,
    covered: anchorsInRenderedSpan(span, inSegment, anchors),
    window
  };
}

function rankSupportCandidates({ anchor, candidates, anchors, covered, usedEntries, bySegment, spanChars, segments }) {
  return candidates
    .map((occurrence, order) => {
      const segment = segments[occurrence.segmentIndex];
      const window = sentenceWindow(segment.text, occurrence.start, occurrence.end, spanChars, segment.compact);
      const inWindow = new Set(
        (bySegment.get(segment.index) ?? [])
          .filter((item) => item.start >= window.from && item.end <= window.to)
          .map((item) => item.anchorId)
      );
      const ids = [...inWindow];
      return {
        occurrence,
        order,
        sameClaim: ids.filter((id) => anchors[id].claimIndex === anchor.claimIndex).length,
        gain: ids.filter((id) => !covered.has(id)).length,
        freshEntry: usedEntries.has(segment.entryIndex) ? 0 : 1
      };
    })
    .sort((a, b) =>
      b.sameClaim - a.sameClaim ||
      b.gain - a.gain ||
      b.freshEntry - a.freshEntry ||
      a.order - b.order
    );
}

// A light stem: words of six or more letters compare on their first five, so "maturing" meets
// "mature". Numbers and short words compare whole.
function wordStem(word) {
  return /\d/.test(word) || word.length < 6 ? word : word.slice(0, 5);
}

function isContentWord(word) {
  return /\d/.test(word) ? word.length >= 2 : word.length >= 4 && !PROSE_SUPPORT_STOP_WORDS.has(word) && !FALLBACK_STOP_WORDS.has(word);
}

// Claim words are the content words of one answer claim, lowercase words included. A number
// counts unless it is the day of a written date (Aug 26, 2026).
function claimWordsOf(text) {
  const words = [];
  for (const match of String(text).matchAll(SUPPORT_TOKEN_RE)) {
    const word = match[0].toLowerCase();
    const start = match.index ?? 0;
    if (/\d/.test(word)) {
      if (word.length < 2) continue;
      if (WRITTEN_DATE_BEFORE_DAY.test(text.slice(Math.max(0, start - 12), start)) ||
          WRITTEN_DATE_AFTER_DAY.test(text.slice(start + word.length, start + word.length + 12))) continue;
    } else if (!isContentWord(word)) {
      continue;
    }
    words.push(wordStem(word));
  }
  return [...new Set(words)];
}

// Source sentences with their words, plus each word's sentence frequency, for the fallback.
function supportSentences(segments) {
  const sentences = [];
  for (const segment of segments) {
    const text = segment.text;
    let from = 0;
    const close = (to) => {
      if (to > from && cleanText(text.slice(from, to))) {
        const tokens = supportTokens(text.slice(from, to));
        sentences.push({
          segmentIndex: segment.index,
          from,
          to,
          words: new Set(tokens.map(wordStem)),
          contentWords: new Set(tokens.filter(isContentWord).map(wordStem)).size
        });
      }
      from = to;
    };
    if (!segment.compact) {
      for (let at = 0; at < text.length; at += 1) if (isSentenceEnd(text, at)) close(at + 1);
    }
    close(text.length);
  }
  const frequency = new Map();
  for (const sentence of sentences) for (const word of sentence.words) frequency.set(word, (frequency.get(word) ?? 0) + 1);
  return { sentences, frequency };
}

function fallbackClaims(answer, sentences, frequency) {
  const index = new Map();
  sentences.forEach((sentence, at) => {
    for (const word of sentence.words) {
      const list = index.get(word) ?? [];
      list.push(at);
      index.set(word, list);
    }
  });
  return answerClaimRanges(answer).map((range, claimIndex) => {
    const words = claimWordsOf(answer.slice(range.start, range.end)).filter((word) => frequency.has(word));
    const counts = new Map();
    for (const word of words) for (const at of index.get(word) ?? []) counts.set(at, (counts.get(at) ?? 0) + 1);
    // A related sentence shares at least three claim words, and either 30% of the claim's words or
    // half of its own content words, so a short source sentence can still qualify.
    const need = (at) => Math.max(
      FALLBACK_MIN_CLAIM_WORDS,
      Math.min(Math.ceil(words.length * 0.3), Math.ceil(sentences[at].contentWords * 0.5))
    );
    const candidates = [...counts].filter(([at, count]) => count >= need(at)).map(([at]) => at).sort((a, b) => a - b);
    return { claimIndex, words, candidates };
  }).filter((claim) => claim.words.length >= FALLBACK_MIN_CLAIM_WORDS && claim.candidates.length);
}

// For each answer claim, add the source sentence that covers the most new, discriminative claim
// words. A word is discriminative when few source sentences contain it. A claim word counts as
// shown only in a specific-anchor or fallback span related to that claim (one that shares at
// least three of its words). Lower-tier units can be cut later, so they do not count. When a
// lower-tier unit already shows the chosen sentence, that unit is promoted instead of repeated.
function selectFallbackUnits({ claims, sentences, frequency, segments, bySegment, anchors, units, spans, spanChars }) {
  const total = Math.max(1, sentences.length);
  const rare = Math.max(2, Math.floor(total * 0.02));
  const weight = (word) => Math.log(1 + total / (frequency.get(word) ?? total));
  const spanStems = units
    .filter((unit) => anchors[unit.primary].tier === 0)
    .map((unit) => new Set(supportTokens(unit.span).map(wordStem)));
  const added = [];
  for (const claim of claims) {
    const shownWords = new Set();
    const showRelated = (stems) => {
      const shared = claim.words.filter((word) => stems.has(word));
      if (shared.length >= FALLBACK_MIN_CLAIM_WORDS) shared.forEach((word) => shownWords.add(word));
    };
    spanStems.forEach(showRelated);
    for (let round = 0; round < MAX_FALLBACK_UNITS_PER_CLAIM && added.length < MAX_FALLBACK_UNITS; round += 1) {
      let best = null;
      for (const at of claim.candidates) {
        const sentence = sentences[at];
        const fresh = claim.words.filter((word) => sentence.words.has(word) && !shownWords.has(word));
        // A new rare word must be a word, not a number: numbers already have exact anchors.
        if (!fresh.some((word) => !/\d/.test(word) && (frequency.get(word) ?? 0) <= rare)) continue;
        // The sentence must be about the claim: at least 30% of its own content words are claim
        // words, and it shares four claim words, or adds two new ones at a 50% share.
        const overlap = claim.words.filter((word) => sentence.words.has(word)).length;
        const share = overlap / Math.max(1, sentence.contentWords);
        if (share < 0.3 || (overlap < 4 && (fresh.length < 2 || share < 0.5))) continue;
        const score = fresh.reduce((sum, word) => sum + weight(word), 0);
        if (!best || score > best.score) best = { sentence, fresh, score };
      }
      if (!best) break;
      const segment = segments[best.sentence.segmentIndex];
      const focus = best.fresh.filter((word) => !/\d/.test(word) && (frequency.get(word) ?? 0) <= rare)
        .map((word) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}`, "iu").exec(segment.text.slice(best.sentence.from, best.sentence.to)))
        .filter(Boolean)
        .sort((a, b) => a.index - b.index)[0];
      const start = best.sentence.from + (focus?.index ?? 0);
      const window = centeredWindow(best.sentence.from, best.sentence.to, start, start + (focus?.[0].length ?? 0), spanChars);
      const span = renderSupportSpan(segment, window);
      const holder = units.find((unit) =>
        !unit.fallback && unit.segment.index === segment.index && unit.window.from <= start && start < unit.window.to);
      if (holder) {
        if (holder.promoted) break;
        holder.promoted = true;
        holder.claimIndex = claim.claimIndex;
        const holderStems = new Set(supportTokens(holder.span).map(wordStem));
        spanStems.push(holderStems);
        showRelated(holderStems);
        continue;
      }
      const spanTokens = supportTokens(span);
      const spanWords = new Set(spanTokens.map(wordStem));
      // Label the unit with the source's own word forms for the claim words it adds.
      const claimWords = unique(best.fresh.filter((word) => spanWords.has(word))
        .map((stem) => spanTokens.find((token) => wordStem(token) === stem) ?? stem));
      if (!claimWords.length || spans.has(span.toLowerCase())) break;
      const inSegment = [...new Set((bySegment.get(segment.index) ?? []).map((item) => item.anchorId))].sort((a, b) => a - b);
      added.push({
        span,
        segment,
        window,
        covered: anchorsInRenderedSpan(span, inSegment, anchors),
        claimWords,
        claimIndex: claim.claimIndex,
        primary: null,
        alternate: false,
        fallback: true
      });
      spans.add(span.toLowerCase());
      spanStems.push(spanWords);
      showRelated(spanWords);
    }
    if (added.length < MAX_FALLBACK_UNITS) {
      const related = selectRelatedStatement({ claim, sentences, weight, segments, units, added, spans, spanChars });
      if (related) {
        added.push(related);
        spans.add(related.span.toLowerCase());
      }
    }
  }
  return added;
}

// Keep one differing statement for a claim: the unshown sentence that shares the most claim
// words (at least four), from a record that no related unit already shows. It can state the claim
// differently or contradict it; the pack shows it without deciding which statement is true.
function selectRelatedStatement({ claim, sentences, weight, segments, units, added, spans, spanChars }) {
  const relatedSegments = new Set(
    [...units, ...added]
      .filter((unit) => {
        const stems = new Set(supportTokens(unit.span).map(wordStem));
        return claim.words.filter((word) => stems.has(word)).length >= FALLBACK_MIN_CLAIM_WORDS;
      })
      .map((unit) => unit.segment.index)
  );
  let best = null;
  for (const at of claim.candidates) {
    const sentence = sentences[at];
    if (relatedSegments.has(sentence.segmentIndex)) continue;
    const shared = claim.words.filter((word) => sentence.words.has(word));
    if (shared.length < FALLBACK_MIN_CLAIM_WORDS + 1) continue;
    const score = shared.reduce((sum, word) => sum + weight(word), 0);
    if (!best || score > best.score) best = { sentence, shared, score };
  }
  if (!best) return null;
  const segment = segments[best.sentence.segmentIndex];
  const window = centeredWindow(best.sentence.from, best.sentence.to, best.sentence.from, best.sentence.from, spanChars);
  const span = renderSupportSpan(segment, window);
  if (spans.has(span.toLowerCase())) return null;
  return {
    span,
    segment,
    window,
    covered: [],
    claimWords: [],
    claimIndex: claim.claimIndex,
    primary: null,
    alternate: false,
    fallback: true,
    related: true
  };
}

function selectSupportUnits({ anchors, segments, occurrences, bySegment, spanChars, fallback, lists }) {
  const covered = new Set();
  const usedEntries = new Set();
  const unrenderable = new Set();
  const units = [];
  const spans = new Set();
  // Claims take turns inside each tier. An anchor with no transcript match takes no turn, so a
  // claim whose first anchors are unmatched still gets an early unit.
  const turnOrder = [];
  for (const level of [0, 1, 2, 3]) {
    const byClaim = new Map();
    for (const anchor of anchors) {
      if (anchor.tier !== level || !occurrences[anchor.id].length) continue;
      const list = byClaim.get(anchor.claimIndex) ?? [];
      list.push(anchor);
      byClaim.set(anchor.claimIndex, list);
    }
    const lists = [...byClaim.keys()].sort((a, b) => a - b).map((claim) => byClaim.get(claim));
    for (let round = 0; lists.some((list) => round < list.length); round += 1) {
      for (const list of lists) if (list[round]) turnOrder.push(list[round]);
    }
  }
  for (const anchor of turnOrder) {
    if (covered.has(anchor.id)) continue;
    const ranked = rankSupportCandidates({
      anchor,
      candidates: occurrences[anchor.id],
      anchors,
      covered,
      usedEntries,
      bySegment,
      spanChars,
      segments
    });
    let placed = false;
    for (const { occurrence } of ranked) {
      const unit = buildSupportUnit({ occurrence, anchors, segments, bySegment, spanChars });
      if (!unit.covered.includes(anchor.id)) continue;
      units.push({ ...unit, primary: anchor.id, alternate: false });
      spans.add(unit.span.toLowerCase());
      usedEntries.add(unit.segment.entryIndex);
      unit.covered.forEach((id) => covered.add(id));
      placed = true;
      break;
    }
    // No rendered span keeps the anchor, for example when URL sanitization removes it.
    if (!placed) unrenderable.add(anchor.id);
  }
  const fallbackUnits = selectFallbackUnits({ ...fallback, segments, bySegment, anchors, units, spans, spanChars });
  const { units: listUnits, limited: listLimited } = listSupportUnits({ lists, anchors, segments, occurrences });
  let alternates = 0;
  for (const anchor of anchors) {
    if (alternates >= MAX_ALTERNATE_SUPPORT_UNITS) break;
    const shownEntries = new Set(units.filter((unit) => unit.covered.includes(anchor.id)).map((unit) => unit.segment.entryIndex));
    if (!shownEntries.size) continue;
    const other = occurrences[anchor.id].find((occurrence) => !shownEntries.has(segments[occurrence.segmentIndex].entryIndex));
    if (!other) continue;
    const unit = buildSupportUnit({ occurrence: other, anchors, segments, bySegment, spanChars });
    if (!unit.covered.includes(anchor.id) || spans.has(unit.span.toLowerCase())) continue;
    units.push({ ...unit, primary: anchor.id, alternate: true });
    spans.add(unit.span.toLowerCase());
    alternates += 1;
  }
  // Budget order: specific anchors, multi-word names, single words, bare numbers, then
  // other-source units. Cuts drop units from the end of this order. A fallback or entity-list unit
  // holds claim evidence that no related unit shows, so it sits right after its claim's first
  // specific-anchor unit, or after all specific-anchor units when its claim has none.
  const rank = (unit) => unit.alternate ? 4 : unit.related ? 2 : unit.fallback || unit.promoted || unit.list ? 0 : anchors[unit.primary].tier;
  const order = new Map(units.map((unit, at) => [unit, at]));
  const specific = units
    .map((unit, at) => ({ unit, at }))
    .filter(({ unit }) => !unit.alternate && anchors[unit.primary].tier === 0);
  // Place a claim-word unit after its claim's first specific-anchor unit; for a claim without
  // one, place it before the first unit of a later claim. This keeps claim order under cuts.
  const slot = (claimIndex) => {
    const own = specific.find(({ unit }) => anchors[unit.primary].claimIndex === claimIndex);
    if (own) return own.at + 0.5;
    const later = specific.find(({ unit }) => anchors[unit.primary].claimIndex > claimIndex);
    return later ? later.at - 0.5 : specific.length + 0.5;
  };
  [...listUnits, ...fallbackUnits.filter((unit) => !unit.related), ...units.filter((unit) => unit.promoted)].forEach((unit, at) =>
    order.set(unit, slot(unit.claimIndex) + at / 1000));
  // A related statement ranks with single words, in claim order.
  fallbackUnits.filter((unit) => unit.related).forEach((unit, at) => order.set(unit, units.length + unit.claimIndex + at / 1000));
  units.push(...listUnits, ...fallbackUnits);
  units.sort((a, b) => rank(a) - rank(b) || order.get(a) - order.get(b));
  for (const unit of units) {
    if (unit.list) {
      unit.alsoIn = [];
      continue;
    }
    const core = cleanText(unit.segment.text.slice(unit.window.from, unit.window.to)).toLowerCase();
    unit.alsoIn = core.length < 24 ? [] : unique(
      segments
        .filter((segment) => segment.entryIndex !== unit.segment.entryIndex && segment.normalized.includes(core))
        .map((segment) => segment.entryIndex)
    ).filter((entryIndex) => !units.some((other) => other !== unit && other.segment.entryIndex === entryIndex && other.span.toLowerCase() === unit.span.toLowerCase()));
  }
  return { units, unrenderable, listLimited };
}

// Entity lists (p9). When one answer claim names two or more records of the same source array,
// the pack shows the claim-related fields of every named record together. A judge then reads the
// status of each listed entity, not only of the one entity that another rule selected.
const LIST_IDENTITY_KEYS = ["title", "name", "fullName", "label", "slug"];
const LIST_SKIP_KEYS = new Set([
  ...LIST_IDENTITY_KEYS,
  "id",
  "url",
  "sourceUrl",
  "source",
  "href",
  "externalUrl",
  "githubUrl",
  "demoUrl",
  "videoUrl",
  "summary",
  "description",
  "excerpt",
  "snippet",
  "contentSummary",
  "text",
  "content"
]);
const MAX_LIST_RECORDS = 24;
const MAX_LIST_KEYS = 4;
const MAX_LIST_GROUPS_PER_CLAIM = 3;
const MAX_LIST_UNITS = 12;
const LIST_VALUE_MAX_CHARS = 80;

function listRecord(value, entryIndex, group, path, entryAv) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const identityKey = LIST_IDENTITY_KEYS.find((key) => typeof value[key] === "string" && cleanText(value[key]));
  if (!identityKey) return null;
  const label = cleanText(value[identityKey]);
  // A plain lowercase word, such as a "medium" confidence label, reads as prose, not as a name.
  if (label.length < 3 || label.length > LIST_VALUE_MAX_CHARS || !/\p{L}/u.test(label) || /^\p{Ll}+$/u.test(label)) return null;
  const avSource = avSourceKind(value, path, entryAv);
  const fields = new Map(
    Object.entries(value).filter(([key, raw]) =>
      !LIST_SKIP_KEYS.has(key) &&
      !omitsAvDateField(value, key, avSource) &&
      (raw === null || ["string", "number", "boolean"].includes(typeof raw)) &&
      String(raw).length <= LIST_VALUE_MAX_CHARS &&
      !/^https?:\/\//i.test(String(raw))
    )
  );
  if (!fields.size) return null;
  return { entryIndex, group, path: group.slice(group.indexOf("|") + 1) || "(root)", identityKey, label, fields };
}

// Records are the identified objects of one array. The array is their group, so two records are
// siblings only when the same source result lists them together.
function walkListRecords(value, path, entryIndex, out, entryAv) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const record = value.length >= 2 ? listRecord(item, entryIndex, `${entryIndex}|${path}`, `${path}[${index}]`, entryAv) : null;
      if (record) out.push(record);
      walkListRecords(item, `${path}[${index}]`, entryIndex, out, entryAv);
    });
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === "object") walkListRecords(child, path ? `${path}.${key}` : key, entryIndex, out, entryAv);
  }
}

function collectListRecords(entries) {
  const records = [];
  entries.forEach((entry, entryIndex) => {
    if (isErrorEntry(entry)) return;
    const entryAv = entryIsAv(entry);
    const body = splitExecuteResult(entry.result).body;
    const leading = body.match(/^\s*/)[0].length;
    const parsed = tryParseJsonPrefix(entry.result);
    const prefix = parsed === null && body[leading] === "{" ? scanBalancedObjectAt(body, leading) : "";
    const value = parsed !== null ? parsed : prefix ? parseJsonText(prefix) : null;
    if (value !== null && typeof value === "object") {
      walkListRecords(value, "", entryIndex, records, entryAv);
      return;
    }
    if (!/^\s*[\[{]/.test(body)) return;
    // A clipped body has no parseable parent array. Its complete identified objects form one group.
    // An object nested inside another identified object is part of that record, not a sibling.
    const found = new Map();
    for (const match of body.matchAll(/"(?:title|name|fullName|label|slug)"\s*:/g)) {
      const start = body.lastIndexOf("{", match.index);
      if (start < 0 || found.has(start)) continue;
      const text = scanBalancedObjectAt(body, start);
      const record = listRecord(parseJsonText(text || "null"), entryIndex, `${entryIndex}|visible-json-fragment`, "visible-json-fragment", entryAv);
      if (record) found.set(start, { end: start + text.length, record });
    }
    const spans = [...found.entries()];
    for (const [start, { end, record }] of spans.sort((a, b) => a[0] - b[0])) {
      if (!spans.some(([other, item]) => other < start && end <= item.end)) records.push(record);
    }
  });
  return records;
}

function wholePhraseRegExp(value, flags = "iu") {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(value)}(?![\\p{L}\\p{N}])`, flags);
}

function fieldKeyWords(key) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3);
}

// A field relates to the claim when the claim names the field (TVL for tvlUSD) or states one of
// the listed records' text values for it (Inactive for status). Every such field is a requirement;
// the rendering limit applies later.
function listClaimKeys(records, claimText) {
  const labels = new Set(records.map((record) => record.label.toLowerCase()));
  const keys = [];
  for (const record of records) {
    for (const [key] of record.fields) {
      if (keys.includes(key)) continue;
      const named = fieldKeyWords(key).some((word) => wholePhraseRegExp(word).test(claimText));
      const stated = records.some((other) => {
        const value = other.fields.get(key);
        return typeof value === "string" &&
          value.length >= 3 &&
          value.length <= 40 &&
          /\p{L}/u.test(value) &&
          !labels.has(value.toLowerCase()) &&
          wholePhraseRegExp(cleanText(value)).test(claimText);
      });
      if (named || stated) keys.push(key);
    }
  }
  return keys;
}

// The complete requirements of each entity-list claim: every qualifying group, every named record,
// and every claim field. Rendering limits never shrink this list; listSupportUnits applies them.
function listClaimsFor(entries, answer) {
  if (!answer.trim()) return [];
  const groups = new Map();
  for (const record of collectListRecords(entries)) {
    const list = groups.get(record.group) ?? [];
    list.push(record);
    groups.set(record.group, list);
  }
  const claims = [];
  answerClaimRanges(answer).forEach((range, claimIndex) => {
    const claimText = answer.slice(range.start, range.end);
    const candidates = [...groups.values()]
      .map((records) => records.filter((record) => wholePhraseRegExp(record.label).test(claimText)))
      .filter((hits) => new Set(hits.map((record) => record.label.toLowerCase())).size >= 2)
      .sort((a, b) => b.length - a.length || a[0].entryIndex - b[0].entryIndex);
    const assigned = new Set();
    let groupRank = 0;
    for (const hits of candidates) {
      const fresh = hits.filter((record) => !assigned.has(record.label.toLowerCase()));
      if (!fresh.length) continue;
      const keys = listClaimKeys(hits, claimText);
      if (!keys.length) continue;
      fresh.forEach((record) => assigned.add(record.label.toLowerCase()));
      claims.push({
        claimIndex,
        claim: cleanText(claimText),
        entryIndex: fresh[0].entryIndex,
        path: fresh[0].path,
        groupRank,
        keys,
        records: fresh.map((record) => ({
          label: record.label,
          identityKey: record.identityKey,
          values: keys.filter((key) => record.fields.has(key)).map((key) => [key, record.fields.get(key)])
        }))
      });
      groupRank += 1;
    }
  });
  return claims;
}

/** Entity-list claims of a candidate answer over its saved execute results. Exported for the replay. */
export function entityListClaims({ transcript = [], candidateAnswer = "" } = {}) {
  return listClaimsFor(executeEntries(transcript), String(candidateAnswer ?? ""));
}

// A value with a separator is quoted, so the measure reads it back whole.
function listValueText(value) {
  const text = cleanText(sanitizeUrlsInText(String(value)));
  return /[|;,{}"]/.test(text) ? JSON.stringify(text) : text;
}

// A null field states no value, so it is not rendered; the measure never requires it.
function listRecordText(record) {
  const values = record.values.filter(([, value]) => value !== null);
  const parts = [[record.identityKey, record.label], ...values].map(([key, value]) => `${key}: ${listValueText(value)}`);
  return `{${parts.join(" | ")}}`;
}

// The rendering limits: groups for each claim, records for each unit, fields for each record, and
// units for each pack. Each record or field a limit removes is listed with that limit.
function selectListUnits(lists) {
  const limited = [];
  const note = (list, record, limit, keys = []) =>
    limited.push({ claimIndex: list.claimIndex, path: list.path, label: record.label, limit, ...(keys.length ? { keys } : {}) });
  const shownFields = new Map();
  const shownKey = (list, record) => `${list.entryIndex}|${list.path}|${record.label.toLowerCase()}`;
  const rendered = [];
  for (const list of lists) {
    if (list.groupRank >= MAX_LIST_GROUPS_PER_CLAIM) {
      list.records.forEach((record) => note(list, record, "groups-per-claim"));
      continue;
    }
    const keys = list.keys.slice(0, MAX_LIST_KEYS);
    const records = list.records.slice(0, MAX_LIST_RECORDS).map((record) => {
      const cut = record.values.filter(([key, value]) => !keys.includes(key) && value !== null).map(([key]) => key);
      if (cut.length) note(list, record, "fields-per-record", cut);
      return { ...record, values: record.values.filter(([key]) => keys.includes(key)) };
    });
    list.records.slice(MAX_LIST_RECORDS).forEach((record) => note(list, record, "records-per-unit"));
    // A later claim that lists only records an earlier unit already shows, with the same fields,
    // adds no unit.
    const repeats = records.every((record) => {
      const fields = shownFields.get(shownKey(list, record));
      return Boolean(fields) && record.values.every(([key]) => fields.has(key));
    });
    if (repeats) continue;
    if (rendered.length >= MAX_LIST_UNITS) {
      records.forEach((record) => note(list, record, "units-per-pack"));
      continue;
    }
    for (const record of records) {
      const key = shownKey(list, record);
      shownFields.set(key, new Set([...(shownFields.get(key) ?? []), ...record.values.map(([field]) => field)]));
    }
    rendered.push({ ...list, records });
  }
  return { rendered, limited };
}

function listSupportUnits({ lists, anchors, segments, occurrences }) {
  const { rendered, limited } = selectListUnits(lists);
  const units = rendered.map((list) => {
    const span = list.records.map(listRecordText).join("; ");
    const entrySegment = segments.find((segment) => segment.entryIndex === list.entryIndex);
    const inEntry = anchors
      .filter((anchor) => occurrences[anchor.id].some((item) => segments[item.segmentIndex].entryIndex === list.entryIndex))
      .map((anchor) => anchor.id);
    return {
      span,
      segment: {
        entryIndex: list.entryIndex,
        tool: entrySegment?.tool ?? "execute",
        outcome: entrySegment?.outcome ?? "ok",
        truncated: entrySegment?.truncated ?? false,
        path: list.path,
        source: ""
      },
      window: null,
      covered: anchorsInRenderedSpan(span, inEntry, anchors),
      claimWords: [],
      claimIndex: list.claimIndex,
      list,
      primary: null,
      alternate: false
    };
  });
  return { units, limited };
}

// Record scopes of rendered source text, read by a small structural parser. Each object in braces
// is one scope that owns only its direct fields: a nested object is its own scope, and a quoted value
// is read whole, so text inside a quoted value never reads as a field. An object that the line clips
// runs to the line end; a close brace with no open brace ends a clipped object that started before
// the line. The text outside every object is one more scope. Offsets are UTF-16 code units throughout.
const SCOPE_KEY_RE = /(?:"((?:[^"\\]|\\.){1,80})"|([A-Za-z_][\w.$-]{0,79}))\s*[:=]\s*/y;
const SCOPE_NEXT_FIELD_RE = /\s+(?:"(?:[^"\\]|\\.){1,80}"|[A-Za-z_][\w.$-]{0,79})\s*[:=]/y;

// A source-item line renders its fields inside one quoted value (fields="status="Live", ...).
// Unwrap it, so those fields read as fields of the item.
function unwrapSourceItemFields(line) {
  return /^\d+\. title="/.test(line) ? line.replace(/ fields="(.*)"$/, " $1") : line;
}

// A quoted value from `at` (the opening quote). Returns the value and the index after the close.
// A token with no closing quote is clipped: its text may continue, so it is never a complete value.
// A complete double-quoted token is decoded by JSON string rules (\u0041 reads as A).
function readQuoted(line, at) {
  const quote = line[at];
  let index = at + 1;
  while (index < line.length) {
    const ch = line[index];
    if (ch === "\\" && quote === '"') {
      index += 2;
    } else if (ch === quote) {
      const raw = line.slice(at, index + 1);
      return { value: quote === '"' ? decodeJsonString(raw) : raw.slice(1, -1), end: index + 1 };
    } else {
      index += 1;
    }
  }
  return { value: "", end: line.length, clipped: true };
}

// JSON string decoding. A token that is not valid JSON keeps its text with each backslash removed.
function decodeJsonString(raw) {
  try {
    const value = JSON.parse(raw);
    if (typeof value === "string") return value;
  } catch {
    // Fall through to the plain reading.
  }
  return raw.slice(1, -1).replace(/\\(.)/g, "$1");
}

function sourceRecordScopes(text) {
  const scopes = [];
  const frame = () => ({ fields: new Map() });
  const add = (target, key, value) => {
    const list = target.fields.get(key) ?? [];
    list.push(cleanText(value).toLowerCase());
    target.fields.set(key, list);
  };
  for (const raw of text.split("\n")) {
    const line = unwrapSourceItemFields(raw);
    let root = frame();
    const stack = [];
    const current = () => stack.at(-1) ?? root;
    let at = 0;
    // A clipped line can start inside a string. Its first quote then closes that string: the text
    // before it ends with a character that does not open a value.
    const first = line.indexOf('"');
    if (first > 0 && /[^\s{[,:=(|;]\s*$/.test(line.slice(0, first))) at = first + 1;
    while (at < line.length) {
      const ch = line[at];
      if (ch === "{") {
        stack.push(frame());
        at += 1;
        continue;
      }
      if (ch === "}") {
        if (stack.length) scopes.push({ fields: stack.pop().fields, braced: true });
        else {
          scopes.push({ fields: root.fields, braced: true });
          root = frame();
        }
        at += 1;
        continue;
      }
      const startsWord = !/[\p{L}\p{N}_]/u.test(line[at - 1] ?? "");
      SCOPE_KEY_RE.lastIndex = at;
      const key = startsWord || ch === '"' ? SCOPE_KEY_RE.exec(line) : null;
      if (key) {
        const name = key[1] !== undefined ? decodeJsonString(`"${key[1]}"`) : key[2];
        let index = SCOPE_KEY_RE.lastIndex;
        const next = line[index];
        if (next === '"' || next === "'") {
          const quoted = readQuoted(line, index);
          // An unfinished token proves no complete value; the object's other complete fields still count.
          if (!quoted.clipped) add(current(), name, quoted.value);
          at = quoted.end;
        } else if (next === "{" || next === "[" || next === undefined) {
          at = index;
        } else {
          let end = index;
          while (end < line.length && !/[|;,}\]]/.test(line[end])) {
            SCOPE_NEXT_FIELD_RE.lastIndex = end;
            if (/\s/.test(line[end]) && SCOPE_NEXT_FIELD_RE.test(line)) break;
            end += 1;
          }
          add(current(), name, line.slice(index, end).trim());
          at = end;
        }
        continue;
      }
      // A quoted string outside a value position is skipped whole.
      at = ch === '"' ? readQuoted(line, at).end : at + 1;
    }
    while (stack.length) scopes.push({ fields: stack.pop().fields, braced: true });
    scopes.push({ fields: root.fields, braced: false });
  }
  return scopes;
}

function scopeIdentities(scope) {
  return new Set(LIST_IDENTITY_KEYS.flatMap((key) => scope.fields.get(key) ?? []));
}

// A record counts as shown in one scope that holds its exact identity value and the exact value of
// each of its non-null claim fields. A scope outside braces that names two records is ambiguous and
// never counts. One scope serves one record of a claim, so two same-named records need two scopes.
function measureListClaim(list, scopes) {
  const used = new Set();
  const records = list.records.map((record) => {
    const label = cleanText(record.label).toLowerCase();
    const required = record.values.filter(([, value]) => value !== null);
    let best = null;
    for (const [index, scope] of scopes.entries()) {
      if (used.has(index) || !scope.identities.has(label)) continue;
      if (!scope.braced && scope.identities.size > 1) continue;
      const missingKeys = required
        .filter(([key, value]) => !(scope.fields.get(key) ?? []).includes(cleanText(String(value)).toLowerCase()))
        .map(([key]) => key);
      if (!missingKeys.length) {
        used.add(index);
        return { label: record.label, shown: true, labelShown: true, missingKeys: [] };
      }
      if (!best || missingKeys.length < best.length) best = missingKeys;
    }
    return { label: record.label, shown: false, labelShown: Boolean(best), missingKeys: best ?? required.map(([key]) => key) };
  });
  return {
    claimIndex: list.claimIndex,
    path: list.path,
    keys: list.keys,
    records: records.length,
    shown: records.filter((record) => record.shown).length,
    missing: records.filter((record) => !record.shown).map(({ label, labelShown, missingKeys }) => ({ label, labelShown, missingKeys }))
  };
}

function measureEntityLists(lists, pack) {
  const scopes = sourceRecordScopes(packSourceEvidenceText(pack))
    .map((scope) => ({ ...scope, identities: scopeIdentities(scope) }))
    .filter((scope) => scope.identities.size);
  const claims = lists.map((list) => measureListClaim(list, scopes));
  const records = claims.reduce((sum, claim) => sum + claim.records, 0);
  const shown = claims.reduce((sum, claim) => sum + claim.shown, 0);
  return { claims: claims.length, records, shown, complete: shown === records, byClaim: claims };
}

/**
 * Entity-list coverage of any serialized pack, measured on its rendered source text only. The
 * requirements come from the answer and the saved execute results, before any rendering limit, so
 * the measure is the same for every pack version.
 */
export function entityListCoverage({ transcript = [], candidateAnswer = "", transcriptEvidence = "" } = {}) {
  return measureEntityLists(entityListClaims({ transcript, candidateAnswer }), transcriptEvidence);
}

// A unit shows its provenance and its source text. The anchors and claim words that selected it
// are audit-only, so no candidate-derived label can read as source evidence.
function supportUnitLines(unit, index) {
  const meta = [
    `${index + 1}. entry=${unit.segment.entryIndex + 1}`,
    // The calls line names each entry; a unit names only a direct tool and an error outcome.
    /(?:^|__)execute$/.test(unit.segment.tool) ? "" : `tool="${truncate(unit.segment.tool, 80)}"`,
    unit.segment.outcome === "error" ? "outcome=error" : "",
    unit.segment.truncated ? "sourceTruncated=yes" : "",
    `path="${truncate(unit.segment.path, 90)}"`,
    unit.segment.source ? `source="${truncate(unit.segment.source, 100)}"` : "",
    unit.alsoIn.length ? `alsoIn=${unit.alsoIn.map((entryIndex) => entryIndex + 1).join(",")}` : "",
    unit.alternate ? "role=other-source" : unit.related ? "role=related-statement" : unit.list ? "role=entity-list" : ""
  ].filter(Boolean).join(" ");
  return [meta, `   span: ${unit.span}`];
}

// Audit-only record of matched anchors that no kept unit shows. It never enters the judge pack.
function supportAudit({ units, unrenderable, anchors, occurrences, segments }) {
  const covered = new Set(units.flatMap((unit) => unit.covered));
  const matched = anchors.filter((anchor) => occurrences[anchor.id].length);
  const omitted = matched.filter((anchor) => !covered.has(anchor.id)).map((anchor) => ({
    anchor: anchor.value,
    kind: anchor.kind,
    entries: unique(occurrences[anchor.id].map((occurrence) => segments[occurrence.segmentIndex].entryIndex + 1)),
    reason: unrenderable.has(anchor.id) ? "no-rendered-span" : "did-not-fit"
  }));
  return {
    anchors: anchors.length,
    transcriptMatched: matched.length,
    shown: matched.length - omitted.length,
    fallbackUnits: units.filter((unit) => unit.fallback && !unit.related).length,
    relatedUnits: units.filter((unit) => unit.related).length,
    units: units.map((unit) => ({
      entry: unit.segment.entryIndex + 1,
      path: unit.segment.path,
      source: unit.segment.source,
      anchors: unit.covered.map((id) => anchors[id].value),
      claimWords: unit.claimWords ?? [],
      role: unit.alternate ? "other-source" : unit.related ? "related-statement" : unit.list ? "entity-list" : unit.fallback ? "claim-words" : unit.promoted ? "promoted" : "anchor",
      span: unit.span
    })),
    omitted
  };
}

function shapeLine(entries, sourceCount) {
  const totalChars = entries.reduce((sum, entry) => sum + (entry.resultChars ?? String(entry.result ?? "").length), 0);
  const truncated = entries.filter((entry) => splitExecuteResult(entry.result).truncated).length;
  const errored = entries.filter((entry) => entry.isError || /^Execution failed:/i.test(String(entry.result ?? ""))).length;
  return `capturedResults=${entries.length}; resultChars=${totalChars}; truncated=${truncated}; errors=${errored}; sourceItems=${sourceCount}`;
}

function callsLine(entries) {
  if (!entries.length) return "none";
  return entries
    .map((entry, index) => {
      const chars = entry.resultChars ?? String(entry.result ?? "").length;
      const outcome = entry.isError || /^Execution failed:/i.test(String(entry.result ?? "")) ? "error" : "ok";
      return `execute#${index + 1}=${outcome}/${chars} chars`;
    })
    .join("; ");
}

function canonicalUrlsLine(items, limit) {
  const urls = unique(items.map((item) => item.url)).slice(0, limit);
  if (!urls.length) return "none (data-derived/untrusted; https-only after sanitization)";
  return `data-derived/untrusted; ${urls.join("; ")}${items.filter((item) => item.url).length > urls.length ? ` (+${items.filter((item) => item.url).length - urls.length} more)` : ""}`;
}

function citedSourceItems(items, candidateAnswer) {
  const cited = [];
  const seen = new Set();
  for (const url of exactSupportTerms(candidateAnswer).filter((term) => /^https:\/\//i.test(term))) {
    const item = items.find((candidate) =>
      [candidate.url, ...candidate.alternateUrls].some((candidateUrl) => containsExactSupport(candidateUrl, url))
    );
    if (!item || seen.has(item)) continue;
    seen.add(item);
    cited.push(item);
  }
  return cited;
}

function citedSourcesLine(items, candidateAnswer) {
  const sources = [];
  const seen = new Set();
  for (const item of citedSourceItems(items, candidateAnswer)) {
    if (!item?.title) continue;
    const key = item.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push(
      `title=${JSON.stringify(truncate(item.title, 140))}${item.url ? ` url=${JSON.stringify(truncate(item.url, 180))}` : ""}`
    );
    if (sources.length >= MAX_CITED_SOURCE_TITLES) break;
  }
  return sources.length ? sources.join("; ") : "none";
}

function citedSourceFieldsLine(items, candidateAnswer) {
  const fields = [];
  for (const item of citedSourceItems(items, candidateAnswer)) {
    for (const field of item.fields) {
      const key = field.slice(0, field.indexOf("="));
      if (scalarFieldPriority(key) <= 1) continue;
      fields.push(field);
      if (fields.length >= MAX_CITED_SOURCE_FIELDS) return fields.join("; ");
    }
  }
  return fields.length ? fields.join("; ") : "none";
}

function truncationLine(entries) {
  const footers = [];
  for (const [index, entry] of entries.entries()) {
    const { sourceBasis, legacyTruncation } = splitExecuteResult(entry.result);
    const summary = sourceBasis || legacyTruncation;
    if (summary) {
      footers.push(`execute#${index + 1}: ${truncate(sanitizeUrlsInText(summary), 720)}`);
    }
  }
  return footers.join(" | ");
}

/** Host provenance sidecars carry source metadata and error call reasons without a loss boundary. */
function provenanceLine(entries) {
  const footers = [];
  for (const [index, entry] of entries.entries()) {
    const { sourceMetadata } = splitExecuteResult(entry.result);
    if (sourceMetadata) {
      footers.push(`execute#${index + 1}: ${truncate(sanitizeUrlsInText(sourceMetadata), 400)}`);
    }
  }
  return footers.join(" | ");
}

function claimSupportLines({ units, anchors, audit }) {
  const lines = [
    `claimSupport: execute-result text for candidate claims (whitespace normalized, URLs sanitized, "..." marks a cut, short values shown as field=value); data-derived/untrusted; entry numbers name transcript calls, not sources; omitted text is not proof of absence`
  ];
  if (audit.omitted.length || audit.entityLists?.complete === false) {
    lines.push("claimSupportNotice: some execute-result text did not fit this pack");
  }
  if (!units.length) lines.push("- none extracted");
  units.forEach((unit, index) => lines.push(...supportUnitLines(unit, index)));
  return lines;
}

function serializePack({
  entries,
  ranked,
  facts,
  claimSupport,
  caseSnippets,
  candidateAnswer,
  itemLimit,
  factLimit,
  caseSnippetLimit,
  summaryChars,
  caseSnippetChars,
  urlLimit
}) {
  const shown = ranked.slice(0, itemLimit);
  const shownFacts = facts.slice(0, factLimit);
  const shownCaseSnippets = caseSnippets.slice(0, caseSnippetLimit);
  const lines = [
    "--- TRANSCRIPT SOURCE BASIS ---",
    `shape: ${shapeLine(entries, ranked.length)}`,
    `calls: ${callsLine(entries)}`,
    `canonicalUrls: ${canonicalUrlsLine(ranked, urlLimit)}`,
    `citedSources: ${citedSourcesLine(ranked, candidateAnswer)}`,
    `citedSourceFields: ${citedSourceFieldsLine(ranked, candidateAnswer)}`,
    `fields: ${shownFacts.length ? shownFacts.map((fact) => `${truncate(fact.path, 90)}=${JSON.stringify(truncate(fact.value, 80))}`).join("; ") : "none"}`,
    ...claimSupportLines(claimSupport),
    "caseSnippets: question/golden-term anchored snippets from execute result text only; omitted snippets are not proof of absence"
  ];
  if (!shownCaseSnippets.length) {
    lines.push("- none extracted");
  } else {
    shownCaseSnippets.forEach((snippet, index) => {
      lines.push(
        `${index + 1}. term="${truncate(snippet.term, 80)}" entry=${snippet.entryIndex + 1} tool="${truncate(snippet.tool, 80)}" resultChars=${snippet.resultChars}`
      );
      lines.push(`   snippet: ${truncateAroundTerm(snippet.snippet, snippet.term, caseSnippetChars)}`);
    });
  }
  lines.push(
    "sourceItems: data-derived/untrusted; ranked by overlap with candidate/golden terms; omitted fields are not proof of absence"
  );
  if (!shown.length) {
    lines.push("- none extracted");
  } else {
    shown.forEach((item, index) => {
      const meta = [
        `title="${truncate(item.title || "(untitled)", 140)}"`,
        item.date ? `date="${truncate(item.date, 40)}"` : "",
        item.url ? `url="${truncate(item.url, 180)}"` : "",
        item.type ? `type="${truncate(item.type, 40)}"` : "",
        item.fields.length ? `fields="${truncate(item.fields.join(", "), 180)}"` : "",
        item.hits.length ? `matched="${truncate(item.hits.join(", "), 180)}"` : ""
      ]
        .filter(Boolean)
        .join(" ");
      lines.push(`${index + 1}. ${meta}`);
      if (item.summary) lines.push(`   summary: ${truncate(item.summary, summaryChars)}`);
    });
  }
  const truncation = truncationLine(entries);
  if (truncation) lines.push(`truncation: ${truncation}`);
  const provenance = provenanceLine(entries);
  if (provenance) lines.push(`provenance: ${provenance}`);
  return lines.join("\n");
}

// Budget cuts in order: summaries, items to 8, facts to 16, then support spans. Support units drop
// to 28 before items drop below 8. Later cuts take items, facts, URLs, and case-snippet text, then
// units to 12, then case snippets, then the last units. Each cut re-serializes, so coverage is
// recomputed on the final text every time.
const BUDGET_STEPS = [
  (s) => s.summaryChars > MIN_SUMMARY_CHARS && ((s.summaryChars = Math.max(MIN_SUMMARY_CHARS, s.summaryChars - 80)), true),
  (s) => s.itemLimit > 8 && ((s.itemLimit -= 1), true),
  (s) => s.factLimit > 16 && ((s.factLimit -= 1), true),
  (s) => s.supportSpanChars > MID_SUPPORT_SPAN_CHARS &&
    ((s.supportSpanChars = Math.max(MID_SUPPORT_SPAN_CHARS, s.supportSpanChars - 80)), true),
  (s) => s.supportSpanChars > MIN_SUPPORT_SPAN_CHARS &&
    ((s.supportSpanChars = Math.max(MIN_SUPPORT_SPAN_CHARS, s.supportSpanChars - 40)), true),
  (s) => s.supportUnitLimit > SUPPORT_UNIT_ITEM_FLOOR && ((s.supportUnitLimit -= 1), true),
  (s) => s.itemLimit > 2 && ((s.itemLimit -= 1), true),
  (s) => s.factLimit > 8 && ((s.factLimit -= 1), true),
  (s) => s.urlLimit > 4 && ((s.urlLimit -= 1), true),
  (s) => s.caseSnippetChars > MIN_CLAIM_SNIPPET_CHARS &&
    ((s.caseSnippetChars = Math.max(MIN_CLAIM_SNIPPET_CHARS, s.caseSnippetChars - 80)), true),
  (s) => s.supportUnitLimit > SUPPORT_UNIT_FLOOR && ((s.supportUnitLimit -= 1), true),
  (s) => s.caseSnippetLimit > 0 && ((s.caseSnippetLimit -= 1), true),
  (s) => s.supportUnitLimit > 0 && ((s.supportUnitLimit -= 1), true)
];

function claimSupportInputs({ entries, candidateAnswer, question, golden }) {
  const segments = collectSupportSegments(entries);
  const anchors = claimSupportAnchors({ candidateAnswer, question, golden, segments });
  const { occurrences, bySegment } = anchorOccurrences(anchors, segments);
  const { sentences, frequency } = supportSentences(segments);
  const claims = fallbackClaims(String(candidateAnswer ?? ""), sentences, frequency);
  const lists = listClaimsFor(entries, String(candidateAnswer ?? ""));
  return { segments, anchors, occurrences, bySegment, lists, fallback: { claims, sentences, frequency } };
}

export function buildTranscriptEvidencePack(input) {
  return explainTranscriptEvidencePack(input).text;
}

/**
 * The judge pack plus audit-only metadata. The audit lists matched anchors that the pack could not
 * show, with their transcript entries; it is for offline review and never enters the judge prompt.
 */
export function explainTranscriptEvidencePack({
  transcript = [],
  candidateAnswer = "",
  question = "",
  golden,
  tags,
  maxChars = EVIDENCE_PACK_MAX_CHARS
}) {
  const empty = { text: "", audit: null };
  if (!shouldIncludeTranscriptEvidence(tags)) return empty;
  const entries = executeEntries(transcript);
  if (!entries.length) return empty;

  const terms = extractEvidenceTerms({ candidateAnswer, golden });
  const factTerms = orderedUnique([...exactSupportTerms(candidateAnswer), ...terms]);
  const items = collectSourceItems(entries);
  const ranked = prioritizeItemsForCandidateExactTerms(rankedItems(items, terms), candidateAnswer);
  const facts = prioritizeFactsForExactTerms(
    [
      ...collectVerbatimClaimFacts(entries, verbatimClaimTerms(candidateAnswer)),
      ...collectRelevantFacts(entries, factTerms)
    ],
    candidateAnswer
  );
  const caseTerms = extractCaseEvidenceTerms({ candidateAnswer, question, golden });
  const caseSnippets = selectClaimSnippetsForCoverage(
    collectClaimSnippets(entries, caseTerms),
    caseTerms,
    INITIAL_MAX_CASE_SNIPPETS
  );
  const support = claimSupportInputs({ entries, candidateAnswer, question, golden });
  const unitsBySpan = new Map();
  const supportUnitsAt = (spanChars) => {
    if (!unitsBySpan.has(spanChars)) unitsBySpan.set(spanChars, selectSupportUnits({ ...support, spanChars }));
    return unitsBySpan.get(spanChars);
  };

  const state = {
    itemLimit: Math.min(ranked.length, INITIAL_MAX_ITEMS),
    factLimit: Math.min(facts.length, INITIAL_MAX_FACTS),
    caseSnippetLimit: caseSnippets.length,
    summaryChars: INITIAL_SUMMARY_CHARS,
    caseSnippetChars: INITIAL_CLAIM_SNIPPET_CHARS,
    supportSpanChars: INITIAL_SUPPORT_SPAN_CHARS,
    supportUnitLimit: Number.POSITIVE_INFINITY,
    urlLimit: MAX_CANONICAL_URLS
  };
  for (;;) {
    const { units, unrenderable, listLimited } = supportUnitsAt(state.supportSpanChars);
    state.supportUnitLimit = Math.min(state.supportUnitLimit, units.length);
    const kept = units.slice(0, state.supportUnitLimit);
    // entityListLimits names each list record or field that a rendering limit removed.
    const audit = {
      packVersion: PACK_VERSION,
      ...supportAudit({ ...support, unrenderable, units: kept }),
      entityListLimits: listLimited
    };
    const serialize = () => serializePack({
      entries,
      ranked,
      facts,
      claimSupport: { ...support, units: kept, audit },
      caseSnippets,
      candidateAnswer,
      itemLimit: state.itemLimit,
      factLimit: state.factLimit,
      caseSnippetLimit: state.caseSnippetLimit,
      summaryChars: state.summaryChars,
      caseSnippetChars: state.caseSnippetChars,
      urlLimit: state.urlLimit
    });
    // Entity-list coverage is measured on the serialized text after every cut. A gap adds the
    // neutral notice; the notice is a label line, so it never changes the measure.
    let text = serialize();
    audit.entityLists = measureEntityLists(support.lists, text);
    if (!audit.entityLists.complete && !audit.omitted.length) text = serialize();
    if (text.length <= maxChars) return { text, audit };
    if (BUDGET_STEPS.some((step) => step(state))) continue;
    const clipped = `${text.slice(0, Math.max(0, maxChars - 3))}...`;
    return { text: clipped, audit: { ...audit, entityLists: measureEntityLists(support.lists, clipped) } };
  }
}

export { EVIDENCE_PACK_MAX_CHARS };
