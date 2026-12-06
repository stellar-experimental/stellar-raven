# Independent live review: ll-007, ll-013 and `anonymous_mcp` (#5728)

- **Reviewer:** Claude Opus 5.5. The lead was Gemini Neon, so this review uses a different model family.
- **Brief:** `tmp/review-ll007-ll013-brief.md`
- **Repo:** branch `chore/retire-ll007-ll013`, HEAD `3c730b236a9a31df808669a906364c4c5a20411d`, clean tree.
- **Date:** 2026-12-05 local. Live reads ran 2026-12-06T01:12–01:13Z.
- **Method:** I re-derived every claim from live sources and did not rely on the lead's summaries.
  - NG reads were authenticated `fetch` calls with `redirect: "error"`. The key was loaded into memory from `.env` only, and the output was checked for key leakage before writing.
  - There were no paid or account-scoped calls, no GitHub writes and no protected case files opened.

## Verdicts

| Item | Verdict | Blocking? |
|---|---|---|
| ll-007 | **RETIRE** (fixed upstream by NG #5754) | No |
| ll-013 | **RETIRE** (upstream answered it as intended and added per-submission paid amounts) | No. Caveats C1–C3 below. |
| `anonymous_mcp` (#5728) | **VERIFIED FIXED**, and the fix goes further than the brief assumed (see A2) | No |

## Upstream context (read via `gh api`, read-only)

- **lumenloop-ng#5627 comment 7441667149** (`rawritude`, 2026-12-05T16:52:30Z) says LOBSTR's `totalAwardedUsd` is intended. It gives this table:
  - SCF #2 Legacy v1.0: 35,462.64 awarded and paid
  - SCF #17: 144,000
  - SCF #22: 88,000
  - #17 + #22 = 232,000, SCF's published figure.
  - It also says that per-submission paid amounts are now on the funding records.
- **lumenloop-ng#5627 comment 7448788624** (2026-12-06T00:57:21Z, edited 00:57:52Z) says #5754 handles `anonymous_mcp` and ll-007, and that ll-013 is answered in 7441667149.
- **lumenloop-ng#5754** was merged 2026-12-05T14:27:03Z as merge commit `645c5a1297b986aa0c296d424be59a7288653caf`. It covers three things:
  - `anonymous_mcp` now comes from `offeredSignedOut`, the same check that builds the signed-out MCP `tools/list`.
  - `totalPaidUsd` was added per submission.
  - `documents.slugs.set` re-slugs with `dropped` slugs and deliberately adds **no redirect**, so the old path returns 404.
  - The PR body says LOBSTR's project total "waits on a ruling". The later comment 7441667149 settles that ruling as intended.
- **lumenloop-ng#5728** is a closed issue, not a PR. The follow-up commit `8ca10e5ddbe1` (#5767, 2026-12-05T18:28:05Z) is titled "projects_tokens_history_get is the site's read again, off the public API". Its changelog entry `apps/core/changelog/2026-12-05-projects-tokens-history-get-leaves-the-public-api.json` is marked `breaking: true`.

## 1. ll-007: RETIRE

These are `POST https://api.lumenloop.dev/v1/tools/documents_get` reads; every one returned HTTP 200.

| t (UTC) | Payload | Observed |
|---|---|---|
| 01:12:20.920Z | `{collection:"events",id:1444}` | Fields below this table |
| 01:12:21.341Z | `{collection:"events",id:1597}` | `slug:"build-stellar-bhopal"`, `date`/`occurredAt` `2026-06-27T05:30:00.000Z`, `event.startAt 2026-06-27T05:30:00+00:00`. The summary says "on June 27, 2026". `/July\s*27/i` does not match anywhere in the response. |
| 01:12:21.536Z | `{collection:"events",id:1598}` | `slug:"build-stellar-jabalpur"`, `date` `2026-06-27T06:30:00.000Z`, `event.startAt 2026-06-27T06:30:00+00:00`. The summary has no date and nothing matches "July 27". |
| 01:12:21.753Z | `{document:"/events/stellar-builders-camp-goa-edition"}` | `data.document: null` |
| 01:12:21.838Z | `{document:"/events/stellar-builders-camp-jaipur-edition"}` | Resolves to the same document id as 1444: `01a1da48-1bfe-7c31-a8df-0ab014c7294d` |

Fields returned for event 1444:
- **Identity:** `id` `01a1da48-1bfe-7c31-a8df-0ab014c7294d`, `slug:"stellar-builders-camp-jaipur-edition"`, `title:"Stellar Builders Camp - Jaipur Edition"`.
- **URL and source:** `url:"https://lumenloop.dev/events/stellar-builders-camp-jaipur-edition"`, `sourceUrl:"https://luma.com/ajcns4mc"`.
- **Dates:** `date`/`occurredAt` `2026-08-21T09:30:00.000Z`, `event.startAt 2026-08-21T09:30:00+00:00`, `endAt 2026-08-25T08:30:00+00:00`, `timezone:"Asia/Kolkata"`.
- **Location:** `location:"Jaipur, India"`, `city:"Jaipur"`.
- **Prose:** the summary and `longSummary` both say Jaipur, August 21 to 25, 2026. `/goa/i` does not match anywhere in the response.

Notes:
- **The missing redirect is acceptable.** NG #5754 states it as a design choice ("No redirect … the old address answers 404"). The finding's recommendation asked for a redirect, but upstream has declined it on purpose. That is a design choice, not a remaining defect.
  - `rg -l 'stellar-builders-camp-goa-edition'` finds the Goa slug only in `improvements/` (the finding and `INDEX.md`), `.agents/TODO.md` and `review-lane4-opus.md`.
  - No code, test, catalog or golden case uses it, so no Raven-side citation breaks.
- **The original defect is gone.** Records 1597 and 1598 no longer say July 27, and 1444's adjacent Goa/Jaipur identity split is resolved.
- **The probe now fails, as it should.** The frontmatter probe in the finding expects `"slug":"stellar-builders-camp-goa-edition"`, so it now returns a not-reproduced result. Retirement should move the finding through the normal resolver and should not edit the probe in place.

## 2. ll-013: RETIRE (by design, plus per-submission paid amounts)

### Live NG reads (HTTP 200)

**`projects_get {project:"lobstr", include:["fundingRecords"]}`** at 01:12:21.942Z:
- Project level: `item.funding[0]` = `{program:scf, totalAwardedUsd:267462.64, totalPaidUsd:267462.64, rounds:[22,17,2], awardCount:3}`
- `fundingRecords.items[]` (total 3, each now with `totalPaidUsd`):

| Record | Round | Award type | `totalAwardedUsd` | `totalPaidUsd` |
|---|---|---|---|---|
| `recLPGmYh7sNVjRz7` | SCF #22 | Legacy v5.0 Community | 88000 | 88000 |
| `recWR4fbwZYJ72i34` | SCF #17 | Legacy v4.0 | 144000 | 144000 |
| `reckAPLIsrEDIE0Zb` | SCF #2 | Legacy v1.0 | 35462.64 | 35462.64 |

**`funding_search`** calls at 01:12:22.059–.367Z. Every item carries the `totalPaidUsd` key.
- **lobstr:** the same 3 rows and values as above, all `status:"awarded"`, `awarded:true`.
- **blend:** `recRSgNDEycVg2xG8`, Liquidity Award '24 Q1, awarded, 50000 awarded and 50000 paid.
- **aquarius:**
  - #27: 50000/50000
  - #23: 94000/94000
  - #17: 147000/147000
  - `recm4zmZ0RJah7TLa` (Liquidity '24 Q1): **`status:"pending"`, `awarded:false`, `totalAwardedUsd:null`, `totalPaidUsd:null`** ✔
- **soroswap:** #21 100000/100000, #17 139150/139150, #15 57600/57600, Liquidity '24 Q1 50000/50000.

**Live tool detail `output_schema`:** `totalPaidUsd` appears 4 times for `funding_search` and 6 times for `projects_get`.

### Official SCF (`https://communityfund.stellar.org/project/lobstr-gcn`)

Raw HTML fetched at 2026-12-06T01:12:45Z, HTTP 200, 66,765 bytes:
- `"totalAwarded":232000`, `"totalPaid":267462.64`
- Submissions:
  - SCF #17: `budget 144000`, Awarded, Legacy v4.0
  - SCF #22: `budget 88000`, Awarded, Legacy v5.0 Community
  - SCF #2: Awarded, Legacy v1.0, **no `budget`**
- `buildAwardRounds:["SCF #2"…]`

The submission page `/submissions/reckAPLIsrEDIE0Zb` returned HTTP 200 and also has no budget or paid field for #2.

### Arithmetic check

- 35,462.64 + 144,000 + 88,000 = **267,462.64**, which equals SCF `totalPaid` and NG's project total.
- 144,000 + 88,000 = **232,000**, which equals SCF `totalAwarded`. ✔

The explanation in maintainer comment 7441667149 matches the live data.

### Caveats (none blocks retirement)

- **C1. Definitions differ at the project level.**
  - NG's project `totalAwardedUsd` (267462.64) still differs from SCF's published `totalAwarded` (232000). NG has deliberately ruled this intended (#3892 "raph 10-15" ruling; comment 7441667149): an XLM-era award with no `Budget` counts its USD paid value as its award.
  - Any Raven answer about "SCF's published awarded total" must still cite SCF directly. With per-submission `totalPaidUsd` and award type, a caller can now rebuild both bases from NG alone: exclude Legacy v1.0 rows with no budget.
- **C2. The SCF #2 USD figure is not published per submission by SCF.**
  - The public SCF pages give no budget or paid amount for #2.
  - 35,462.64 can be checked publicly only by subtraction (`totalPaid − (#17 + #22)`), and only if #17 and #22 were fully paid. NG presumably reads the Airtable `Total Paid (USD)` field.
  - The value agrees with that check but cannot be confirmed independently per row.
- **C3. LOBSTR #2 application text is not a residual defect.**
  - `funding_search` returns `application:null` with `applicationAvailable:true` for `reckAPLIsrEDIE0Zb`, so it does not inline the text.
  - Nothing in the returned row contradicts the awarded/paid fields.
  - The schema descriptions were not audited line by line beyond confirming that `totalPaidUsd` exists.
- **C4. The committed inventory is stale.** This is not a retirement blocker.
  - `inventory/lumenloop.json` (`fetchedAt 2026-12-05T13:28:33.331Z`, last commit `bccc8c61`) predates the #5754 merge at 14:27Z.
  - Its OpenAPI has `totalPaidUsd` only on project-level `item.funding[]` and `similar[].funding[]`. It has **no** `totalPaidUsd` on `funding_search` items or on `projects_get.fundingRecords.items[]`.
  - It also still lists `projects_tokens_history_get` (as `listed_in_public_catalog:false, partner_stub:true`), which upstream removed at 18:28Z.
  - Fix: refresh with `node scripts/refresh-inventory.mjs --service lumenloop`, then the catalog rebuild scripts. This belongs to the live-drift lane or the retirement PR, not a hand edit.

## 3. `anonymous_mcp` (#5728): VERIFIED FIXED

Authenticated `GET /v1/tools/<name>` at 01:12:22Z:

| Tool | HTTP | `anonymous_mcp` | Notes |
|---|---|---|---|
| `projects_analytics_get` | 200 | **false** | tier `guest`, readOnly |
| `projects_get` (control) | 200 | **true** | |
| `funding_search` (extra control) | 200 | true | |
| `projects_tokens_history_get` | **404 `Unknown tool`** | — | Same 404 anonymously, re-checked at 01:13:26Z |

- **A1. Anonymous `GET /v1/tools`** (01:12Z and again 01:13:23Z) lists 9 tools: `documents_get, documents_search, funding_search, knowledge_get, knowledge_search, projects_get, projects_readings_list, projects_search, terms_list`.
  - It omits `projects_analytics_get` and `projects_tokens_history_get`. ✔
  - Authenticated discovery includes `projects_analytics_get` and omits `projects_tokens_history_get`.
- **A2. The brief's assumption is out of date.** The brief expects `projects_tokens_history_get` to report `anonymous_mcp:false`. That tool no longer exists on the public API, with or without a key, since #5767 at 18:28:05Z. That removes the disagreement entirely, a stronger fix than the flag.
  - Comment 7448788624 credits "all three" to #5754, but the tokens-history part actually closed through #5767.
  - Any Raven-side upstream reply should cite both PRs.
- **A3. Full invariant sweep** (01:13:23–26Z): Compared `anonymous_mcp` on every tool visible to the local verification credential against membership in the 9-tool anonymous list: **0 mismatches** (including `projects_analytics_get`, `projects_get`, and `funding_search`; credential-specific tool count and private-lane tool enumeration redacted from this public record per `AGENTS.md`).

## 4. Repo references and source SHAs

- **`rg -l --hidden -g '!.git' 'll-007|ll-013'`** lists filenames only, 21 files. All are under:
  - `improvements/` (the two findings, `INDEX.md`, `resolved.json` review-evidence prose)
  - `.agents/` (TODO and round records)
  - `research/audits/`
  - `plugins/openai/REVIEW-CASES-2026-10-23.md`
  - `.github/ISSUE_TEMPLATE/upstream-improvement-ready.yml`, where ll-013 is a placeholder example id in the description text.
- **Code and searchable evals:** no hits in searchable `eval/`, `src/`, `test/`, `catalog/`, or `specs/` (`rg --hidden -g '!.git' …` → 0; protected `eval/qa/corpus/**` and holdout files are excluded by repo `.ignore` rules and stay closed outside an assigned golden-maintenance lane). No searchable eval, code, or test consumer needs an update.
- **Source SHAs:** `git log -1 --format=%H` on both `improvements/lumenloop/ll-007-event-summary-date-prose-mismatch.md` and `improvements/lumenloop/ll-013-scf-submission-award-fields.md` returns `063dede277dc349703c31f5460ea0c2d7e4e5b61`. Both match. ✔

## Residual items before retirement and upstream posting

1. **Not blocking:** retire both through the improvements resolver with `sourceCommit 063dede2…`. Cite NG merge `645c5a12` (#5754), comment 7441667149 for ll-013, and #5767 for the tokens-history removal.
2. **Recommended in the same PR or a follow-up:** refresh `inventory/lumenloop.json` with the repo script (C4). The committed schema does not yet show per-submission `totalPaidUsd` and still lists the removed `projects_tokens_history_get`.
3. **Wording for any upstream acknowledgement:** describe ll-013 as "answered as intended, plus per-submission paid amounts added". Do not call it "fixed", because the project-level `totalAwardedUsd` basis is unchanged by design (C1). Any outward post still needs owner approval under AGENTS.md.
4. **ll-007 wording:** the absence of a redirect is NG's explicit design and is accepted. Raven has no live citations to the Goa path.
