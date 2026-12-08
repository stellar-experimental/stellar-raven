/**
 * Host guidance for a candidate-lane call whose result held the document the query names by
 * identifier (see `exactRowsOf` in src/executor/providers.ts). It adds one generated exception to
 * the CANDIDATE EVIDENCE block and changes nothing when no call carries an exact row.
 */

/** A candidate-lane call whose result held the document the query names by identifier. */
export type ExactEvidenceCall = {
  op: string;
  rows: Array<{ key: string; url?: string }>;
};

export const MAX_EXACT_EVIDENCE_SENTENCES = 5;
const MAX_EXACT_KEY_CHARS = 96;

function boundExactKey(key: string): string {
  const cleaned = key.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  if (cleaned.length <= MAX_EXACT_KEY_CHARS) return cleaned;
  return `${cleaned.slice(0, MAX_EXACT_KEY_CHARS - 3)}...`;
}

/**
 * One row notice per exact row, built from the call and the row: the operation, the row's own slug,
 * and its URL. A call with several exact rows gets several row notices, so "that row" always names
 * one row. Deduplicated and capped globally at MAX_EXACT_EVIDENCE_SENTENCES row notices per execute
 * run so multi-call fanout cannot blow past client output caps; additional unique matches are noted
 * without mislabelling them as candidates. It states identity only. It makes no claim about
 * status, version, or date, which stay with the text the row returned.
 */
export function exactEvidenceSentences(exact: readonly ExactEvidenceCall[] | undefined): string {
  const seen = new Set<string>();
  const uniqueRows: Array<{ op: string; key: string; url?: string }> = [];
  for (const call of exact ?? []) {
    for (const { key, url } of call.rows) {
      const dedupKey = `${call.op}\u0000${key}\u0000${url ?? ""}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      uniqueRows.push({ op: call.op, key, url });
    }
  }
  const shown = uniqueRows.slice(0, MAX_EXACT_EVIDENCE_SENTENCES);
  const omitted = uniqueRows.length - shown.length;
  const othersClause =
    uniqueRows.length > 1
      ? "Any other non-exact rows stay candidates."
      : "The other rows stay candidates.";
  const sentences = shown.map(({ op, key, url }) => {
    const boundedKey = boundExactKey(key);
    const row = url ? `\`${boundedKey}\`, \`${url}\`` : `\`${boundedKey}\``;
    return ` Exception: \`${op}\` returned the document the query names by identifier (${row}). That row is the document itself, not a candidate. State only what its returned text shows. A status or version line that is not in the returned text is unverified. ${othersClause}`;
  });
  if (omitted > 0) {
    sentences.push(
      ` (${omitted} additional exact match${omitted === 1 ? "" : "es"} omitted here; inspect the returned rows directly for omitted identifiers — SOURCE METADATA/BASIS also caps exact markers at 5 per call and may omit calls to fit.)`
    );
  }
  return sentences.join("");
}

/**
 * The candidate block with its exception appended. An empty block (no candidate call, or the
 * build-stage suppression) stays empty, and a block with no exact row is returned unchanged.
 */
export function withExactEvidence(candidateBlock: string, exact: readonly ExactEvidenceCall[] | undefined): string {
  return candidateBlock === "" ? "" : `${candidateBlock}${exactEvidenceSentences(exact)}`;
}
