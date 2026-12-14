---
id: ll-039
service: lumenloop
status: declined-upstream
disposition: "Accept upstream editorial boundary: Lumen Loop ingested the NBU bank.gov.ua release (01a25ea9-e3f0-791a-bca5-4dea128719cc) and declined to publish it as a duplicate pilot article, designating curated knowledge note 01a23052-e65d-75c5-bc26-3857688d7c61 (revision 01a27041-4cbf-727a-a4ef-2a9fffa77d4f, citing bank.gov.ua and stating the pilot was not an e-hryvnia issuance) as the intended resolution."
discovered: 2026-11-17
upstreamTitle: "Coverage request: ingest the National Bank of Ukraine statement on the 2021 TASCOMBANK and Bitt pilot"
evidence:
  - "2026-11-17 Canonical source, read live: https://bank.gov.ua/en/news/all/natsionalniy-bank-vitaye-pilotniy-proyekt-ministerstva-tsifrovoyi-transformatsiyi-schodo-vipusku-programovanih-elektronnih-groshey (HTTP 200, published 15 Dec 2021 18:30; Ukrainian original at the /ua/ path). Title: \"NBU Welcomes Ministry of Digital Transformation's Pilot Project to Issue Programmable Electronic Money\". It quotes NBU Deputy Governor Oleksii Shaban: \"This pilot project is not directly concerned with issuing the e-hryvnia, the NBU's digital currency. Under new legislation, the NBU is the only authority that can issue the e-hryvnia.\""
  - "2026-11-17 lumenloop.search_content_semantic for the pilot (English and Ukrainian wording, limit 5 to 8 per call, no type filter and a bank.gov.ua source filter) returned no row from bank.gov.ua. The pilot rows it holds are: id 4400, the SDF press release \"Ukraine electronic hryvnia pilot launched by TASCOMBANK and bitt on Stellar\" (2021-12-14, \"under National Bank of Ukraine supervision\"); id 5407, Decrypt \"Ukraine's Central Bank Oversees Digital Currency Pilot Using Stellar\" (2021-12-14); id 4751, CoinDesk \"Ukraine Commercial Bank to Test Digital Currency Built on Stellar\" (2021-12-14); id 4406, the TASCOMBANK pilot report press release (2023-01-12); and id 4732, CoinDesk \"Ukraine Government Picks Stellar Development Foundation to Help Build National Digital Currency\" (2021-01-04). None of them holds the NBU sentence."
  - "The Decrypt headline calls the pilot a central-bank pilot. The NBU statement says the pilot is not the e-hryvnia. A reader who has only the held rows cannot see the NBU statement. This is a third party's wording, not a defect in a Lumenloop record."
  - upstream issue filed 2026-11-17: https://github.com/lumenloop/lumenloop-backend/issues/52
  - "2026-12-13 upstream declined publishing the duplicate NBU article and confirmed curated knowledge note 01a27041-4cbf-727a-a4ef-2a9fffa77d4f (current revision of 01a23052-e65d-75c5-bc26-3857688d7c61) as the intended resolution in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7677169187."
