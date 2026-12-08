---
id: ll-014
service: lumenloop
status: declined-upstream
disposition: "Accept upstream design boundary: NG meaning and similarity rows expose match.via and score without row-level evidence spans or transcript passages. Raven surfaces match.via via the host unverified-match caveat and does not re-request spans."
discovered: 2026-07-10
evidence:
  - "2026-12-05 NG recheck: exact Soroswap project coverage is available and meaning/like hits say how they matched. Meaning hits still carry no supporting span or other evidence identifying what matched."
  - live Soroswap project-content retrieval returned mixed valid and adjacent/false-positive rows across content types
  - repeated Soroswap semantic-similarity calls changed from an empty result to a ranked list during the same audit
  - Solo scratchpad 575 GT-18 primary process 3249 and independent blind process 3252
  - https://github.com/lumenloop/lumenloop-backend/issues/30 (filed 2026-07-13)
  - "2026-12-08 upstream declined row-level spans and transcript passages in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7506329731."
recurrences:
  - date: 2026-12-07
    evidence: "2026-12-07T01:37Z live NG check on api.lumenloop.dev: projects_search({like:'soroswap',limit:6}) returned rank 4 aquarius (match.score 0.5195) ahead of rank 5 noether (0.6173) and rank 6 sushi (0.6037), confirming match.score reflects semantic closeness rather than final rank order (which combines co-coverage and topic weighting per lumenloop-ng#5792). Meaning and like rows still omit a supporting span or matched-entity provenance; upstream issue #30 remains open."
  - date: 2026-12-05
    evidence: "2026-12-05T13:28:08Z NG documents_search(project=soroswap) and documents_search(query=Soroswap,match=meaning) separated linked coverage from semantic hits. Meaning match objects carried via and score without a matched span."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:31:17.186850+00:00: still-repro. Soroswap project-content returns exact articles690/692 and unrelated/adjacent candidates, including contaminated proposals192/195/196. Rows lack per-result match class and evidence span. __truncated is an output-size warning, not relevance provenance. Repeat calls agree; both similarity calls return the same five neighbors, so historical empty-to-list instability was not reproduced today. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL find_content_about_project {slug:soroswap,limit:10}; semantic and similarity controls — Mixed exact Soroswap and adjacent content, including unrelated proposal payload rows; no per-row match class/evidence span. __truncated warning exists but does not establish relevance. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-014."
  - date: 2026-08-11
    evidence: "Live Soroswap content retrieval still includes adjacent rows without match class or evidence span; issue #30 remains open."
---

## Finding

NG distinguishes linked Soroswap coverage from meaning results and similar
projects. Meaning rows expose a match class and semantic similarity score without a
supporting span or equivalent evidence showing what justified the hit.
Consumers still need to inspect the document to tell exact mentions from
topic adjacency.

## Evidence

On 2026-12-05, `documents_search({"project":"soroswap","limit":12})` returned
79 linked documents in total and `documents_search({"query":"Soroswap",
"match":"meaning","limit":12})` returned 12 ranked hits. The latter returned
`match.via: "meaning"` and `match.score` with no passage or matched span.
`projects_search({"like":"soroswap","limit":5})` also returned five
ranked neighbours with `match.via: "like"`. On live NG (re-checked 2026-12-07
with `limit: 6`), `match.score` is not monotonic with result order (rank 4
`aquarius` scores `0.5195` ahead of rank 5 `noether` at `0.6173` and rank 6
`sushi` at `0.6037`), because final ranking blends semantic closeness with
co-coverage and topic weighting, while the explicit project filter provides a
separate way to retrieve linked coverage.

## Recommendation

Add a source-qualified matched entity or span to the meaning result where it
can be published. For media where the text is unavailable, identify a
publishable summary or other source-backed context for the match.
