---
id: ll-013
service: lumenloop
status: reported-upstream
discovered: 2026-07-10
evidence:
  - "2026-12-05 NG recheck: funding_search reports separate award status and USD amount, including Blend's $50,000 award. LOBSTR's project profile still labels its $267,462.64 paid total as awarded. Official SCF reports $232,000 awarded and $267,462.64 paid."
  - "Coordinator published the new LOBSTR awarded-versus-paid evidence and verified the posted body: https://github.com/lumenloop/lumenloop-backend/issues/26#issuecomment-5707452339"
  - https://github.com/lumenloop/lumenloop-backend/issues/26
  - live lumenloop.get_scf_submissions({slug:"blend"}) response asOf 2026-07-10
  - current official SCF Blend submission/project payload fetched independently the same day
  - Solo scratchpad 575 GT-14 primary process 3239 and independent blind process 3242
  - GT-17 recurrence: RWA semantic results required official-page checks to distinguish Awarded from Test Transaction, Ready for Payment, and Information Collection
  - GT-18 recurrence: Soroswap returned four correct linked rows, but official pages were still required to establish Awarded status, exact amount semantics, and three numbered rounds versus four awards
  - GT-38 recurrence: Aquarius submissions exposed four bare budgets totaling $391K without statuses while the project summary returned the three-Awarded-row $291K basis; Blend and Soroswap still required official status/paid fields
  - GT-37 recurrence: oracle/passkey/payroll rows exposed populated budgets without awarded/paid status, including partial-payment and non-awarded fixtures
recurrences:
  - date: 2026-12-05
    evidence: "2026-12-05T13:30:31.518Z NG projects_get with project lobstr and fundingRecords returned SCF totalAwardedUsd and totalPaidUsd both 267462.64. At 13:32:07.463Z the official SCF project payload returned totalAwarded 232000 and totalPaid 267462.64. NG funding_search attributes the 35462.64 difference to the legacy round 2 award, whose source row has no budget. NG also has no per-submission paid amount."
  - date: 2026-11-14
    evidence: "2026-11-14T02:36:36Z POST https://api.lumenloop.com/v1/tools/get_scf_submissions {slug:'blend'} returns one row (recRSgNDEycVg2xG8, round 'Liquidity Award - '24 Q1', award_type 'Liquidity Award', budget '50000'). Row keys: application, architecture_url, award_type, budget, category, description, github_url, linked_project_slug, linked_project_slugs, project, round, round_number, slug, submission_url, title, website. No award status, awarded or paid amount, currency, amount basis, source URL or as-of. Still reproduces."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:31:05.685224+00:00: still-repro. Blend submission still exposes budget=50000 with no normalized currency/awardStatus/awardedAmount/paidAmount/basis fields. Aquarius4 and Soroswap4 share the structured gap, even where application prose says Awarded. LOBSTR awarded_total=267463 still equals rounded official totalPaid=267462.64 rather than totalAwarded=232000 in the fresh SCF project payload. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL get_scf_submissions blend,aquarius,soroswap,lobstr; get_project lobstr; public SCF LOBSTR page — Blend bare budget50000 lacks currency/status/paid basis. Aquarius4/Soroswap4 rows share gap. LOBSTR awarded_total267463 still equals rounded primary totalPaid267462.64 rather than totalAwarded232000. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-013."
  - date: 2026-09-17
    evidence: "Independent live LOBSTR check: get_project({slug:lobstr}) returns scf.awarded_total 267463, matching the rounded public SCF totalPaid 267462.64, while totalAwarded is 232000. The public project payload and the 2026-05-21 archive expose both bases. See research/audits/2026-09-17-routing-audit/golden-and-pipeline-review.md."
  - date: 2026-07-10
    evidence: GT-38 primary/blind probes reproduced bare-budget ambiguity across Aquarius, Blend, and Soroswap, including a Pending Aquarius row with a populated budget
  - date: 2026-07-10
    evidence: GT-37 primary/blind probes broadened the recurrence to Band, SocketFi, PayZoll, Reflector, CodeLnPay, partial-payment rows, and non-awarded rows with populated budgets
  - date: 2026-07-10
    evidence: GT-40 aggregate reconciliation confirmed that bare submission budgets cannot resolve reconstructed, round-ledger, project-record, awarded, or paid lifetime totals
  - date: 2026-07-11
    evidence: P4 Lane X observed successful exact-slug submission lookups whose rows retained linked_project_slug:null while Decaf used linked_project_slugs:["decaf"]; an unambiguous successful lookup therefore still cannot provide a stable primary project join or amount/status semantics. solo://proj/49/scratchpad/super-corpus-rebuild--585
  - date: 2026-08-11
    evidence: "Live Blend output still exposes bare budget without award, payment, currency, or basis fields; issue #26 remains open."
---

## Finding

NG distinguishes approved awards from funding status on submission rows.
LOBSTR's project profile still labels the same $267,462.64 as awarded and
paid. The official SCF project record reports $232,000 awarded and
$267,462.64 paid. Individual NG funding rows provide no paid amount to help
callers reconcile the two totals.

## Evidence

On 2026-12-05, `funding_search({"project":"blend"})` returned
`status: "awarded"`, `awarded: true`, and `totalAwardedUsd: 50000` for
`recRSgNDEycVg2xG8`. Aquarius's pending row has a null award amount, and
Soroswap's four awarded rows carry their individual amounts.

`projects_get({"project":"lobstr","include":["fundingRecords"]})` returned
the same number under `totalAwardedUsd` and `totalPaidUsd`. The LOBSTR
submission search attaches $35,462.64 to legacy round 2 as approved.
The [official SCF project](https://communityfund.stellar.org/project/lobstr-gcn)
reports $232,000 awarded and $267,462.64 paid. Its round 2 submission has no
published budget in that project payload.

## Recommendation

Preserve the official awarded and paid bases separately at project level.
Return the paid amount where the source publishes it for a submission. Keep
unknown approved amounts explicit, and test the LOBSTR legacy award where
the public project totals differ.
