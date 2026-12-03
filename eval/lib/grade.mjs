/**
 * grade.mjs — pure grading logic for the search-routing eval.
 * No I/O, no imports from src/ — unit-testable standalone (see eval/self-test.mjs).
 */

/** Known card/id prefixes → catalog namespace. Longest-prefix-first matching. */
const CARD_PREFIXES = [
  ["stellar_docs_", "stellarDocs"],
  ["stellar_light_", "scout"],
  ["stellardocs_", "stellarDocs"],
  ["lumenloop_", "lumenloop"],
  ["scout_", "scout"],
  ["skills_", "skills"],
];

/** Canonicalize a card/entry id: lowercase, unify [-. ] separators to "_". */
export function canonToken(s) {
  return String(s).toLowerCase().replace(/[-.\s]+/g, "_");
}

/**
 * Split a canonical token into { service, op }. E.g.:
 *   "lumenloop_search_directory"  -> { service: "lumenloop",   op: "search_directory" }
 *   "stellar_docs_mcp"            -> { service: "stellarDocs", op: "mcp" }
 *   "scout.projects" (canon'd)    -> { service: "scout",       op: "projects" }
 * Unknown prefix -> { service: null, op: token }.
 */
export function splitCard(token) {
  const t = canonToken(token);
  for (const [prefix, service] of CARD_PREFIXES) {
    if (t.startsWith(prefix)) return { service, op: t.slice(prefix.length) };
  }
  return { service: null, op: t };
}

/**
 * Closed, reviewed V1 -> NG card alias table for retired Lumenloop operations (ADR-0013). Corpus
 * labels under the read-only `eval/corpus/` keep their V1 names; grading resolves them here so
 * each label binds to the NG operation that replaced it. Keys and values are canonical tokens.
 * A V1 card absent from this table stays unbound and fails `findUnboundRoutingCards`, so a
 * dropped operation (`list_research`, `get_related_projects`) can never bind by accident.
 * Two targets, `documents_get` and `terms_list`, are exposed but `searchable: false`; see
 * `classifyCardBinding` and `rankableCards` for how such a card is graded.
 */
export const RETIRED_CARD_ALIASES = Object.freeze({
  lumenloop_search_directory: "lumenloop_projects_search",
  lumenloop_find_similar_projects_semantic: "lumenloop_projects_search",
  lumenloop_get_project: "lumenloop_projects_get",
  lumenloop_search_content_semantic: "lumenloop_documents_search",
  lumenloop_find_content_about_project: "lumenloop_documents_search",
  lumenloop_find_content_by_entity: "lumenloop_documents_search",
  lumenloop_find_av_passages: "lumenloop_documents_search",
  lumenloop_list_documents: "lumenloop_documents_search",
  lumenloop_search_documents: "lumenloop_documents_search",
  lumenloop_get_document: "lumenloop_documents_get",
  lumenloop_get_scf_submissions: "lumenloop_funding_search",
  lumenloop_find_similar_scf_submissions: "lumenloop_funding_search",
  lumenloop_get_categories: "lumenloop_terms_list",
  lumenloop_get_regions: "lumenloop_terms_list",
  lumenloop_get_tags_vocabulary: "lumenloop_terms_list",
  lumenloop_get_project_tags_vocabulary: "lumenloop_terms_list",
});

/** Resolve a card label through `RETIRED_CARD_ALIASES`; returns a canonical token. */
export function resolveCardAlias(card) {
  const t = canonToken(card);
  return Object.hasOwn(RETIRED_CARD_ALIASES, t) ? RETIRED_CARD_ALIASES[t] : t;
}

/** Exact card-id match after applying the retired-card aliases and the card-prefix mapping. */
export function cardMatchesExact(expectedCard, hit) {
  const expected = splitCard(resolveCardAlias(expectedCard));
  if (!expected.service || canonToken(expected.service) !== canonToken(hit.service)) return false;
  if (hit.service === "skills") {
    return expected.op === canonToken(hit.id.split("#", 1)[0].split(".").at(-1));
  }
  const hitCanon = canonToken(hit.id);
  const hitService = canonToken(hit.service);
  const hitOp = hitCanon.startsWith(hitService + "_")
    ? hitCanon.slice(hitService.length + 1)
    : splitCard(hit.id).op;
  return expected.op === hitOp;
}

