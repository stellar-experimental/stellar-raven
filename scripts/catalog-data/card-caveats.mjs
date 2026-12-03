/**
 * Protected caveats for compact search cards. A search card keeps the first
 * 220 characters of an operation's description, which drops a caveat stated
 * later in it. An entry here restates that caveat in one line, and the card
 * renderer keeps it inside the same 220 characters (src/mcp/tools.ts).
 *
 * Add an operation only when its full description already states the caveat
 * and a reader who misses it would state something false from a successful
 * result. The envelope and the server instructions already say that an empty
 * result is not absence and that a semantic row is a candidate: do not repeat
 * those here. Keys are exact exposed operation ids; the catalog builder fails
 * on an unknown key or an over-long line. The text never feeds search scoring.
 * src/catalog/types.ts holds the same length and one-line rule for manifest load.
 *
 * A card is also the only place search can show an operation it does not rank
 * (`searchable: false`, ADR-0013). The search card of the operation whose rows
 * lead to one names it with the argument to pass, because the argument is not
 * the row field's name (`documents_get({document: row.id})`).
 */
export const CARD_CAVEAT_MAX_CHARS = 135;

export const CARD_CAVEATS = Object.freeze({
  "lumenloop.documents_search":
    'Words sort newest: pass sort "relevance". Check match.via. Detail: documents_get({document: row.id}); vocab: terms_list({vocabulary}).',
  "lumenloop.knowledge_search":
    "Cite sourceUrl and check provenance: machine notes are agent-written. Empty proves nothing. Detail: knowledge_get({note: row.id}).",
  "lumenloop.projects_search":
    "A match.via meaning or like row is a lead, not identity. Vocab: terms_list({vocabulary}); detail: projects_get({project: row.slug}).",
  "scout.analyzeEcosystem":
    "gaps, developers and toolchain are supply-side and as-of dated: never demand or a headcount.",
  "scout.getHackathon":
    "Read placementRank with its track; never infer finishing place from list position. null means unranked.",
  "scout.getLeaderboard":
    "tvl null means no figure, never zero. issues is the open backlog, not activity.",
  "scout.getStablecoins":
    "Compare marketCapUSD, not raw supply across pegs. null is unmeasured, never zero; check basis.",
  "scout.listAudits":
    "No matching audit here does not mean unaudited. null finding counts are not extracted, not zero.",
  "scout.searchRepos":
    "repoScore, stars and rank are discovery metadata, not security, license, audit or production evidence."
});
