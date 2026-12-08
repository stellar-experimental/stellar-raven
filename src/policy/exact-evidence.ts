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

/**
 * One sentence per exact row, built from the call and the row: the operation, the row's own slug,
 * and its URL. A call with several exact rows gets several sentences, so "that row" always names
 * one row. Deduplicated and capped globally at MAX_EXACT_EVIDENCE_SENTENCES per execute run so
 * multi-call fanout cannot blow past client output caps. It states identity only. It makes no
 * claim about status, version, or date, which stay with the text the row returned.
 */
export function exactEvidenceSentences(exact: readonly ExactEvidenceCall[] | undefined): string {
  const seen = new Set<string>();
  const sentences: string[] = [];
  for (const call of exact ?? []) {
    for (const { key, url } of call.rows) {
      if (sentences.length >= MAX_EXACT_EVIDENCE_SENTENCES) break;
      const dedupKey = `${call.op}\u0000${key}\u0000${url ?? ""}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      const row = url ? `\`${key}\`, \`${url}\`` : `\`${key}\``;
      sentences.push(
        ` Exception: \`${call.op}\` returned the document the query names by identifier (${row}). That row is the document itself, not a candidate. State only what its returned text shows. A status or version line that is not in the returned text is unverified. The other rows stay candidates.`
      );
    }
    if (sentences.length >= MAX_EXACT_EVIDENCE_SENTENCES) break;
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
