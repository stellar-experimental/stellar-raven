/**
 * Shared parser for model-visible `execute` tool results across `eval/qa/` readers.
 *
 * Splits the returned result body from host-owned provenance, truncation, advisory,
 * and console sections so every eval reader agrees on:
 *   - where the model-returned body ends (excluding MCP/Demo advisory footers),
 *   - whether the result body itself was truncated (ignoring clipped console logs),
 *   - which artifact handles were issued by host-owned notices rather than model text.
 */

const ANSI_ESCAPE_RE = /\u001b\[[0-9;]*m/g;
const UUID_RE = /^[0-9a-f-]{36}$/;

export const LEADING_TRUNCATION_RE =
  /^\[TRUNCATED ~\d+ tok -> \d+; artifact=([0-9a-f-]{36}|absent|skipped); see SOURCE BASIS at end\](?:\n|$)/;
const SOURCE_BASIS_RE = /(?:^|\n)--- SOURCE BASIS ---(?:\s|$)/;
// Host provenance sidecar on untruncated results (src/policy/source-basis.ts).
// Does not signal a loss boundary or set `truncated`, unlike SOURCE BASIS.
const SOURCE_METADATA_RE = /(?:^|\n)--- SOURCE METADATA ---(?:\s|$)/;
const LEGACY_TRUNCATION_RE = /(?:^|\n)--- TRUNCATED ---(?:\s|$)/;
// Host-appended advisory/recovery/checkpoint footers (src/mcp/tools.ts, src/demo/tools.ts,
// src/policy/evidence-checkpoint.ts) plus standalone CORROBORATION_GUARD when emitted
// without a preceding header. Matches the escaped host-marker set in src/policy/source-basis.ts.
const HOST_FOOTER_RE =
  /\n\n(?:--- (?:EVIDENCE RECOVERY|SERVICE ERRORS|INCONCLUSIVE SERVICE OUTCOMES|CANDIDATE EVIDENCE|PRIOR-ART CANDIDATES|EVIDENCE CHECKPOINT|host evidence summary|demo advisory) ---(?:\n|$)|Audit, incident, governance and standards-authorship claims are fact only when Stellar Docs, a skill or a primary record a result returned\b)/;
export const CONSOLE_HEADER_RE = /\n\n--- console \(\d+(?: lines)?\) ---(?:\n|$)/;
const SOURCE_BASIS_ARTIFACT_HANDLE_RE = /^artifact: id=([0-9a-f-]{36})(?:[\s)]|$)/gm;

function stripAnsi(value) {
  return String(value ?? "").replace(ANSI_ESCAPE_RE, "");
}

function matchIndex(re, haystack) {
  const match = re.exec(haystack);
  return match ? match.index : -1;
}

export function splitExecuteResult(result) {
  const text = stripAnsi(result);
  const leadingMatch = LEADING_TRUNCATION_RE.exec(text);
  const bodyStart = leadingMatch ? leadingMatch[0].length : 0;
  const leadingArtifactId = leadingMatch && UUID_RE.test(leadingMatch[1]) ? leadingMatch[1] : null;
  const consoleAt = matchIndex(CONSOLE_HEADER_RE, text);
  // Result-boundary markers only live before the console block; a clipped
  // console log carries its own `--- TRUNCATED --- console output was ...`
  // footer and must not mark an untruncated result body as truncated.
  const beforeConsole = consoleAt >= 0 ? text.slice(0, consoleAt) : text;
  const sourceBasisAt = matchIndex(SOURCE_BASIS_RE, beforeConsole);
  const sourceMetadataAt = matchIndex(SOURCE_METADATA_RE, beforeConsole);
  const legacyTruncationAt = matchIndex(LEGACY_TRUNCATION_RE, beforeConsole);
  const hostFooterAt = matchIndex(HOST_FOOTER_RE, beforeConsole);
  const bodyEnd = [sourceBasisAt, sourceMetadataAt, legacyTruncationAt, hostFooterAt, consoleAt]
    .filter((index) => index >= bodyStart)
    .reduce((earliest, index) => Math.min(earliest, index), text.length);

  const sectionEnd = (start) => {
    if (start < 0) return -1;
    const afterStart = beforeConsole.slice(start + 2);
    const nextHeaderOffset = afterStart.indexOf("\n\n--- ");
    const nextHeaderAt = nextHeaderOffset >= 0 ? start + 2 + nextHeaderOffset : -1;
    const nextFooterMatch = HOST_FOOTER_RE.exec(afterStart);
    const nextFooterAt = nextFooterMatch ? start + 2 + nextFooterMatch.index : -1;
    const candidates = [nextHeaderAt, nextFooterAt, consoleAt].filter((index) => index > start);
    return candidates.length ? Math.min(...candidates) : beforeConsole.length;
  };

  const sliceSection = (start) => {
    if (start < 0) return "";
    const contentStart = text[start] === "\n" ? start + 1 : start;
    return text.slice(contentStart, sectionEnd(start));
  };

  return {
    body: text.slice(bodyStart, bodyEnd),
    beforeConsole,
    sourceBasis: sliceSection(sourceBasisAt),
    sourceMetadata: sliceSection(sourceMetadataAt),
    legacyTruncation: sliceSection(legacyTruncationAt),
    leadingArtifactId,
    truncated: leadingMatch !== null || sourceBasisAt >= 0 || legacyTruncationAt >= 0
  };
}

/** Extract artifact UUIDs emitted strictly by host-owned truncation notices / SOURCE BASIS lines. */
export function extractHostArtifactHandles(partsOrResult) {
  const parts = typeof partsOrResult === "string" ? splitExecuteResult(partsOrResult) : partsOrResult;
  const handles = new Set();
  if (parts?.leadingArtifactId) handles.add(parts.leadingArtifactId);
  if (parts?.sourceBasis) {
    for (const match of parts.sourceBasis.matchAll(SOURCE_BASIS_ARTIFACT_HANDLE_RE)) {
      handles.add(match[1]);
    }
  }
  return handles;
}
