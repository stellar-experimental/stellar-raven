---
id: ll-012
service: lumenloop
status: declined-upstream
disposition: "Accept upstream design boundary: broad RWA category discovery uses the curated real-world-assets topic filter (terms_list vocabulary), not a free-text ranking change or typed deployment-state schema. Note that the tag mixes live issuers with planned integrations (e.g., DTCC) and callers inspect detail records; WisdomTree directory token coverage was resolved and retired in ll-030 (improvements/resolved.json, 2026-12-11), while CRDT article-recall history stays documented here."
discovered: 2026-07-10
evidence:
  - "2026-12-05 NG recheck: the real-world-assets project tag recovers Benji, WisdomTree, Figure, Spiko and Etherfuse. The original broad query still misses them in its first 20 default or forced-meaning hits, and NG gives no typed product deployment state."
  - live broad search_directory query for real-world assets returned 10 rows
  - broad results included planned DTCC while omitting several primary-confirmed live issuers/products
  - exact-name probes could retrieve Benji, WisdomTree, Figure, Spiko, and Etherfuse records
  - Solo scratchpad 575 GT-11 primary process 3231
  - https://github.com/lumenloop/lumenloop-backend/issues/29
  - "2026-12-08 upstream declined broad free-text ranking and typed deployment-state ask in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7506329731 (pointing to the real-world-assets topic filter)."
recurrences:
  - date: 2026-12-05
    evidence: "2026-12-05T13:30:27.976Z NG projects_search(terms=[real-world-assets],limit=50) returned 61 total and all five issuer controls on the first page alongside planned DTCC. Broad default and forced-meaning project searches still missed those controls. DTCC describes H1 2027 in prose."
  - date: 2026-11-20
    evidence: "POST /v1/tools/search_directory {query: 'real-world assets', limit: 10} still returns agama, archax, borderdollar, centrifuge, dtcc ahead of major live issuers; issue #29 remains open."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:31:18.444931+00:00: still-repro. Original real-world assets limit10 returns agama, archax, borderdollar, centrifuge, dtcc, jumpa, legasi, mystic, neko, neovestor; it omits the five named controls, which exact-name calls recover. Broad records lack typed product deployment state. CRDT/CRDYX article title searches are empty; the August14 semantic trigger returns 24 rows without either ticker. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL search_directory real-world assets,limit10; exact Benji/WisdomTree/Figure/Spiko/Etherfuse; CRDT/CRDYX article searches — Original broad query includes DTCC and misses headline exact-name records; no typed product deployment state. Exact queries recover named issuers. CRDT/CRDYX article searches empty and directory searches semantic neighbors. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-012."
  - date: 2026-08-11
    evidence: "Broad RWA search still omits five exact-name records and lacks product state; issue #29 remains open."
  - date: 2026-08-14
    evidence: "Content-absence instance for a live RWA product. lumenloop.search_content_semantic('WisdomTree CRDT tokenized private credit fund on Stellar', types articles/research/av/events, limit 6) returned 24 rows and no CRDT or CRDYX row. lumenloop.search_documents({collection:'articles', query:'CRDT'}) and the same call for 'CRDYX' each returned zero items. lumenloop.get_project({slug:'wisdomtree'}) returns only the WisdomTree Prime record, with empty mainnet.tokens. scout.searchResearch for both terms returned no exact match. The product is canonically confirmed: WisdomTree IR release 2025-09-12, the SEC prospectus, and https://stellar.wisdomtree.com/.well-known/stellar.toml. Issue #29 remains open."
  - date: 2026-10-09
    evidence: "Public Lumenloop directory searches for CRDT and CRDYX each return 0 projects. WisdomTree returns one issuer record. The issuer TOML names CRDT, anchored to the CRDYX fund. This confirms the exact-product gap recorded on 2026-08-14. The public search differs from search_directory; the authenticated API returned HTTP 401 without a key."
---

## Finding

NG can retrieve the named live RWA issuers through its curated
`real-world-assets` tag. The broad natural-language query still misses those
issuers on its first page. The tagged list mixes live issuers with planned
integrations and has no typed, product-level Stellar deployment state.

## Evidence

On 2026-12-05, `projects_search({"terms":["real-world-assets"],"limit":50})`
returned 61 matches in total. Its first page includes Benji, WisdomTree,
Figure, Spiko and Etherfuse, as well as DTCC. The original query
`"real-world assets on Stellar"` at limit 20 omits all five controls with
both default matching and explicit `match: "meaning"`. A more specific
meaning query for tokenized treasury funds and issuers finds Spiko,
Etherfuse and Benji.

DTCC's exact profile describes expected H1 2027 availability in prose.
The tag results provide no typed deployment state, source date or product-level
basis for comparing this plan with assets already issued. WisdomTree directory
token coverage was resolved and retired in `ll-030` (`improvements/resolved.json`,
2026-12-11); the separate CRDT launch-release article did not surface in keyless
`documents_search` on 2026-12-11 (`lumenloop/lumenloop-ng#5627#issuecomment-7607761920`).

## Recommendation

Return a product's Stellar deployment state, as-of date and source. Test
broad discovery against the curated RWA tag and exact profiles, including
live products and planned DTCC coverage.
