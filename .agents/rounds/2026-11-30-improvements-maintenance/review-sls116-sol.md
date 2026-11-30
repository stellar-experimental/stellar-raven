# Independent retirement review for sls-116

**RETIRE.** Scout 1.9.173 serves the named missing awards with their own project-page citations, attributes both Peer awards to one row, and shows exactly the six owner-approved exclusions from rounds 1–44. The original StellarPay false positive remains corrected. I found no residual within the finding’s scope that warrants a successor.

Reviewed on 2026-11-30 at Raven HEAD `eb71eb66` by Codex workhorse `gpt-6.2-sol` (high), distinct from the Claude Fable 5.2 author and Gemini Neon orchestrator. Evidence below comes from live GETs, GitHub readbacks and the current worktree. Model-call cost was USD 0.

## GitHub readback

- [Stellar Light #1952](https://github.com/Stellar-Light/stellarlight/issues/1952) is **open**, with no close reason and five comments. The first [maintainer reply](https://github.com/Stellar-Light/stellarlight/issues/1952#issuecomment-6842154037) reports the original example repairs and 27 uncarried awards. [Raven’s first reply](https://github.com/Stellar-Light/stellarlight/issues/1952#issuecomment-6870497964) records the remaining BAX, baseline and Peer-provenance checks. The [next maintainer reply](https://github.com/Stellar-Light/stellarlight/issues/1952#issuecomment-7091842078) reports 866/893 carried and Peer provenance restored. [Raven’s second reply](https://github.com/Stellar-Light/stellarlight/issues/1952#issuecomment-7113969064) records the remaining BAX gap, 27 pending decisions and duplicate Peer attribution. [The latest maintainer reply](https://github.com/Stellar-Light/stellarlight/issues/1952#issuecomment-7119157539) reports deployment, per-award provenance, round counts and six explicit exclusions.
- [Stellar Light PR #1999](https://github.com/Stellar-Light/stellarlight/pull/1999) is **merged**, with squash SHA [`ba07629f6651defcbb0e75ab7942d791325220a0`](https://github.com/Stellar-Light/stellarlight/commit/ba07629f6651defcbb0e75ab7942d791325220a0). GitHub’s `merged_at` is 2026-11-23T23:12:15Z. The PR has 3 commits and 28 changed files (+2,018/−192). The diff adds per-award source URLs through the ingest, merge, curation and search paths, adds round-read persistence and the coverage endpoint with typed client/schema and tests, creates the BAX project, changes the Peer join to `peer`, and narrows the shortfall ratchet to the six specific exclusions. The PR body’s earlier deployment checklist describes the intermediate state before the owner decisions. Its appended approval and final diff include those decisions.
- [Raven #549](https://github.com/stellar-experimental/stellar-raven/issues/549) is closed as completed (2026-11-23T21:10:25Z). Its latest comment, by [theboycoder](https://github.com/stellar-experimental/stellar-raven/issues/549#issuecomment-7119153050), identifies spec 1.9.160 and links the Nov 24 [first enrichment](https://github.com/Stellar-Light/stellarlight/actions/runs/45289806621), [curation](https://github.com/Stellar-Light/stellarlight/actions/runs/45295843782) and [second enrichment](https://github.com/Stellar-Light/stellarlight/actions/runs/45300806634) runs. The comment calls the merge Nov 24. GitHub’s merge timestamp above is authoritative for the merge time. The deployment conclusion below comes from current production responses.

## Live Scout

[GET /api/status](https://stellarlight.xyz/api/status) returned HTTP 200 at 2026-11-30T17:15:33Z with `ok: true`, `apiVersion: 1.9.173` and `generatedAt: 2026-11-30T17:15:32.988Z`.

I walked [GET /api/projects/search?scfAwarded=true&limit=100&offset=0](https://stellarlight.xyz/api/projects/search?scfAwarded=true&limit=100&offset=0) at offsets `0,100,200,300,400,500,600,700` between 17:15:34Z and 17:16:13Z. All eight successful responses were HTTP 200, with `partial: false`, empty `failedReads`, the requested offset and a total of 729. Offset 200 timed out on the first attempt and succeeded on retry. The page sizes were `100,100,100,100,100,100,100,29`. There were 729 distinct slugs and IDs, 729 true award flags, and zero null or empty row-level `scfSourceUrl` or `scfAsOf` fields. Across rounds 1–44, there were 887 award entries, 887 distinct `(round, sourceUrl)` pairs, and zero null per-award sources. The independent search count agrees with the endpoint’s carried count in each of the 44 rounds.

| Trigger | Live search result | Official SCF corroboration |
|---|---|---|
| BAX | `soroban-contract-source-verification-service` is the sole owner of the BAX identity. `[44]`, $73,500 Build at row and award level, source ending `-bax`, as of 2026-11-24. | [Project page](https://communityfund.stellar.org/project/soroban-contract-source-verification-service-bax) and [round 44](https://communityfund.stellar.org/awards/rec4FnYypcsKpBRB4) both show submission `recVNpHDa7KK7SGde` Awarded, #44, $73,500 Build. |
| Passkey UI | [Search](https://stellarlight.xyz/api/projects/search?q=Passkey%20UI&limit=5) returns `soropass` in the top five, `[44]`, $95,000 Build, row and award source ending `passkey-ui-sj6`. | [Project page](https://communityfund.stellar.org/project/passkey-ui-sj6) shows last award #44 and an Awarded SoroPass submission for $95,000. |
| StellarPay | [Search](https://stellarlight.xyz/api/projects/search?q=StellarPay&limit=5) returns `stellarpay` with `[2]`, null row and per-round amounts, and row and award source ending `stellarpay-dy1`. | [Project page](https://communityfund.stellar.org/project/stellarpay-dy1) shows last award #2, #2 Awarded and #30 Not Awarded. |
| Gateway.fm | [Search](https://stellarlight.xyz/api/projects/search?q=gatewayfm&limit=5) returns `gatewayfm` with `[16,44]` and $248,000 total. #16 cites `gatewayfm-noq` ($150,000); #44 cites `oz-accounts-policy-builder-by-gatewayfm-mqp` ($98,000). | [OZ Accounts Policy Builder](https://communityfund.stellar.org/project/oz-accounts-policy-builder-by-gatewayfm-mqp) shows #44 Awarded, $98,000 Build. |
| Peer | [Search](https://stellarlight.xyz/api/projects/search?q=honey-coin&limit=5) returns `honey-coin` with `scfAwarded: false`, no award entries and no source. `peer` alone owns the `peer-by-honeycoin-inz` identities in the full walk, rounds #22 ($45,000) and #26 ($100,000), totaling $145,000 with a source date of 2026-11-23. [Peer search](https://stellarlight.xyz/api/projects/search?q=peer&limit=5) returns the same award data. | PR #1999’s join decision uses the Peer products named on the [SCF project page](https://communityfund.stellar.org/project/peer-by-honeycoin-inz). |

[GET /api/projects/scf-rounds](https://stellarlight.xyz/api/projects/scf-rounds) returned HTTP 200 at 2026-11-30T17:15:32Z. Its response reports `generatedAt: 2026-11-30T17:01:00.344Z` and `scfReadAt: 2026-11-25T17:39:57.814Z`. The endpoint distinguishes the stored official round-page read from the Scout row comparison.

| Rounds | Listed | Carried | Items in `carriedOnSeveralRows` | Items in `notCarried` | Items in `notListed` |
|---|---:|---:|---:|---:|---:|
| 1–44, all present | 893 | 887 | 0 | 6 | 0 |
| 44 | 46 | 46 | 0 | 0 | 0 |
| 1–46, all present | 934 | 928 | 0 | 6 | 0 |

All six `notCarried` entries match the owner-approved [shortfall ratchet in the merged commit](https://github.com/Stellar-Light/stellarlight/blob/ba07629f6651defcbb0e75ab7942d791325220a0/scripts/eval/scf-round-shortfalls.json). The operator resolved 21 of the 27 old shortfalls by joining 13 to existing rows, publishing seven Draft rows, and creating the BAX row. The exact exceptions are:

| Round | Listed/carried | SCF identity | Live reason | Owner decision |
|---|---:|---|---|---|
| 22 | 33/32 | [RAMM](https://communityfund.stellar.org/project/ramm-global-retail-commerce-zbg) | `draft-row-only`, `draftSlugs: ["ramm"]` | Owner withdrew the row. |
| 18 | 15/14 | WAVY by LINK, `recjsi9sxCFtNeYwi` | `no-project-page`, null `pageUrl` | SCF links the award to no project page. |
| 15 | 12/11 | Stellar USDC to GCash off-ramp, `rec52b54tNWXJ3tI3` | `no-project-page`, null `pageUrl` | SCF links the award to no project page. |
| 11 | 20/19 | [Mythforge](https://communityfund.stellar.org/project/mythforge-3tz) | `no-row` | No site, repository or directory row. |
| 10 | 15/14 | [Mythforge](https://communityfund.stellar.org/project/mythforge-3tz) | `no-row` | Same project and decision. |
| 5 | 9/8 | [Free Voting Platform](https://communityfund.stellar.org/project/free-voting-platform-0pp) | `no-row` | Owner removed the row. |

Independent SCF spot-checks at 17:16Z showed RAMM #22 Awarded ($38,500), Mythforge #10 and #11 Awarded, and [WAVY on the official #18 round page](https://communityfund.stellar.org/awards/recVMTyDRpbvlsuEo) Awarded ($30,600) with no linked project in the submission record. The six entries are real award omissions that the endpoint discloses and the operator explicitly excluded. The full walk also surfaced five unnumbered Public Goods awards on `net-stellar-sdk` with null per-award source and a live row-level citation. All five appear on that single [official project page](https://communityfund.stellar.org/project/net-sdk-cfe). This is outside the numbered-round defect and introduces no ambiguous attribution in the observed record.

## References and lint

The required `rg --hidden -g '!.git' -n "sls-116" .` returned 45 matching lines across 24 files. Retirement changes the following active references:

- Delete the active finding through `improvements:resolve` and let it regenerate `improvements/INDEX.md:27`.
- Remove the completed recheck bullet at `.agents/TODO.md:328`.
- Append the retirement receipt to `improvements/resolved.json` and preserve the predecessor `sls-111` receipt at line 4439, which names the successor. The resolver workflow requires the dated evidence, independent review and upstream resolution comment before the deletion.
- `improvements/intake.json` has no per-finding override. The search found no current documentation, code or research reference requiring an edit.

Historical references to preserve, with paths relative to `.agents/rounds/`:

- `2026-11-12-truth-maintenance.md` (164, 170, 247), `2026-11-16-next-phase.md` (23, 58), `2026-11-23-upstream-handoffs.md` (8, 38, 53, 71, 97), and `2026-11-23-upstream-handoffs/review-handoffs-astra.md` (3, 19, 126, 210).
- Under `2026-11-16-next-phase/`: `PLAN.md` (152), `items/0.2/EXEC.md` (152), `items/0.4/PLAN.md` (119), `items/0.4/EXEC.md` (47), `items/8.1/PLAN.md` (34, 86), and `items/8.1/AUDIT.md` (136, 155).
- Under `2026-11-16-next-phase/items/1.1/`: `PLAN.md` (17, 39, 90, 192), `EXEC.md` (64, 79, 83, 94, 378), `QUESTION.md` (24), `REPORT.md` (22), `REVIEW.md` (94, 95, 165), and `STATE.md` (10).
- Under `2026-11-16-next-phase/items/`: `8.12/sweep/CANDIDATES.md` (295), `8.13/improvements/REPORT.md` (159), `8.13/todofix/REPORT.md` (29), and `8.13/todoslim/REPORT.md` (51).

`npm run eval:qa:lint -- --stale --enforce-floors` exited 1 with the expected `[mass-review] -: mass review is required by quarter`, 99 warnings, and zero `sls-116` or `cap-finding` lines. The active status can suppress a cap diagnostic, so I also ran the same lint with `QA_REPO_ROOT` pointed at a temporary root retaining all normal inputs and every other finding while excluding the sls-116 status file. It produced the same result, including zero matching diagnostics. Both checks used the standard linter output. The gospel lane skipped because no `--since` ref was supplied.

The owner-approved scope and independently measured live results support retiring sls-116 through the normal upstream-comment and receipt workflow.
