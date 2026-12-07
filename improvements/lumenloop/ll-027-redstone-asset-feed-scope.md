---
id: ll-027
service: lumenloop
status: reported-upstream
discovered: 2026-07-11
evidence:
  - P4 Lane X observed Lumenloop's 2026-06-04 RedStone summary say nine assets live under SEP-40 while Scout's RedStone record says launch with ten feeds; solo://proj/49/scratchpad/super-corpus-rebuild--585
  - Live re-check 2026-07-13: https://lumenloop.com/api/md/news/reliability-scale-redstone-data-standard-stellar-rwa-moment states “Nine assets are now live”; its linked primary source is https://blog.redstone.finance/2026/06/04/reliability-at-scale-redstone-and-the-data-standard-for-stellars-rwa-moment/
  - Live re-check 2026-07-13: the public Scout directory record https://stellarlight.xyz/project/redstone-finance describes the launch as ten feeds, including BTC, ETH, USDC, PYUSD, and BENJI; assets and feeds may be different units and the two sources may have different as-of dates.
  - Upstream issue filed 2026-07-13: https://github.com/lumenloop/lumenloop-backend/issues/41
  - 2026-08-11 review: issue #41 is open. It has no linked PR, checks, or reviews. Its only comment and latest timeline activity are kalepail's Raven tracking comment at 2026-07-13T22:54:36Z. `get_document({collection: "articles", id: 8068})` still says nine assets are live, with no enumerated set, unit, snapshot/current-state label, or typed as-of field.
recurrences:
  - date: 2026-12-07
    evidence: "2026-12-07T01:37Z live NG check on api.lumenloop.dev: documents_get({collection:'articles',id:8068}) still carries an unqualified nine-asset count in its 369-char summary, while curated knowledge note 01a23051-98e3-7a89-b24a-0e49a52babbe (derived_from document 01a1da47-6cb9-7879-89da-43a00c906d6b, citing blog.redstone.finance) now dates the count to June 4, 2026, defines the unit as assets priced through the SEP-40 interface, and enumerates all nine assets (XLM, USDC, EURC, PYUSD, CETES, USTRY, TESOURO, SolvBTC, xSolvBTC; USST in progress). Article 8068 itself does not surface that dated basis or link to the note; upstream issue #41 remains open."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:30:58.616448+00:00: still-repro. Article8068 and public markdown still say nine assets live, without enumerated set, metric unit, snapshot basis, or typed as-of. Linked RedStone source and fresh Scout page were read as adjacent controls. Asset-versus-feed and as-of scope remain insufficient to assert an actual nine-versus-ten contradiction. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL get_document articles8068; linked primary RedStone page; Scout project page — Lumenloop still nine assets in prose with no enumerated/as-of basis. Cross-source units remain unsuitable for asserting a contradictory live numeric total; primary and Scout checked. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-027."
  - date: 2026-08-11
    evidence: Article 8068 retains the unqualified nine-asset count in prose.
---

## Finding

Lumenloop's RedStone article summary (article 8068) gives an unqualified
nine-asset count that cannot be reconciled on its own with Scout's ten-feed
wording. On NG (confirmed 2026-12-07), curated knowledge note
`01a23051-98e3-7a89-b24a-0e49a52babbe` now supplies the June 4, 2026 date, the
SEP-40 priced-asset unit, and the full nine-asset list (referencing article
8068 via `refs`), but callers reading article 8068 directly still see only the
unqualified prose count without an article-to-note link or inline basis.

## Evidence

P4 Lane X compared the two service records on 2026-07-11 and deliberately
excluded a numeric golden because scope was unresolved. A 2026-07-13 live
re-check reproduced the Lumenloop nine-asset wording and the Scout ten-feed
wording. On 2026-12-07, live NG `documents_get({collection:"articles",id:8068})`
still returned an unqualified nine-asset summary (369 chars), while
`knowledge_search` returned note `01a23051-98e3-7a89-b24a-0e49a52babbe` naming
the nine SEP-40 assets as of June 4, 2026.

## Recommendation

Surface the dated, enumerated count basis (or a link to knowledge note
`01a23051-98e3-7a89-b24a-0e49a52babbe`) on article 8068 itself so document-only
callers see the unit and snapshot date without a separate knowledge lookup. Link
later revisions rather than silently replacing the publication snapshot.