/**
 * Tolerant card match between an expected card label (raven-next naming, e.g.
 * "scout_projects") and a catalog hit (id "scout.searchProjects", service "scout"). A retired
 * label first resolves through `RETIRED_CARD_ALIASES`. Rules, documented:
 *   1. Full canonical equality (separators unified, case-insensitive).
 *   2. Same service (expected card's prefix vs. hit.service) AND op names equal.
 *   3. Same service AND one op name contains the other, when the shorter op is
 *      >= 4 chars (tolerates "projects" vs "list_projects"; guards against
 *      trivial substrings like "get").
 *   4. Same service AND a `<noun>_detail` card matches a `get_<noun>` or
 *      `get<noun>` operation by name (e.g. `scout_hackathon_detail` ->
 *      `scout.getHackathon`, `scout_skill_detail` -> `scout.getSkill`).
 */
export function cardMatches(card, hit) {
  const expectedCard = resolveCardAlias(card);
  if (cardMatchesExact(expectedCard, hit)) return true;
  const exp = canonToken(expectedCard);
  const hitCanon = canonToken(hit.id);
  if (exp === hitCanon) return true;
  const e = splitCard(expectedCard);
  const eService = e.service ? canonToken(e.service) : null;
  if (!eService) return false;
  const hitService = canonToken(hit.service);
  const hitOp = hitCanon.startsWith(hitService + "_")
    ? hitCanon.slice(hitService.length + 1)
    : splitCard(hit.id).op;
  if (eService !== hitService) return false;
  if (e.op === hitOp) return true;
  const [shorter, longer] = e.op.length <= hitOp.length ? [e.op, hitOp] : [hitOp, e.op];
  if (shorter.length >= 4 && longer.includes(shorter)) return true;
  if (e.op.endsWith("_detail")) {
    const noun = e.op.slice(0, -"_detail".length);
    if (/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(noun)) {
      return hitOp === `get_${noun}` || hitOp === `get${noun.replace(/_/g, "")}`;
    }
  }
  return false;
}

/** Service-only cards are outside the operation-level card@5 metric. */
export function isServiceLevelCard(card) {
  return splitCard(card).op === "mcp";
}

/** General-web service prefixes outside this catalog (never surfaceable in search). */
const EXTERNAL_CARD_PREFIXES = ["perplexity_", "parallel_"];

/** True when a card belongs to a documented out-of-catalog general-web service. */
export function isExternalServiceCard(card) {
  const c = canonToken(card);
  return EXTERNAL_CARD_PREFIXES.some((prefix) => c.startsWith(prefix));
}

function searchableEntriesOf(entries) {
  return entries.filter((e) => e.searchable !== false && e.kind !== "skill-section");
}

/** Exposed operations that search never returns (`searchable: false`, ADR-0013). */
function unsearchableOperationsOf(entries) {
  return entries.filter((e) => e.searchable === false && e.kind === "operation");
}

function classifyCardBindingIn(card, searchable, unsearchable) {
  if (isExternalServiceCard(card)) return "external";
  const { service } = splitCard(resolveCardAlias(card));
  if (!service) return null;
  if (isServiceLevelCard(card)) {
    const svcCanon = canonToken(service);
    return searchable.some((e) => canonToken(e.service) === svcCanon) ? "service" : null;
  }
  if (searchable.some((e) => cardMatches(card, e))) return "operation";
  // Only a reviewed retired-card alias may bind to a searchable:false operation; any other card
  // naming a hidden operation stays unbound so its author has to notice.
  if (!Object.hasOwn(RETIRED_CARD_ALIASES, canonToken(card))) return null;
  return unsearchable.some((e) => cardMatchesExact(card, e)) ? "unsearchable" : null;
}

/**
 * Classify how a routing card binds to catalog entries:
 *   - "external"     — documented general-web prefix outside this catalog (`perplexity_*`, `parallel_*`)
 *   - "service"      — `<service>_mcp` card whose service exists among searchable entries
 *   - "operation"    — matches at least one searchable non-section entry via `cardMatches`
 *   - "unsearchable" — a `RETIRED_CARD_ALIASES` card whose target is an exposed
 *                      `searchable: false` operation; it binds the case to the catalog but
 *                      search can never rank it
 *   - null           — unbound (unknown prefix, missing service, or zero matching operations)
 */
export function classifyCardBinding(card, entries) {
  return classifyCardBindingIn(card, searchableEntriesOf(entries), unsearchableOperationsOf(entries));
}

/**
 * The expected cards that a top-k search rank can grade: drops retired-alias cards bound only to
 * an exposed `searchable: false` operation. Such a card can never appear in a search page, so it is outside
 * the card@5 metric for the same reason a service-level card is. The case still counts in top-k.
 */
