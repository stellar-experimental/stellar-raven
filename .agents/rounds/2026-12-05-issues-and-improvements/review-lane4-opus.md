# Independent review: Lane 4 Trigger 2 Lumenloop audit (Claude Opus 5.5, `claude-opus-5-5`)

**Bottom line:** one planned retirement is wrong. **ll-013 should stay open as partial.** LOBSTR's NG "awarded" figure is really the paid amount, and NG's own data contradicts it. ll-012 correctly stays open. ll-011 can probably retire. ll-009 and ll-032 can retire with caveats, listed below. The patch has no defects; its unit tests pass (26/26).

## Method
- **Saved evidence:** I read `tmp/ll-{main,extra,discovery}-results.json` and `tmp/ll-gh-results.json` only through narrow `node -e` extraction (individual fields, regex matches, counts). I did not read the whole schema or the private thread.
- **No own jobs file:** I tried to write `tmp/ll-claude-jobs.json` and permission was denied, so I wrote no files. Instead I ran the recheck in memory, with the same safeguards as `tmp/ll-probe.mjs`:
  - The `.env` key is loaded only inside the subprocess and never printed. A guard throws if the key appears in output.
  - `redirect:"error"`, host `https://api.lumenloop.dev` only.
- **Recheck calls:** 14 calls at 2026-12-05T13:34:58–59Z.
  - 2 `/v1/tools` listings returning counts only (one with the key, one anonymous).
  - 7 `documents_get`, 3 `projects_get` and 1 `knowledge_get`, all marked `x-spend: none`.
  - 1 `projects_search`, on the guest allowance.
  - No paid, account-scoped or `/v1/me` calls. Spend was $0.
- **Tests:** `npx vitest run test/improvements-lint.test.ts` → 26 passed.

## Per-ID verdicts

| ID | Verdict | Evidence |
|---|---|---|
| **ll-004** | **RETIRE_OBSOLETE** (not FIXED) | `/v1/tools` lists 21 tools with the key and 9 without, in Codex's pass (13:26:48Z) and mine (13:34:58Z). The original defect compared `/v1/tools` against `/v1/me` on the old backend. `/v1/me` is account-scoped and wasn't checked, so the count-meaning recommendation is unverified. The old backend was replaced, which makes the record obsolete rather than fixed. `lumenloop-backend#42` is still open. |
| **ll-007** | **KEEP_PARTIAL** is correct | Bhopal and Jabalpur (1597/1598) are fixed: start 2026-06-27 and the summaries say June 27, with no "July 27" in either pass. Jaipur (1444) still has slug and URL `stellar-builders-camp-goa-edition`; its prose no longer says Goa. **Two handoff issues:** (a) the finding body says Luma lists Jaipur as "August 14–18", but NG's start date and summary both say Aug 21–25. Neither was checked against a primary source, so the narrowed record should not state either date as fact. (b) The new probe only checks the slug; that's fine, but it will report "fixed" if Lumenloop renames the slug. |
| **ll-009** | **RETIRE_OBSOLETE (roundup) + fixed (media)**, conditional | All 6 research/news roundup paths and legacy research 141 return `document:null`. The roundup searches for May 29, Jun 19 and Jul 3 find nothing. The schema says null means "a retired research id". The media page (the same record as legacy av 2207) now says "As of early June 2026 … $2.8B … 1,700 … (Electric Capital)" and "Messari's Q1 figures: … $1.52B". **Gap:** the finding's recurrence evidence is the public page `lumenloop.com/api/md/research/…week-29-2026`, which is outside the approved host and wasn't rechecked. Before retiring, the Lead should either do one free GET of that page or defer to Trigger 3. `backend#25` is open. |
| **ll-011** | **RETIRE_FIXED is supportable**; the Codex partial is weak | Research 66 is now `null` (a retired research id). Article 6520 now says "about 61.25M XLM and 1M USDC (about $10.2M)", "YieldBlox DAO community Blend pool", "~48M XLM" quarantined, and that recovery was "being pursued", with no `$61M`. The remaining issue Codex keeps is the Blockaid headline "Contained a $10M…", which is the outlet's own title. ll-039's own text sets the rule that outlet-accurate text "is not a defect in a Lumenloop record". **Wording fix if kept:** Codex's draft evidence says "the linked knowledge note", but 6520 has no link to note `01a22ec4…`. It contains neither the note id nor "SLP-6". The note is only reachable through `knowledge_search`. |
| **ll-012** | **KEEP_PARTIAL** (retiring would be wrong) | Filtering by the `real-world-assets` term finds all 5 named issuers plus DTCC. Plain queries still miss them all, in both passes: `"real-world assets on Stellar"` returns dtcc, securrency, ondo, pagfinance, stellar-tools… with none of benji, wisdomtree, figure, spiko or etherfuse. The meaning-search version returns stellar-tools and stellarfolio first. There is still no typed live/planned field: DTCC's "H1 2027" appears only in prose. The CRDT/CRDYX lookup still finds nothing (`item:null`, documents 0, WisdomTree tokens `total:0`). |
| **ll-013** | **FALSE RETIREMENT → KEEP_PARTIAL** | Blend is fixed: `status:"awarded"`, `awarded:true`, `awardType`, `totalAwardedUsd:50000`. **LOBSTR is not:** <br>• Its 3 funding rows sum to 88000 + 144000 + 35462.64 = **267,462.64**. <br>• `projects_get` returns `totalAwardedUsd:267462.64` and `totalPaidUsd:267462.64` (my recheck shows the same). <br>• The schema defines `totalAwardedUsd` as "the amount approved". <br>• The application text in NG's own record `reckAPLIsrEDIE0Zb` says "Total awarded: $232.0K". <br>• The SCF #2 row's fractional 35462.64 looks like a paid amount. <br>• Rows have no paid-amount field. <br>So the awarded-versus-paid mix-up the finding describes is still there, now under clearer field names. `backend#26` is open. |
| **ll-032** | **RETIRE_FIXED (API surface only)** | `projects_get` for both `freighter` and `varial` returns slug `freighter`, title "Varial", `otherNames:["Freighter"]`, website `https://varialwallet.com`. Word search for "Varial" now returns it. **Caveats:** `stellar-ecosystem-db#13` is still open and the YAML wasn't rechecked (raw GitHub is outside the approved host). `resolvingRefs` must cite NG and must not imply #13 or the YAML was fixed. The 3 golden QA IDs this finding references (`q-eco-freighter-wallet`, `q-tool-freighter-wallet`, `q-eco-stellar-wallets-list`) need a golden-maintenance follow-up; I did not open them. |
| **ll-037** | **RETIRE_OBSOLETE/FIXED** | `get_related_projects` no longer exists. `documents_get` for article 99999999 and for a made-up native id both return `{success:true, data:{document:null}}`. The schema documents this: "no public document answers `document: null`". That can be told apart from a real document with an empty `projects[]`. Treating unpublished and missing the same way keeps the privacy gate the finding asked to preserve. `backend#51` is open. |
| **ll-039** | Substance fixed; retiring needs Lead sign-off | NG holds the primary correction as knowledge note `01a23052-e65d…` (sourceUrl `bank.gov.ua/en/…`, quotes "not directly concerned with issuing the e-hryvnia", dated 2026-12-01). No article was added: `documents_get` by the NBU URL returns `null`, and the 12 rows from a meaning search include no bank.gov.ua item. Decrypt item 5407 has no link to the note. The finding says "ingestion alone is enough", so RETIRE_FIXED with an "alternate remedy (knowledge, not article)" note is defensible. It is on the brief's still-applicable list, though, so keeping it open with narrowed text is also acceptable. Either way, don't say an article was added. |

