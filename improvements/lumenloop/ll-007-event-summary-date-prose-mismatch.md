---
id: ll-007
service: lumenloop
status: reported-upstream
discovered: 2026-07-03
evidence:
  - "2026-12-05 NG recheck: Bhopal and Jabalpur no longer report July 27. Jaipur details and current Luma schedule agree on August 21–25, but NG still serves its Jaipur title under the Goa slug."
  - live search_content_semantic events probe (2026-07-03 evening, production)
  - 2 of ~14 India event rows affected (Bhopal + Jabalpur "Build On Stellar" workshops)
  - Solo project 49, todo 807, scratchpad 521
  - live re-verified 2026-07-06 (eval round todo 846): Bhopal (id 1597) and Jabalpur (id 1598) rows still carry start_at 2026-06-27 with "July 27" in the summary prose
  - live re-verified 2026-07-09: authenticated event semantic search returned ids 1597/1598 with start_at 2026-06-27T05:30/06:30Z while both summaries still say July 27
  - filed 2026-07-13: https://github.com/lumenloop/lumenloop-backend/issues/20
recurrences:
  - date: 2026-12-05
    evidence: "2026-12-05T13:28:07.238Z NG documents_get events 1597, 1598 and 1444: June 27 structure for both workshops and no July 27 wording. Event 1444 still uses stellar-builders-camp-goa-edition with Jaipur title and location. A 2026-12-05T13:32:07.914Z public Luma check confirmed the August 21–25 schedule."
  - date: 2026-11-20
    evidence: "npm run improvements:probes: POST https://api.lumenloop.com/v1/tools/search_content_semantic HTTP 200 still returns events 1597 and 1598 with 2026-06-27 start_at and July 27 summary prose."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:30:47.129266+00:00: still-repro. Events 1597/1598 still have June 27 structured start_at with July 27 summary prose. Exact original date-bounded query reproduces both. Adjacent 1444 has Jaipur title/location but Goa summary and slug. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL get_document events1597,1598,1444; original Bhopal/Jabalpur semantic query — 1597/1598 structured June27 versus July27 prose; 1444 title Jaipur but slug and summary Goa. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-007."
  - date: 2026-07-09
    evidence: POST search_content_semantic for Bhopal/Jabalpur Build On Stellar returned ids 1597/1598 with June 27 structured timestamps and July 27 summary prose
  - date: 2026-07-10
    evidence: GT-39 independently found the Jaipur Builders Camp structured title/date aligned to the direct Luma record while generated summary/slug retained the stale Goa identity
  - date: 2026-08-11
    evidence: event ids 1597 and 1598 still have June 27 structured `start_at` values and summary prose that says July 27; upstream #20 remains open, with only the 2026-07-13 `kalepail` tracking comment and no maintainer activity
  - date: 2026-11-02
    evidence: "POST /v1/tools/search_content_semantic {query: Stellar Builders Camp Jaipur, types: [events]} at 2026-11-02T17:18:48Z returned id 1444 with title \"Stellar Builders Camp - Jaipur Edition\" and start_at 2026-08-21T09:30:00.000Z, but slug stellar-builders-camp-goa-edition and a summary that begins \"5-day immersive builder residency in Goa\". Golden case: q-scf-regional-india."
probe:
  type: http-text
  url: https://api.lumenloop.dev/v1/tools/documents_get
  method: POST
  authEnv: LUMENLOOP_API_KEY
  body: '{"collection":"events","id":1444}'
  expect:
    status: 200
    contains:
      - '"title":"Stellar Builders Camp - Jaipur Edition"'
      - '"slug":"stellar-builders-camp-goa-edition"'
---

## Finding

NG's Jaipur Builders Camp event still uses the Goa slug
`stellar-builders-camp-goa-edition`. The event's title, location and summary
now identify Jaipur. The public slug and citation URL still give readers a
conflicting location.

## Evidence

On 2026-12-05, `documents_get({"collection":"events","id":1444})` and a Jaipur
event search returned the Goa slug alongside the Jaipur title. The structured
location and prose both say Jaipur. The current [Luma event](https://luma.com/ajcns4mc)
also agrees with the NG August 21–25 schedule.

The original Bhopal and Jabalpur workshop records (1597 and 1598) now give
June 27 structured dates without the earlier July 27 prose. The older Jaipur
prose and schedule observations remain in the historical receipts.

## Recommendation

Use a Jaipur identifier for the current event and preserve earlier citations
through a redirect. Check generated prose and citation identifiers against the
structured event date and location before publishing.