export function rankableCards(cards, entries) {
  if (!Array.isArray(cards)) return cards;
  const searchable = searchableEntriesOf(entries);
  const unsearchable = unsearchableOperationsOf(entries);
  return cards.filter((card) => classifyCardBindingIn(card, searchable, unsearchable) !== "unsearchable");
}

/**
 * Find any unbound card, missing/empty card list, or case whose expected_cards lack any
 * catalog-bound card. Reports only lane name, case index, card index, and reason — never
 * a case id, question, or card label — so failures stay safe in logs.
 */
export function findUnboundRoutingCards(cases, entries, { lane = "routing" } = {}) {
  const searchable = searchableEntriesOf(entries);
  const unsearchable = unsearchableOperationsOf(entries);
  const failures = [];
  cases.forEach((c, caseIndex) => {
    if (!Array.isArray(c.expected_cards) || c.expected_cards.length === 0) {
      failures.push({ lane, caseIndex, cardIndex: null, reason: "no-cards" });
      return;
    }
    let hasCatalogBinding = false;
    c.expected_cards.forEach((card, cardIndex) => {
      const binding = classifyCardBindingIn(card, searchable, unsearchable);
      if (binding === null) {
        failures.push({ lane, caseIndex, cardIndex, reason: "unbound" });
      } else if (binding === "service" || binding === "operation" || binding === "unsearchable") {
        hasCatalogBinding = true;
      }
    });
    if (!hasCatalogBinding) {
      failures.push({ lane, caseIndex, cardIndex: null, reason: "no-catalog-card" });
    }
  });
  return failures;
}

/**
 * Grade one case against its top-5 hits. Returns `{ top1, top3, top5, cardHit5 }` (strict against
 * `expectedService`; `cardHit5` is null when no operation-level expected card exists). When
 * `expectedAny` is non-empty, also adds `{ any1, any3, any5 }` without altering strict fields.
 */
export function gradeCase(hits, expectedService, expectedCards, expectedAny) {
  const svc = (h) => h.service === expectedService;
  const top1 = hits.length > 0 && svc(hits[0]);
  const top3 = hits.slice(0, 3).some(svc);
  const top5 = hits.slice(0, 5).some(svc);
  let cardHit5 = null;
  if (Array.isArray(expectedCards) && expectedCards.length > 0) {
    // Service-level cards name no operation. Top-k already measures their service.
    const opCards = expectedCards.filter((c) => !isServiceLevelCard(c));
    if (opCards.length > 0) {
      cardHit5 = hits.slice(0, 5).some((h) => opCards.some((c) => cardMatches(c, h)));
    }
  }
  const result = { top1, top3, top5, cardHit5 };
  if (Array.isArray(expectedAny) && expectedAny.length > 0) {
    const anySvc = (h) => expectedAny.includes(h.service);
    result.any1 = hits.length > 0 && anySvc(hits[0]);
    result.any3 = hits.slice(0, 3).some(anySvc);
    result.any5 = hits.slice(0, 5).some(anySvc);
  }
  return result;
}

/**
 * Aggregate per-case results into overall + per-service rates.
 * results: [{ expected_service, top1, top3, top5, cardHit5 }]
 */
export function aggregate(results) {
  const mk = () => ({ n: 0, top1: 0, top3: 0, top5: 0, cardN: 0, cardHit5: 0 });
  const overall = mk();
  const perService = {};
  for (const r of results) {
    const buckets = [overall, (perService[r.expected_service] ??= mk())];
    for (const b of buckets) {
      b.n += 1;
      if (r.top1) b.top1 += 1;
      if (r.top3) b.top3 += 1;
      if (r.top5) b.top5 += 1;
      if (r.cardHit5 !== null && r.cardHit5 !== undefined) {
        b.cardN += 1;
        if (r.cardHit5) b.cardHit5 += 1;
      }
    }
  }
  return { overall, perService };
}

const pct = (num, den) => (den === 0 ? "n/a" : `${((100 * num) / den).toFixed(1)}%`);

/** Rows suitable for console.table: one per service + Overall. */
export function tableRows({ overall, perService }) {
  const row = (name, b) => ({
    scope: name,
    cases: b.n,
    "top-1": pct(b.top1, b.n),
    "top-3": pct(b.top3, b.n),
    "top-5": pct(b.top5, b.n),
    "card@5": `${pct(b.cardHit5, b.cardN)} (${b.cardN})`,
  });
  const rows = Object.keys(perService).sort().map((s) => row(s, perService[s]));
  rows.push(row("OVERALL", overall));
  return rows;
}