**Other candidates spot-checked (no false retirements found):**
- **ll-005:** fixed. `mentionsType:"person"` is rejected with a 400 that names the field and allowed values; a word search for "Denelle Dixon" returns 10 articles.
- **ll-018:** the `band` search returns only Band.
- **ll-028 / ll-035:** unknown sort, period or argument values return 400.
- **ll-031:** integer and string id return the same document.
- **ll-034:** "Blend" with limit 1 returns `blend`.
- **ll-036:** 0 HTML titles in 95 Aquarius proposals; legacy ids 192–198 return `null`.
- **ll-003:** `europe` returns 200 and `Europe` returns 400, so regions are a controlled vocabulary.

## Patch review (`scripts/improvements-{lint,run-probes}.mjs`, `test/improvements-lint.test.ts`)
No real defects. The exact-origin check (`parsedUrl.origin === https://host`) correctly rejects http, other ports and look-alike hosts (`api.lumenloop.dev.example.com`). `Object.hasOwn` blocks inherited keys. The test exercises both scripts with no network access: the key is set to an empty string and the fixture folder has no `.env`. Nits, none blocking:
1. **Already present before this patch:** authenticated probes check the host but not the path. Now that `.dev` is allowed, a probe file could POST to a paid or account-scoped tool on `.dev` with the key. Restricting authenticated probes to the eight admitted `/v1/tools/<op>` paths would be cheap hardening.
2. `AUTH_PROBE_HOSTS` is still copied in two scripts. The new test catches drift for these hosts.
3. At Trigger 3, the `.dev` test row and the expected message have to be removed along with the host.

## Missing before the Lead can take this over
- `tmp/report-lane4.md` and `tmp/ll-retirements.json` don't exist yet.
- Take **ll-013** out of the retirement set. Decide ll-011 (I lean retire) and ll-039.
- `LEGACY_NO_EVIDENCE_SECTION` (`scripts/improvements-lint.mjs:40`) still lists ll-015, ll-018 and ll-019. Drop them in the same commit that retires them.
- Every `lumenloop-backend` issue ref (#18–#51), plus `stellar-ecosystem-db#13/14/15`, is **open**. The merged NG PRs are #5667, #5683, #5693, #5695, #5696 and #5697, and #5627 is open. Cite only the PRs that match each finding in `resolvingRefs`. Any upstream closing comments need owner approval.
- ll-009 needs the `lumenloop.com` page rechecked; ll-007 needs the Jaipur date conflict reconciled; ll-011 needs the "linked knowledge note" wording corrected.
- The repo-wide gates (`improvements:lint`, `typecheck`, full `npm test`, `secrets:scan -- --tree`) haven't been run on the final tree. I ran only the one test file.