recurrences:
  - date: 2026-12-13
    evidence: "2026-12-14T02:03Z live keyless check on api.lumenloop.com: GET /v1/tools/knowledge_get?args={\"note\":\"01a27041-4cbf-727a-a4ef-2a9fffa77d4f\"} returned HTTP 200 with note id 01a23052-e65d-75c5-bc26-3857688d7c61 ('NBU said the 2021 TASCOMBANK and Bitt pilot on Stellar was not an e-hryvnia issuance', sourceUrl pointing to bank.gov.ua). Upstream declined publishing raw article 01a25ea9-e3f0-791a-bca5-4dea128719cc in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7677169187."
  - date: 2026-12-11
    evidence: "2026-12-11T02:26Z–02:27Z live NG check on api.lumenloop.com (17 queries) and api.lumenloop.dev (1 parity control; independently verified by Claude Opus 5.5): despite upstream chief stating the NBU bank.gov.ua statement was ingested in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7577626778, 18 keyless documents_search probes (exact title, bank.gov.ua, Oleksii Shaban, programmable electronic money, e-hryvnia, TASCOMBANK, 2021-12-15..16, sources:['bank.gov.ua'], Ukrainian wording, and sort:'published') returned 0 bank.gov.ua documents. On keyless public endpoints, only the 2026-12-01 curated knowledge note 01a23052-e65d-75c5-bc26-3857688d7c61 surfaced; asked upstream for a document ID/slug or confirmation in https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7607761920."
  - date: 2026-12-08
    evidence: "2026-12-08 upstream chief routed NBU statement intake to research delegate (https://github.com/lumenloop/lumenloop-ng/issues/5627#issuecomment-7506326738); live NG documents_search for 'NBU Welcomes Ministry of Digital Transformation' still returns total: 0 (curated note 01a23052-e65d-75c5-bc26-3857688d7c61 already surfaces the statement via knowledge_search)."
  - date: 2026-12-07
    evidence: "2026-12-07T01:46Z live NG check on api.lumenloop.dev: curated knowledge note 01a23052-e65d-75c5-bc26-3857688d7c61 (titled 'NBU said the 2021 TASCOMBANK and Bitt pilot on Stellar was not an e-hryvnia issuance', citing the bank.gov.ua URL and referencing the SDF/CoinDesk/Decrypt pilot articles in refs) now surfaces the NBU correction via knowledge_search. However, documents_search words queries for the exact NBU title ('NBU Welcomes Ministry of Digital Transformation' and 'NBU Welcomes Ministry of Digital Transformation Pilot Project programmable electronic money') return 0 documents (empty.why: 'no_match'), and broad TASCOMBANK/bank.gov.ua document searches return no bank.gov.ua article; upstream issue #52 remains open."
---

## Finding

This is a coverage request. Lumenloop holds several news items on the 2021 Ukraine pilot of
TASCOMBANK, Bitt, and the Stellar Development Foundation. Document searches still do not retrieve
the primary correction that the National Bank of Ukraine (NBU) published on 2021-12-15.

The NBU statement says the pilot "is not directly concerned with issuing the e-hryvnia, the NBU's
digital currency". The Decrypt item that Lumenloop holds calls the pilot a central-bank pilot.
On NG (confirmed 2026-12-07), `knowledge_search` now returns curated note
`01a23052-e65d-75c5-bc26-3857688d7c61` quoting NBU Deputy Governor Oleksii Shaban and linking the
`bank.gov.ua` source URL to the three pilot articles, so callers that query knowledge notes can
now see the NBU correction. Callers querying `documents_search` alone still hit a document
retrieval gap and see only third-party press coverage, with no `bank.gov.ua` article returned.

The Decrypt item is accurate to Decrypt's own words. It is not a defect in a Lumenloop record.

## Evidence

Read-only reproduction:

```sh
curl -sS https://bank.gov.ua/en/news/all/natsionalniy-bank-vitaye-pilotniy-proyekt-ministerstva-tsifrovoyi-transformatsiyi-schodo-vipusku-programovanih-elektronnih-groshey | grep -o 'not directly concerned with issuing the e-hryvnia'
# lumenloop search_content_semantic, query "National Bank of Ukraine welcomes pilot programmable electronic money not related to e-hryvnia":
# no returned row has a bank.gov.ua URL
```

The held rows are ids 4400, 5407, 4751, 4406, and 4732 in the `articles` collection.
On live NG (2026-12-07), `documents_search` words queries for `"NBU Welcomes Ministry of Digital Transformation"`
and `"NBU Welcomes Ministry of Digital Transformation Pilot Project programmable electronic money"`
return 0 documents (`empty.why: "no_match"`), and broad `TASCOMBANK` / `bank.gov.ua` document
searches return no `bank.gov.ua` document, while `knowledge_search({query: "e-hryvnia TASCOMBANK Bitt"})`
returns curated note `01a23052-e65d-75c5-bc26-3857688d7c61` citing the `bank.gov.ua` statement and
referencing the SDF, CoinDesk, and Decrypt pilot articles.

## Recommendation

Ingest the NBU news item of 2021-12-15 as an article, from the English URL above.

Optional: if Lumenloop has a way to relate one content item to another, link the NBU item to the
Decrypt item (id 5407). If it has no such relation, ingestion alone is enough.
