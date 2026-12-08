---
id: ll-002
service: lumenloop
status: declined-upstream
disposition: "Accept upstream decline of full-text extraction for the legacy Messari Q1 2026 request: live NG av/2207 is the June 4 interview and curated knowledge note 01a2304f-2bef-74a3-b581-b5f9b03b89af supplies the written Q1 report figures; no refile unless written-report document ingestion is explicitly requested."
discovered: 2026-07-03
evidence:
  - eval/qa/results/2026-07-03T03-49-35-variantA.json
  - eval/qa/results/2026-07-03T04-13-42-variantA.json
  - live re-execution against local server confirmed ~702-char extraction
  - Solo project 49, todo 822, comments 2204-2210
  - live re-verified 2026-07-06 (eval round todo 846): same thin extraction persists — long_summary 694 chars / summary 344 chars for the full Messari report; item's collection drifted research→av (get_document collection:'av', id:2207), so the original types:['research'] probe no longer surfaces it
  - https://github.com/lumenloop/lumenloop-backend/issues/22
  - filed upstream 2026-07-13 after public-repo ownership and open/closed issue deduplication; root cause remains unconfirmed
  - "2026-12-08 upstream declined in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7506329731; Raven clarified av/2207 reachability and accepted note 01a2304f-2bef-74a3-b581-b5f9b03b89af in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7523415967."
recurrences:
  - date: 2026-12-07
    evidence: "2026-12-07T01:46Z live NG check on api.lumenloop.dev: documents_get({collection:'av',id:2207}) now returns a longer interview summary (summary 675 chars, longSummary 1,071 chars, fullTextAvailable: false), still the June 4 YouTube interview rather than the written report. Words searches in documents_search for 'State of Stellar Q1 2026' (23 rows) and 'Messari State of Stellar Q1 2026' (2 rows: av 2207 and an Apr 23 developer meeting) return no Messari or Blockworks written-report document. Curated knowledge note 01a2304f-2bef-74a3-b581-b5f9b03b89af (citing https://app.blockworks.com/report/state-of-stellar-q1-2026) now supplies the written Q1 report figures ($1.52B RWA market cap excluding stablecoins +91% QoQ, $297.1M stablecoin mcap +22% QoQ from $243.6M, $174.4M DeFi TVL) and distinguishes them from the interview. Upstream issue #22 remains open."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:30:47.129142+00:00: still-repro. AV 2207 still has summary length 344 and long_summary length 694 characters. It is a June 4 interview, not a full extraction of the written report; article 5945 remains a separate SDF report control. No expanded extraction observed. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL get_document {collection:av,id:2207} — HTTP200: summary 344 characters, long_summary 694; thin Messari interview extraction unchanged. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-002."
  - date: 2026-08-11
    evidence: `get_document({collection:"av",id:2207})` still returns summary 344 chars and long_summary 694 chars; upstream #22 remains open, with only the 2026-07-13 `kalepail` tracking comment and no maintainer activity
---

## Finding

The Messari "State of Stellar Q1 2026" AV item (`av` 2207) is a June 4 interview
rather than a full-text extraction of the written report (`fullTextAvailable: false`;
originally ~702 chars on V1, expanded to 675-char `summary` / 1,071-char `longSummary`
on NG). In the 2026-07-03 eval round, that thin extraction led an agent to produce
a garbled derived figure ("$300M stablecoin mcap +20% QoQ"), when the closest V1
corpus fact was $243.6M +53% YoY from the 2026-01-13 Financial Ecosystem Update.
On NG (confirmed 2026-12-07), curated knowledge note `01a2304f-2bef-74a3-b581-b5f9b03b89af`
now carries the written report's Q1 figures ($297.1M stablecoin mcap +22% QoQ, $1.52B
RWA market cap excluding stablecoins +91% QoQ) and explicitly separates them from the
interview, leaving the remaining gap narrower: title words searches in `documents_search`
still surface no Messari or Blockworks written-report document (`av` 2207 remains the
only Messari Q1 match returned, without full text).

## Evidence

The garbled figure appears in the 2026-07-03 eval round (results files above).
Live V1 re-execution confirmed `av` 2207's extracted content was ~702 chars — far
short of the underlying report. Live NG re-execution on 2026-12-07 confirmed `av` 2207
now carries a 675-char `summary`, 1,071-char `longSummary`, and `fullTextAvailable: false`;
`documents_search` words probes for `"State of Stellar Q1 2026"` (23 rows) and
`"Messari State of Stellar Q1 2026"` (2 rows) returned no Messari or Blockworks
written-report document; and `knowledge_search` returns curated note
`01a2304f-2bef-74a3-b581-b5f9b03b89af` (citing `https://app.blockworks.com/report/state-of-stellar-q1-2026`)
with the written Q1 figures.

## Recommendation

Full-text extraction for high-value research reports (Messari state-of-network
reports at minimum), so agents cite the report's actual figures instead of
synthesizing from fragments.
