---
id: ll-008
service: lumenloop
status: reported-upstream
discovered: 2026-07-03
evidence:
  - "2026-12-05 NG recheck: MoneyGram still places its 200-plus-country corporate footprint beside its Stellar cash conversion integration without rail scope or an as-of date. LOBSTR no longer matches the Indonesia filter."
  - live production execute 2026-07-03 (lumenloop.get_project on lobstr and moneygram; Solo scratchpad 521 follow-up, todo 826 comment 2224)
  - consumer-side workaround shipped in the goldens: q-crp-anchors-by-corridor concrete trap on the footprint conflation, q-eco-lobstr-wallet golden.notes caution (owned cases under eval/qa/corpus/battery/)
  - live re-verified 2026-07-06 (eval round todo 846): lobstr still operating_region ["Indonesia"] / based_in "Estonia"; moneygram description still "over 200 countries and territories" with no rail-vs-footprint distinction or as-of date
  - live re-verified 2026-07-10 (golden audit GT-10, Solo process 3230): MoneyGram still described with the 200+ corporate footprint, while current operator surfaces report 170+/174 cash coverage and separately label bank/mobile/card rails coming soon
  - GT-18 recurrence 2026-07-10: Soroswap resolves as Financial Protocols in Lumenloop while sibling Scout records use Protocol/Contract and DEX type fields
  - https://github.com/lumenloop/stellar-ecosystem-db/issues/3
recurrences:
  - date: 2026-12-08
    evidence: "2026-12-08 upstream chief routed MoneyGram description edit to research delegate (https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7506326738); live NG projects_get({project:'moneygram'}) still pairs 'over 200 countries and territories' with the SDF partnership."
  - date: 2026-12-05
    evidence: "2026-12-05T13:28:07.380Z NG projects_get(project=moneygram) returns the unqualified 200-plus-country profile. At 13:31:56.124Z, projects_search(query=Lobstr, match=words, limit=10) with region=indonesia returns ultra-stellar but not lobstr; region=estonia returns lobstr."
  - date: 2026-11-14
    evidence: "2026-11-14T02:36:36Z POST https://api.lumenloop.com/v1/tools/get_project: slug lobstr still returns based_in 'Estonia' with operating_region ['Indonesia']; slug moneygram still describes 'operating in over 200 countries and territories' with no Stellar-rail scope or date. Still reproduces."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:31:00.561897+00:00: still-repro. LOBSTR remains operating_region=[Indonesia], based_in=Estonia; MoneyGram description still uses over 200 countries and territories without Stellar-rail scope or as-of date. Current YAML agrees with both records. Soroswap taxonomy remains Financial Protocols; source-specific taxonomy is not itself an incorrect category. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL get_project lobstr,moneygram,soroswap; current YAML controls — LOBSTR Indonesia/Estonia unchanged; MoneyGram 200-country corporate description still unscoped; Soroswap category Financial Protocols remains source-specific. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-008."
  - date: 2026-08-11
    evidence: `lobstr` still reports operating_region ["Indonesia"] and based_in "Estonia"; `moneygram` still says "operating in over 200 countries and territories" without rail scope or an as-of date. Upstream stellar-ecosystem-db#3 remains open, with only the 2026-07-13 `kalepail` tracking comment and no maintainer activity.
---

## Finding

MoneyGram's NG profile puts its corporate reach of more than 200 countries and
territories beside its Stellar cash-to-crypto and crypto-to-cash integration.
It gives no separate Stellar-rail coverage, supported cash directions, or as-of
date. A reader can mistake the corporate footprint for Stellar cash availability.

## Evidence

On 2026-12-05, NG `projects_get({"project":"moneygram"})` returned the two claims
together. The committed `projects/moneygram.yaml` carries the same wording.
This check concerns the missing scope of the claim and does not set a current
country count.

The original LOBSTR region problem did not carry over to NG. The profile returns
`basedIn.value: "EE"`. A words search for LOBSTR returns the exact record with
`region: ["estonia"]` and excludes it with `region: ["indonesia"]`. The older
region and taxonomy evidence remains in the history above.

## Recommendation

Give the corporate reach and the Stellar cash-in and cash-out coverage
separate scope and source dates in the MoneyGram profile. Link the operator's
current Stellar coverage source for the supported cash directions.
