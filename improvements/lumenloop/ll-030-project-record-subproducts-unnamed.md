---
id: ll-030
service: lumenloop
status: reported-upstream
discovered: 2026-08-28
upstreamTitle: Lumenloop project records count sub-products without naming them
evidence:
  - 2026-09-08 fresh authenticated free calls reproduced the gap. `get_project({slug:"wisdomtree"})` returned the count with no CRDT or CRDYX, SHA-256 e2e0f203d8cfbcb4dd27827561c063d7cee62fcba59b9e066a8d40c6324fbe61. `search_directory({query:"CRDT",limit:10})` returned ten semantic matches without CRDT, SHA-256 7e0e151b23a8f790477ea5a0767db34242e01f7f87688319fdf18f727d3e594e. The original semantic query returned no CRDT or CRDYX string, SHA-256 a4220bac8134d21614d1b7af12994f3e1948ff32245eddde43ac5200f1963ac8.
  - eval/qa/results/2026-08-28T19-27-08-variantA.json row q-defi-wisdomtree-crdt
  - live re-execution 2026-08-28 lumenloop.get_project({slug:"wisdomtree"}) returns a 624-character WisdomTree Prime record stating "13 digital funds and a Gold token" with no CRDT or CRDYX substring
  - live re-execution 2026-08-28 lumenloop.search_directory({query:"CRDT"}) degrades to match_mode semantic and returns DTCC, Stellar Router SDK, Decentrio, OrbitCDP, and DeFarm
  - live re-execution 2026-08-28 lumenloop.search_content_semantic over CRDT/CRDYX returns about thirty rows and none names either ticker
  - live re-execution 2026-09-04T07:00:31.027Z through production Raven used the host-side LumenLoop credential without exposing it; all three original calls returned ok and reproduced the record-content gap
  - upstream issue filed 2026-09-09: https://github.com/lumenloop/lumenloop-backend/issues/44
recurrences:
  - date: 2026-12-08
    evidence: "2026-12-08 upstream chief routed WisdomTree parts addition to research delegate (https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7506326738); live NG projects_get({project:'wisdomtree',include:['tokens']}) still returns parts: [] and tokens.total: 0."
  - date: 2026-12-07
    evidence: "2026-12-07T01:37Z live NG check on api.lumenloop.dev: projects_get({project:'wisdomtree',include:['tokens']}) returns tokens.items: [] (total: 0) and item.description 'WisdomTree Prime is a retail financial app for investing in WisdomTree's tokenized digital funds and the WisdomTree Gold Token. The fund tokens are issued on several blockchains, including Stellar.' The historical '13 digital funds' count wording is gone, but no individual fund names or tickers (such as CRDT or CRDYX) appear anywhere in the project record or tokens list; upstream issue #44 remains open."
  - date: 2026-11-20
    evidence: "POST /v1/tools/get_project {slug: 'wisdomtree'} still omits CRDT and CRDYX; issue #44 remains open."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:31:03.210730+00:00: still-repro. WisdomTree record still counts 13 digital funds and Gold token but names no CRDT/CRDYX; mainnet.tokens empty and current YAML agrees. CRDT directory fallback is semantic neighbors. Exact original semantic query limit15 returns24 rows without either ticker. Fresh issuer TOML names CRDT anchored to CRDYX, so product existence is independently controlled. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL get_project wisdomtree; search_directory CRDT; original CRDT/CRDYX semantic query; issuer TOML — Record still says13 digital funds and Gold token, mainnet.tokens empty. Neither returned project nor semantic rows names CRDT/CRDYX. Issuer TOML remains positive product control. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-030."
  - date: 2026-09-04
    evidence: authenticated production Raven re-execution reproduced the exact defect. lumenloop.get_project({slug:"wisdomtree"}) returned the 13-digital-funds description with no CRDT or CRDYX substring. lumenloop.search_directory({query:"CRDT",limit:10}) returned match_mode semantic and ten adjacent rows, with no CRDT. lumenloop.search_content_semantic({query:"WisdomTree CRDT CRDYX private credit alternative income digital fund Stellar",limit:15}) returned 24 rows across six collections, with no CRDT or CRDYX substring.
  - date: 2026-10-09
    evidence: "The public WisdomTree project description and current projects/wisdomtree.yaml still count 13 digital funds without naming them. The source record has empty mainnet.tokens. The issuer TOML names CRDT, anchored to the CRDYX fund. This check covers the record description and source tokens, not the whole page or authenticated API."
---

## Finding

The `wisdomtree` project record describes the issuer's tokenized digital funds
and Gold Token without naming any individual fund. Historically (V1 through
2026-11-20), `get_project` stated "13 digital funds and a Gold token" with empty
`mainnet.tokens`; on NG (confirmed 2026-12-07), `projects_get` replaced the
explicit count with "WisdomTree's tokenized digital funds and the WisdomTree
Gold Token" while `tokens.items` remains empty (`total: 0`) and no individual
fund ticker (`CRDT`, `CRDYX`, etc.) is listed.

The tested project, directory, and semantic calls did not return the named fund.
The directory holds the issuer, but its returned record and token list do not
name the individual fund products.

This is not a recurrence of `ll-012`. `ll-012` covers weak recall in broad RWA
discovery and its live/planned state mixing; its 2026-08-14 recurrence already
records the CRDT content-absence instance. This finding covers the naming depth
inside a successfully retrieved project record (a record-content gap, not a
recall gap), so it takes its own id.

## Evidence

- Historical V1 (`get_project({slug: "wisdomtree"})`, confirmed 2026-11-09 and 2026-11-20): returned a WisdomTree Prime record stating "13 digital funds and a Gold token" with empty `mainnet.tokens` and no `CRDT` or `CRDYX` ticker; the [source YAML](https://github.com/lumenloop/stellar-ecosystem-db/blob/7dbb50cc54cfd2ed7c1c1d6bf1e25ac6a0bd406e/projects/wisdomtree.yaml) agreed.
- Live NG (2026-12-07): `projects_get({project: "wisdomtree", include: ["tokens"]})` returns `tokens: { items: [], total: 0 }` and a revised description referencing "WisdomTree's tokenized digital funds and the WisdomTree Gold Token" with still no `CRDT` or `CRDYX` ticker.
- Historical V1 `search_directory({query: "CRDT"})` degraded to semantic neighbors (DTCC, Stellar Router SDK, Decentrio, OrbitCDP, DeFarm), and `search_content_semantic` over CRDT/CRDYX returned rows with no per-fund ticker.
- Positive control: the [issuer TOML](https://stellar.wisdomtree.com/.well-known/stellar.toml) names `CRDT` anchored to the `CRDYX` fund.

## Recommendation

Expose the named sub-products or token tickers referenced by the project
description (via `tokens` or a `products[]` / `assets[]` array on the project
record). The alternative is to index one content row or knowledge note per
named fund, so search can reach it.

The exact issuer and SAC addresses that a fund question also needs are owned
elsewhere. This recommendation deliberately stops at naming the fund.
