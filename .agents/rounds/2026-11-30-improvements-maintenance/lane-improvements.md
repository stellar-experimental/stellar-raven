# Lane report: upstream improvements, pending PRs, dimafy audit — 2026-11-30

Lane `maint-improvements` (Claude Fable 5.2, `claude-fable-5-2`), worktree
`/home/tyler/code/raven-wt/maint-2026-11-30` at `eb71eb66`. Read-only pass: no git edits, no GitHub
mutations, no case text opened, no subagents. All live checks ran 2026-11-30T17:00Z–17:10Z. Spend:
USD 0 (free HTTP/GitHub reads, four production Raven connector `execute` calls (one rejected by host validation before any
upstream call), one upstream model-backed POST for `sls-123` that returned 503).

## Executive Summary

**Counts.** 81 active findings (73 `reported-upstream`, 7 `declined-upstream`, 1 `verified`); 96
distinct upstream issue/PR refs read back from GitHub, 0 dangling. `improvements:lint -- --live`
passes. Probes: 13 run, 11 recurring, 0 fixed-candidate, 2 inconclusive (missing key in this
worktree; both re-checked another way and still reproduce).

**Clear to retire (1):**

- **`sls-116`** — fixed upstream and verified live. All three items left open on 2026-11-23 are
  resolved on Scout 1.9.173. Needs the distinct-reviewer re-derivation and a resolution comment on
  `stellarlight#1952` before `improvements:resolve` (draft in §2.1).

**Clear to update (no status change):**

- `.agents/TODO.md:328` — delete the `sls-116` bullet when it retires.
- `.agents/TODO.md:341–347` "Software Versions (not filed)" — `stellar/stellar-docs#3189` merged
  2026-11-24T17:04Z. The dated run 2.2a owns this bullet; I did not touch or re-verify it.
- Optional evidence lines, none of them urgent: `cs-010` (still reproduces in source at
  `agents@0.34.1`, released 2026-11-25), `sd-108` (community PR `#3220`), `sd-110` (approval and
  commit `26bdf26`), `sd-059` TODO stamp ("last checked 2026-11-09" → 2026-11-30).

**Dimafy follow-up list (6 threads; 1 post, 5 holds):**

| Thread | Finding | Recommendation |
|---|---|---|
| `Stellar-Light/stellarlight#1952` | `sls-116` | **substantive post** — verification result for a claimed fix (draft in §2.1) |
| `stellar/stellar-protocol#2059` (our PR) | `sd-048` | **hold**; optional owner action: request review from the CAP owner (§2.2) |
| `stellar/stellar-docs#3170` | `sd-114` | **hold** — our 2026-11-27 reply stands; nothing new to add (§2.3) |
| `Stellar-Light/stellarlight#1976` | `sls-123` | **hold** — third-party comment cites a file that does not exist (§2.4) |
| `stellar/stellar-docs#3146` + PR `#3220` | `sd-108` | **hold** — maintainers' placement decision is pending (§2.5) |
| `stellar/stellar-docs#3149`, `#3153` | `sd-107`, `sd-110` | **hold** — approved, clean, unmerged 6–7 days; optional out-of-band nudge (§2.6) |

**Untouched / no action: 74 findings.** 66 reported findings with no maintainer activity since the last
round (`hold — untouched open issue, stay silent`), 7 declined, and `cs-006` (`verified`, held: no
public owner).

**No new inbound handoffs.** `stellar-experimental/stellar-raven` has no open or recently updated
`upstream-improvement-ready` issue since `#568`–`#571` closed on 2026-11-27. The `sls-116` fix claim
arrived as a comment on the already-closed `#549`, not as a new issue. Open issues `#579` and `#581`
and PR `#580` belong to dated run 2.2a; I left them alone.

**Standing monitors.** Horizon protocol-ceiling: pass (value 30 matches source at `scannedRef`).
Coins.ph: still `aging` / `isCurrent: false`, so nothing to file.

**For the lead's attention:**

1. `Trustless-Work/trustlesswork-skill` HEAD moved today (`1aa9d783`, 2026-11-30T14:47Z, PR `#22`
   adds `v2/cctp.md`). Raven pins `80e2467f`, so expect a `skills-pin: trustless-work` drift issue.
   `sk-025` and `sk-029` still reproduce at the new HEAD.
2. I could not call the raw Mintlify Discovery endpoint (no `MINTLIFY_ASSISTANT_API_KEY` in this
   worktree). `sd-114`, `sd-112`, and `sd-059` were re-checked through production Raven
   `stellarDocs.search_docs`, which caps at 20 hits. Ranks beyond 20 are not observed today.

## 1. Clear to Retire / Update Now

### `sls-116` — clear to retire (fixed-upstream + live verified)

- **Finding:** `improvements/stellar-light-scout/sls-116-scf-earlier-round-award-coverage.md`
- **Upstream ref:** [stellarlight#1952](https://github.com/Stellar-Light/stellarlight/issues/1952) (open)
- **Resolving refs:** [PR #1962](https://github.com/Stellar-Light/stellarlight/pull/1962) (merged
  2026-11-13), [PR #1992](https://github.com/Stellar-Light/stellarlight/pull/1992) (merged
  2026-11-23), [PR #1999](https://github.com/Stellar-Light/stellarlight/pull/1999) (merged
  2026-11-23T23:12:15Z, `ba07629f`, by `theboycoder`).
- **Fix claim (maintainer, `theboycoder`, COLLABORATOR):**
  [#1952 comment 7119157539](https://github.com/Stellar-Light/stellarlight/issues/1952#issuecomment-7119157539)
  (2026-11-24T01:29:55Z), with evidence in
  [raven#549 comment 7119153050](https://github.com/stellar-experimental/stellar-raven/issues/549#issuecomment-7119153050).
  Nobody from Raven has answered it yet.

**Live re-check, 2026-11-30, Scout `apiVersion` 1.9.173 (`GET https://stellarlight.xyz/api/status`, 17:00:57Z).**

The three open items from the 2026-11-23 recurrence and the `.agents/TODO.md` bullet:

| # | Open item | Command | Observed |
|---|---|---|---|
| 1 | No row carries the BAX page (SCF #44) | `GET /api/projects/search?scfAwarded=true&limit=100&offset=0..700` (17:01:13Z; offset 400 timed out at 60 s and passed on retry at 17:02:30Z) | 729 rows, 729 distinct slugs, `meta.counts.total` 729. Row `soroban-contract-source-verification-service`: `scfAwardedRounds [44]`, `scfSourceUrl …/project/soroban-contract-source-verification-service-bax`, `scfAsOf 2026-11-24`, `scfRoundAwards [{round 44, amountUSD 73500, awardType Build}]`. Official page (17:09:16Z): HTTP 200, `awarded true`, `lastAwardedRound 44`. **Fixed.** |
| 2 | 27 awards await operator decisions; no public per-round baseline | `curl -s https://stellarlight.xyz/api/projects/scf-rounds \| jq '[.rounds[] \| select(.round>=1 and .round<=44)] \| {listed: (map(.listed)\|add), carried: (map(.carried)\|add), several: (map(.carriedOnSeveralRows\|length)\|add)}'` (17:00:57Z, HTTP 200) | `{"listed": 893, "carried": 887, "several": 0}`. All 46 rounds: 934 listed, 928 carried, 6 not carried, 0 `notListed`. Every round satisfies `listed = carried + notCarried`. Round 44: listed 46, carried 46, `notCarried []`. `meta.scfReadAt 2026-11-25T17:39:57Z`. **Fixed** (baseline is public; see the six below). |
| 3 | `peer` and `honey-coin` both serve the Peer award | same walk, plus `GET /api/projects/search?q=honey-coin&limit=5` (17:02:30Z) | Only `peer` names `peer-by-honeycoin-inz` (rounds 22 and 26, 45,000 + 100,000 USD, each with `sourceUrl`). `honey-coin`: `scfAwarded false`, `scfAwardedRounds []`. **Fixed.** |

Also: 0 of 729 awarded rows have a null `scfSourceUrl` or `scfAsOf` (was 0 of 711 on 2026-11-23).

The original triggers from the finding's Evidence block (17:02:30Z):

- `GET /api/projects/search?q=Passkey%20UI&limit=5` → `soropass` has `[44]` and cites `passkey-ui-sj6`.
- `GET /api/projects/search?q=StellarPay&limit=5` → `stellarpay` has `[2]`, `amountUSD null`, cites `stellarpay-dy1`, `scfAsOf 2026-11-23`. No round 30.
- `GET /api/projects/search?q=gatewayfm&limit=3` → `[16, 44]`; the #44 award cites `oz-accounts-policy-builder-by-gatewayfm-mqp`.
- Official pages `passkey-ui-sj6` (`lastAwardedRound 44`) and `stellarpay-dy1` (`lastAwardedRound 2`) both HTTP 200.

**The six awards Scout does not carry** (from `notCarried[]`; the maintainer calls them
operator-declared out of scope):

| Round | SCF page or submission | `reason` |
|---|---|---|
| 22 | `ramm-global-retail-commerce-zbg` | `draft-row-only` (draft slug `ramm`) |
| 18 | submission `recjsi9sxCFtNeYwi` | `no-project-page` |
| 15 | submission `rec52b54tNWXJ3tI3` | `no-project-page` |
| 11 | `mythforge-3tz` | `no-row` |
| 10 | `mythforge-3tz` | `no-row` |
| 5 | `free-voting-platform-0pp` | `no-row` |

**What the distinct reviewer should re-derive** (I am the author-side check, not the reviewer):

1. Re-run the three commands above.
2. Decide whether the six disclosed gaps satisfy "sourced or declared out of scope". I read it as
   met: the 2026-11-14 ask was a public baseline with round, page, and reason, and the endpoint
   serves exactly that. Four of the six have an SCF project page, so a count taken from Scout rows
   alone is still short by one in rounds 5, 10, 11, and 22. The coverage endpoint now tells a
   caller so. If the reviewer disagrees, that is a successor finding, not a reason to stretch this one.
3. Spot-check one or two SCF round pages against `listed`. The 893 figure is Scout's own read of
   SCF (`scfReadAt` 2026-11-25); I did not recount it from `communityfund.stellar.org`.
4. Awarded rows grew from 711 to 729 (+18). The maintainer's breakdown (13 joined to existing rows,
   7 Draft rows published, 1 new row) is plausible but I did not reconcile it row by row.

**Cleanup on retirement:**

- Post the resolution comment on `stellarlight#1952` (the resolver's printed comment, or the §2.1
  draft), then `npm run improvements:resolve -- --file improvements/stellar-light-scout/sls-116-scf-earlier-round-award-coverage.md --resolving-ref https://github.com/Stellar-Light/stellarlight/pull/1999 …`.
- Delete the `sls-116` bullet at `.agents/TODO.md:328`. No `intake.json` override exists. Other
  `rg` hits are dated round ledgers and stay as evidence.
- Run `npm run eval:qa:lint -- --stale --enforce-floors` after the resolve; hand any `cap-finding`
  hit to a lane under the maintenance exception. I did not open case text, so I cannot say whether
  a golden names `sls-116`.
- `scout.getAwardRoundCoverage` is already exposed (`catalog/manifest.json:5155`), so no exposure
  change follows from the fix.

### Partial fixes — keep open, no new evidence needed

- **`sd-114`** — unchanged from the 2026-11-27 recurrence. Upstream issue is closed; the primary
  trigger still reproduces. Classification: *closed unfixed (partial)*. Details in §2.3.
- **`sd-081`** — unchanged from 2026-11-17. `restore-data.md:42` still redeclares `Api`.
  Classification: *partial fix, still reproduces*.

### Still reproduces after upstream movement

- **`cs-010`** — `agents` went 0.33.0 → 0.34.1 on 2026-11-25. At tag `agents@0.34.1`,
  `packages/agents/src/models/ai-sdk/models/language.ts:422` still hard-codes
  `format: "chat-completions"`, and `wires/chat-completions.ts` reads only `reasoningEffort`
  (lines 389–399, 441). Traced in source; I did not re-run the mocked-binding repro.
- **`sk-025` / `sk-029`** — still reproduce at today's upstream HEAD `1aa9d783`.

### Not filed, still held

- **`cs-006`** (`verified`) — probe still recurring (`Paxos Trust Company LLC is`). Held because no
  public repo owns the Paxos `stellar.toml` (intake `unclear`, checked 2026-11-02); `.agents/TODO.md`
  says to wait for an intake repo or owner-authorized support contact. Not fixed live; not ready to file.

## 2. Pending PRs & Issues Needing Follow-Up (Dimafy Briefings + Unposted Drafts)

All drafts are **unposted**. Nothing below was sent to GitHub.

### 2.1 `stellarlight#1952` (`sls-116`) — substantive post

**What the maintainer got right.** Every item in the 2026-11-24 "Completed" comment checks out
live six days later (§1). The maintainer also went past the ask: instead of a one-off list of the
27 awards, there is now a served operation with a reason per gap.

**Surviving point.** One: Raven verified the fix and is retiring the finding. The pipeline requires
a verification result on a claimed fix, and this claim has sat unanswered since 2026-11-24.

**Identifiers re-verified:** `soroban-contract-source-verification-service` slug and 73,500 USD;
893 / 887 / 0; rounds 22, 18, 15, 11, 10, 5; 729 rows; Scout 1.9.173; `honey-coin` `scfAwarded false`.

**Weakest claim:** that the six uncarried awards are "out of scope". The API gives reasons
(`no-row`, `no-project-page`, `draft-row-only`); the out-of-scope decision is stated only in the
maintainer's comment. The draft therefore reports the reasons and does not use the phrase.

**Recommendation: substantive post** (short). Reconcile it with the comment that
`improvements:resolve --dry-run` prints, and add the commit-pinned source snapshot link that
`improvements/README.md` asks for.

**Unposted draft:**

> Rechecked sls-116 on 2026-11-30 against Scout 1.9.173. The three items I left open on 2026-11-23 are all fixed live:
>
> - `soroban-contract-source-verification-service` now carries SCF #44 (73,500 USD, Build) and cites the `…-bax` page.
> - `GET /api/projects/scf-rounds` serves the baseline. Rounds 1 to 44: 893 listed, 887 carried, none on two rows. The 6 not carried (rounds 22, 18, 15, 11, 10, 5) each name a page or submission and a reason.
> - The Peer award is on `peer` only. `honey-coin` is no longer `scfAwarded`.
>
> All 729 `scfAwarded=true` rows carry `scfSourceUrl` and `scfAsOf`. The original examples still hold: `soropass` cites the Passkey UI page for #44, `gatewayfm` has `[16, 44]`, `stellarpay` has `[2]`.
>
> Raven is retiring sls-116. The round-coverage endpoint is the part that matters most to us: a caller can now tell a known gap from a complete round. Fine to close this from our side.

### 2.2 `stellar/stellar-protocol#2059` (`sd-048`, our PR) — hold

**State.** Opened 2026-11-03 by `kalepail`. One line changed in `core/cap-0075.md`. 5/5 checks
green, MERGEABLE, branch BEHIND (no conflict). 0 reviews, 0 comments, **no reviewer requested**;
the body ends `cc @jayz22`. The linked issue `#2010` was closed `not_planned` by the stale bot on
2026-11-02, not by a person.

**Claims re-verified today.**

- `core/cap-0075.md` on `master`: line 78 (`poseidon2_permutation` docs) says "S-box degree (3, 5,
  7, or 11)"; line 61 (`poseidon_permutation`) says "5 for `BLS12_381`/`BN254`"; line 124 says
  "Only d=5 is supported"; line 157 lists "`d` is not 5" as an error.
- `stellar/rs-soroban-env` main (`0b0f88a9`, 2026-11-19): `env.json:2725` documents Poseidon2 `d`
  as "S-box degree (5 for BLS12_381/BN254)"; `poseidon/mod.rs:19` has
  `SUPPORTED_SBOX_DEGREES: [u32; 1] = [5]`; `poseidon2_params.rs:35` rejects others with
  "Poseidon2: unsupported s-box degree".

**Steelman and history.** The CAP owner is `@jayz22` (Final, Protocol 25). The last errata to this
CAP, `#1996` by `JFWooten4`, was approved and merged by `jayz22` after 14 days. That PR rewrote
this exact docs string (backticks, `Symbol` field type) and kept "3, 5, 7, or 11". So the owner has
looked at the line once and left it. I found nothing that says the list was kept on purpose: the
shipped ABI string for the same function says 5 only, which points to an oversight in a formatting
PR. But it does mean the owner may not see this as urgent. `jayz22` has no activity in
`stellar/stellar-protocol` since 2026-11-01 (`involves:jayz22 updated:>=2026-11-01` → 0).

**Weakest claim:** that the "3, 5, 7, or 11" list is an oversight and not a deliberate statement
of what the Poseidon2 construction permits (checked by the ABI string and host guard, not by asking
the author).

**Recommendation: hold.** No review means there is nothing to answer, and a "ping" comment is the
reminder that pipeline step 6 rules out. `.agents/TODO.md` already says no keepalive rebases; BEHIND
is harmless. The one cheap action that is not a comment: **request review from `@jayz22`** in the
reviewers sidebar, since a `cc` in a PR body does not put the PR in anyone's review queue. That is
the owner's call. If the owner prefers a comment, this is the shortest honest one:

**Unposted draft (alternative, only if the owner wants a comment):**

> @jayz22 small errata when you have a minute. The `poseidon2_permutation` docs string still says `d` can be 3, 5, 7, or 11. The rest of the CAP says only 5 ("Only d=5 is supported", and the `d` is not 5 error), and `env.json` in rs-soroban-env documents the same function as "5 for BLS12_381/BN254". This PR changes that one string. If the wider list is intentional, say so and I'll close this.

### 2.3 `stellar/stellar-docs#3170` (`sd-114`) — hold

**State.** Closed as completed by `ElliotFriend` via PR `#3171` on 2026-11-24. Our verification
reply ([7229315504](https://github.com/stellar/stellar-docs/issues/3170#issuecomment-7229315504),
`kalepail`, 2026-11-27) reported the partial result and asked to reopen. No reply since.

**Live today** (2026-11-30T17:04:47Z, production Raven `stellarDocs.search_docs`, `hitsPerPage: 20`):

| Query | `stellar-transaction` rank | 2026-11-27 (raw Discovery, top 50) |
|---|---|---|
| `how is a Soroban contract ID derived` | absent from 20 | absent from 40 |
| `how are Soroban contract addresses derived` | absent from 20 | 36th |
| `…calculated from deployer address and salt` | 4 (`#contract-id-derivation`) | 4 |
| `Soroban contract ID derivation sha256 network identifier` | 2 | 2 |
| `contract ID preimage network ID` | 1 | 1 |
| `contractIDPreimage` (control) | 1 | 1 |
| `HOST_FUNCTION_TYPE_CREATE_CONTRACT` (control) | 1 | 1 |

Nothing moved. The top three for the primary query are unchanged (`signing-soroban-invocations`,
`smart-contract-deployment`, `working-with-contract-specs`).

**What the maintainers got right.** The content fix is exactly what the Recommendation asked for,
and it lifted three of five queries. The residue is Mintlify ranking, which the docs team cannot
edit directly; closing the content issue is a reasonable reading of "done".

**Weakest claim:** today's check is top 20 through Raven's adapter, not the raw endpoint at top 50
(no key in this worktree). It confirms "not in the top 5", which is the acceptance check; it does
not re-measure rank 36.

**Recommendation: hold.** Our reply is three days old across a US holiday weekend and already
says everything. A second comment would be a "still reproducible" nudge with no new evidence. The
residual is the same class as `sd-112` and `sd-059` (natural-language queries miss a page that
exact tokens find). If the owner wants to move it, the better route is one consolidated ranking
note on an open search issue when there is new evidence, not a third comment on a closed one.

### 2.4 `stellarlight#1976` (`sls-123`) — hold

**State.** Open, no maintainer comment. One comment on 2026-11-29 from `sparkysolutions10-pixel`
(association NONE) offering a "root cause" and asking to be assigned.

**Verification of that comment.**

- It blames a case-sensitive join on `partner_regions` in `src/services/partner-match.service.ts`.
  That path returns 404 in `Stellar-Light/stellarlight`. Code search finds no `partner_regions`.
  The 503 text lives in `src/app/api/partners/match/route.ts`.
- It explains "0 matches" from empty query results. The observed behavior is different: HTTP 503
  with `unavailable: true` before any match runs. Re-run once today at 17:05:18Z:
  `{"error":"AI matchmaking isn't available right now. Try the /partners directory filters.","unavailable":true}`, no `Retry-After`.
- The account has commented on 63 issues created since 2026-11-25, across unrelated repos (sample:
  `Soro-Forge/soroban-forge`, `Primex-tech-labs/Educhain-Academy`).

**Weakest claim:** that the comment is unsolicited bounty-style output and not a good-faith guess
(inferred from the nonexistent path and the comment volume; I did not read the other threads).

**Recommendation: hold, no reply.** The issue body already states the 503 contract, so the thread
corrects itself for any maintainer who reads it. Answering would add noise to an issue whose only
needed action is the operator restoring the AI path. `scout.matchPartners` stays excluded; the
`.agents/TODO.md` re-expose item is unchanged.

### 2.5 `stellar/stellar-docs#3146` + PR `#3220` (`sd-108`) — hold

**State.** 17 comments, the latest today at 16:10Z. No human maintainer has commented. The triage
bot set `bot:needs-decision` with four options for reader, placement, and author. Two community
members weighed in: `KHADEVS` (2026-11-14, suggested three additions) and `EslaM-X`, who opened PR
[#3220](https://github.com/stellar/stellar-docs/pull/3220) on 2026-11-28 and has revised it through
several bot review rounds (latest commit `aba5bcf`). The PR is REVIEW_REQUIRED with no human review;
its fork preview is `NEUTRAL` pending maintainer approval.

**Live:** still reproduces. `gh search code "blind signing"` and `"unsolicited"` in
`stellar/stellar-docs` return no paths (17:06:35Z).

**What is going right.** The contributor is covering the finding's eight checks and the bot is
catching real errors (issuer flags vs trustline flags for revocation, transaction hash vs envelope
hash). Nobody has asked Raven anything.

**Weakest claim:** that no maintainer decision exists (checked the issue thread and PR reviews; a
decision could have been made in a channel I cannot see).

**Recommendation: hold.** The open question (which reader, which page, who authors) belongs to
`@kaankacar` and `@ElliotFriend`, and the contributor has already asked them directly. Raven
re-checks the pages after a merge and deploy. Optional repo action: add an evidence line naming
`#3220` so the next round knows where to look.

### 2.6 `stellar/stellar-docs#3149` (`sd-107`) and `#3153` (`sd-110`) — hold

**State.** Both are triage-bot PRs for Raven-filed issues. Both are APPROVED, CLEAN, MERGEABLE, 8/8
green:

- `#3149`: approved by `kaankacar` (2026-11-23T19:42Z) and `ElliotFriend` (20:30Z). Elliot's note
  ties it to `#3189`, which merged 2026-11-24T17:04Z.
- `#3153`: approved by `ElliotFriend` 2026-11-24T16:55Z with one inline suggestion; the bot applied
  it in `26bdf26` at 17:04Z.

On 2026-11-24 between 16:58Z and 17:04Z, `#3147`, `#3148`, `#3152`, `#3171`, and `#3189` were
merged. These two were not in that batch and have not moved since.

**Live:** both probes still `recurring` (17:04:07Z).

**Steelman.** `#3153` got a new commit nine minutes after approval, which is a normal reason to
skip it in a merge batch. `#3149` may simply have been missed, or held until `#3189` deployed.

**Weakest claim:** that nothing blocks them (checked `mergeStateStatus: CLEAN` and
`reviewDecision: APPROVED`; I cannot see branch-protection rules or the maintainers' queue).

**Recommendation: hold.** They are not our PRs and no one has asked us a question. A "please
merge" comment is a reminder. If the owner wants them in before the next round, a direct message to
Elliot costs less than a public comment. No draft.

### Other open PRs by `kalepail` (for completeness)

| PR | State | Note |
|---|---|---|
| `stellar-experimental/stellar-raven#580` | open | Dated run 2.2a. Not this lane's; untouched. |
| `stellar/stellar-protocol#2059` | open | §2.2. |
| `stellar/stellar-quest-vite#49` | open, REVIEW_REQUIRED, 0 reviews, last update 2026-11-19 | Dependabot remediation; unrelated to `improvements/`. Stalled 11 days; no finding attached. |
| `brunomlr/frontier-lab-website#16`, `kalepail/kyler#14`, and six PRs from 2021–2025 | open | Not Stellar-improvements work; listed only because the search returned them. |

## 3. Lint & Probe Results

### `npm run improvements:lint -- --live` (2026-11-30T17:02:57Z–17:04:01Z, exit 0)

```
> stellar-raven-codemode@0.1.0 improvements:lint
> node scripts/improvements-lint.mjs --live

improvements lint ok (81 findings, live intake checked)
```

### `npm run improvements:probes` (2026-11-30T17:04:05Z–17:04:07Z, exit 0)

`scripts/improvements-run-probes.mjs` has no `--dry-run`. It writes only under `--append-drafts`
(`appendFileSync` into the finding file), so the bare command is read-only. I ran it bare;
`git status --short` is empty afterwards.

```
> stellar-raven-codemode@0.1.0 improvements:probes
> node scripts/improvements-run-probes.mjs

cs-004: recurring (status 200 == 200; contains "handle_receive_finalized_message": true)
cs-005: recurring (status 200 == 200; contains "// Fast Transfer finality threshold": true)
cs-006: recurring (status 200 == 200; contains "Paxos Trust Company LLC is": true)
cs-007: recurring (status 200 == 200; contains "Managed Payment Protocol": true)
ll-003: inconclusive (missing host credential LUMENLOOP_API_KEY)
ll-007: inconclusive (missing host credential LUMENLOOP_API_KEY)
sk-005: recurring (status 200 == 200; contains "user-invocable: true": true; excludes "audience:": true; excludes "transport:": true)
sk-007: recurring (status 200 == 200; contains "Today is 2026-06-08": true)
sk-014: recurring (status 200 == 200; contains "security primitives (Pausable, ReentrancyGuard)": true)
sk-015: recurring (status 200 == 200; contains "(1) install Stellar CLI and Rust toolchain for Soroban": true)
sk-022: recurring (status 200 == 200; contains "#[derive(UpgradeableMigratable)]": true)
sd-107: recurring (status 200 == 200; contains "should match the version of the host functions supported": true; excludes "newer": true)
sd-110: recurring (status 200 == 200; contains "TypeScript, JSON, Rust, Python, and Java": true)
probe summary: 11 recurring, 0 fixed-candidate, 2 inconclusive, 0 errors, 13 run
```

**The two inconclusive probes.** This worktree has no `.env`, so the authenticated Lumenloop probes
could not run. I did not go looking for the key elsewhere. Both were re-checked through the
production Raven connector at 17:05:10Z, which reaches the same upstream with the host-side key:

- `ll-003`: `lumenloop.get_regions({})` → `count: 100`; `"africa"`, `"Africa"`, `"mena"`, `"MENA"`
  all present. Still reproduces.
- `ll-007`: `lumenloop.search_content_semantic({query: "Bhopal Jabalpur Build On Stellar workshop", types: ["events"], date_start: "2026-06-01", limit: 100})`
  → ids `1597` and `1598` with `start_at` `2026-06-27T05:30:00.000Z` / `06:30:00.000Z` and prose
  "July 27 in Bhopal" / "Jabalpur, July 27". Still reproduces.

A probe run from a checkout that has `.env` would turn these two into `recurring`.

### Horizon protocol-ceiling monitor (2026-11-30T17:05:19Z)

`GET https://stellarlight.xyz/api/repos/explain?repo=stellar/stellar-horizon&question=Which Horizon ingestion constant pins the highest supported protocol version, and what is its value?`
→ HTTP 200.

- `answerSource`: `stellarlight-code-scan`; `generatedAt`: `null`
- `codeVerified.scannedRef`: `01ba44a988b3ebc2d68d3cb6747fa2c2733773cd`; `scannedAt`: `2026-11-16T18:39:38.290Z`
- `sourceCheck`: `state: conflict`, `scannedValue: "30"`, `notedValue: "29"` at `430a28e` (dated note, flagged)
- Source at `scannedRef`: `internal/ingest/main.go:38` `MaxSupportedProtocolVersion uint32 = 30`.
  Same at HEAD `4e13b1be` (2026-11-24).

**Pass.** The scan is two weeks old but the value is still current.

### Other watch items

- **Coins.ph (not filed):** `GET /api/partners?q=coins.ph&limit=5` → `anchor-coins-ph` has
  `freshness.status: "aging"`, `isCurrent: false`. The flag is still there; nothing to file.
- **`sls-123`:** one POST, HTTP 503 `unavailable: true` (§2.4). `GET /api/status` exposes no
  AI-path field.
- **`cs-001` / `cs-012`:** `npm view @cloudflare/codemode version` → `0.5.6`. Trigger not fired.

## 4. Full State Table

Ref states were read from GitHub at 2026-11-30T17:00Z by GraphQL (state, close reason, last 8
comments with author and association, cross-references, reviews, check rollup). "upd" is the ref's
`updatedAt`. Live checks marked "Raven" ran through production `raven.stellar.org` with host-side
keys; all others are direct HTTP or `gh api` reads.

| finding | trigger | upstream ref | ref state | PR checks or blocker | live re-check | repo action | next check |
|---|---|---|---|---|---|---|---|
| `sls-039` (declined-upstream) | sls-039: Project TVL lacks history, source URL, and non-additive metri | [stellarlight#522#522](https://github.com/Stellar-Light/stellarlight/issues/522); [stellarlight#530#530](https://github.com/Stellar-Light/stellarlight/pull/530) | #522 issue closed (completed), upd 2026-07-14; #530 PR merged, upd 2026-07-14 | declined (accepted design) | not re-run (declined; no drift signal) | none | on drift or new evidence |
| `sls-116` (reported-upstream) | SCF award records miss source-backed earlier-round awards and keep an  | [stellarlight#1952#1952](https://github.com/Stellar-Light/stellarlight/issues/1952); [stellarlight#1992#1992](https://github.com/Stellar-Light/stellarlight/pull/1992); [stellarlight#1962#1962](https://github.com/Stellar-Light/stellarlight/pull/1962) | #1952 issue open, upd 2026-11-24; #1992 PR merged, upd 2026-11-23; #1962 PR merged, upd 2026-11-13 | PR #1999 merged 2026-11-23T23:12Z (`ba07629f`); issue still open; maintainer fix claim 2026-11-24T01:29Z | **FIXED** 2026-11-30T17:01–17:09Z, Scout 1.9.173: BAX row present (#44), `/api/projects/scf-rounds` 893 listed / 887 carried / 0 on two rows, `peer` only, 0/729 null source/date (see §1) | **clear to retire** after distinct-reviewer re-derivation + resolution comment on #1952; delete TODO bullet (line 328) | none after retirement |
| `sls-123` (reported-upstream) | POST /api/partners/match has returned no matches in any observed call  | [stellarlight#1976#1976](https://github.com/Stellar-Light/stellarlight/issues/1976); [stellarlight#1908#1908](https://github.com/Stellar-Light/stellarlight/issues/1908) | #1976 issue open, upd 2026-11-29; #1908 issue closed (completed), upd 2026-11-06 | no maintainer action; one third-party comment 2026-11-29 (cites a file that does not exist, see §2.4) | still reproduces 2026-11-30T17:05:18Z: one POST → HTTP 503 `unavailable:true`, no `Retry-After` | none; `scout.matchPartners` stays excluded; hold — no reply | TODO re-expose item: on maintainer action on #1976 |
| `sd-004` (declined-upstream) | sd-004: The RPC method reference pages describe pagination limits as " | [stellar-docs#2567#2567](https://github.com/stellar/stellar-docs/issues/2567); [stellar-docs#2572#2572](https://github.com/stellar/stellar-docs/pull/2572) | #2567 issue closed (completed), upd 2026-07-14; #2572 PR merged, upd 2026-07-10 | declined (closed completed after owner guidance) | not re-run (declined) | none | on drift or new evidence |
| `sd-005` (reported-upstream) | sd-005: The docs' agentic-payments coverage documents x402 and MPP mec | [stellar-docs#2565#2565](https://github.com/stellar/stellar-docs/issues/2565); [stellar-docs#3142#3142](https://github.com/stellar/stellar-docs/pull/3142) | #2565 issue open, upd 2026-11-14; #3142 PR open, upd 2026-11-14 | PR #3142 open, REVIEW_REQUIRED (merge state BLOCKED), 8/8 green; `bot:needs-decision` | still reproduces 2026-11-30T17:06:15Z: `agentic-payments.md:11` and `x402.md:11` still say "from the Coinbase Developer Platform" | none; hold — untouched open issue, stay silent | PR #3142 merged + deployed |
| `sd-009` (declined-upstream) | sd-009: The docs omit SEP-6's canonical interactive-component deprecat | [stellar-docs#2575#2575](https://github.com/stellar/stellar-docs/issues/2575) | #2575 issue closed (not_planned), upd 2026-07-14 | declined (not planned) | not re-run (declined) | none | on drift or new evidence |
| `sd-014` (reported-upstream) | Document Stellar transaction inclusion verification boundaries | [stellar-docs#2611#2611](https://github.com/stellar/stellar-docs/issues/2611) | #2611 issue open, upd 2026-11-14 | `bot:needs-decision`; our outline 2026-11-14; no maintainer decision | not re-run (content-gap finding; no upstream change since 2026-11-14) | none; hold — untouched open issue, stay silent | on maintainer decision |
| `sd-035` (reported-upstream) | Replace legacy Wallets Kit v1 references in current tutorials | [stellar-docs#2609#2609](https://github.com/stellar/stellar-docs/issues/2609); [stellar-docs#2659#2659](https://github.com/stellar/stellar-docs/pull/2659) | #2609 issue open, upd 2026-08-04; #2659 PR merged, upd 2026-07-21 | stopgap PR #2659 merged 2026-07-21; issue open, assigned | still reproduces 2026-11-30T17:06:15Z: tutorial installs `@creit.tech/stellar-wallets-kit@^1` (lines 214–244) | none; hold — untouched open issue, stay silent | on upstream activity |
| `sd-048` (reported-upstream) | CAP-0075 lists unsupported Poseidon2 S-box degrees | [stellar-protocol#2010#2010](https://github.com/stellar/stellar-protocol/issues/2010); [stellar-protocol#2059#2059](https://github.com/stellar/stellar-protocol/pull/2059) | #2010 issue closed (not_planned), upd 2026-11-02; #2059 PR open, upd 2026-11-03 | **our PR** #2059 open 27 days, 0 reviews, no reviewer requested, 5/5 green, MERGEABLE (BEHIND); issue #2010 closed not_planned by stale bot | still reproduces 2026-11-30T17:06:35Z: `core/cap-0075.md` master line 78 lists `3, 5, 7, or 11`; lines 124/157 say d=5 only; rs-soroban-env main `SUPPORTED_SBOX_DEGREES = [5]` | none; hold, optional reviewer request (§2.2) | review activity on #2059 |
| `sd-050` (reported-upstream) | Rewrite the JavaScript SDK section of client-sdks.mdx: TypeScript-firs | [stellar-docs#2561#2561](https://github.com/stellar/stellar-docs/issues/2561) | #2561 issue open, upd 2026-11-01 | issue open, assigned, `js-sdk-v17` label | still reproduces 2026-11-30T17:06:15Z: `client-sdks.md:25` says "`stellar-sdk` is the JavaScript library" | none; hold — untouched open issue, stay silent | on upstream activity |
| `sd-059` (reported-upstream) | Make ResponseField text findable in the docs search | [stellar-docs#2995#2995](https://github.com/stellar/stellar-docs/issues/2995) | #2995 issue open, upd 2026-11-03 | `bot:needs-decision`; last human comment ours 2026-11-03 | still reproduces 2026-11-30T17:04:48Z (Raven adapter, top 20): `op_bad_signer` returns no result-codes page | none; hold — untouched open issue, stay silent (TODO item says last checked 2026-11-09 — stamp can move to 2026-11-30) | on upstream action on #2995 |
| `sd-061` (reported-upstream) | 🫴 Refresh Claimable Balances guide | [stellar-docs#2752#2752](https://github.com/stellar/stellar-docs/pull/2752); [stellar-docs#2998#2998](https://github.com/stellar/stellar-docs/issues/2998) | #2752 PR open draft, upd 2026-08-26; #2998 issue open, upd 2026-11-02 | draft PR #2752 CONFLICTING, stale since 2026-08-26; issue #2998 bot-confirmed | still reproduces 2026-11-30T17:06:15Z: `claimable-balances.md:632` unchanged | none; hold — untouched open issue, stay silent | on upstream activity |
| `sd-070` (reported-upstream) | Document sparse contracttype unpacking (SDK v28) | [stellar-docs#2763#2763](https://github.com/stellar/stellar-docs/pull/2763) | #2763 PR open draft, upd 2026-08-18 | draft PR #2763 (leighmcculloch) open since 2026-08-18, 8/8 green | still reproduces 2026-11-30T17:06:15Z: lines 325–347 still say the read traps; no CAP-86/SDK 28 mention | none; hold — untouched open issue, stay silent | PR #2763 merged + deployed |
| `sd-074` (reported-upstream) | Update Scaffold Docs | [stellar-docs#2708#2708](https://github.com/stellar/stellar-docs/pull/2708) | #2708 PR open, upd 2026-11-03 | PR #2708 (zachfedor) open, CONFLICTING, REVIEW_REQUIRED; last bot comment 2026-11-03 | still reproduces 2026-11-30T17:06:15Z: `scaffold-stellar.md` lines 75/90/110 name `environments.toml` | none; hold — untouched open issue, stay silent | PR #2708 merged + deployed |
| `sd-077` (reported-upstream) | stellar.org pages disagree on Marketing Grants pre-launch eligibility | none (no public tracker) | n/a | no public tracker (forwarded privately 2026-11-17) | still reproduces 2026-11-30T17:06:35Z: both wordings still served | none | next round |
| `sd-081` (reported-upstream) | Fix broken JS SDK code snippets (invalid syntax, missing imports, unde | [stellar-docs#2562#2562](https://github.com/stellar/stellar-docs/issues/2562); [stellar-docs#2977#2977](https://github.com/stellar/stellar-docs/pull/2977); [stellar-docs#3083#3083](https://github.com/stellar/stellar-docs/pull/3083) | #2562 issue open, upd 2026-11-17; #2977 PR merged, upd 2026-11-03; #3083 PR merged, upd 2026-11-10 | PRs #2977, #3083 merged; issue #2562 open; last comment ours 2026-11-17 | **partial, still reproduces** 2026-11-30T17:06:15Z: `restore-data.md:42` `const { Api, assembleTransaction } = StellarRpc;` vs `submit-transaction-wait.md:40` `import { Api, Server }` | none; hold — untouched open issue, stay silent | on upstream activity |
| `sd-096` (declined-upstream) | Two wildcard redirects send old Smart Wallets and contract-interaction | [stellar-docs#3028#3028](https://github.com/stellar/stellar-docs/issues/3028) | #3028 issue closed (completed), upd 2026-11-05 | declined (maintainer closed 2026-11-05) | not re-run (declined) | none | on drift or new evidence |
| `sd-102` (declined-upstream) | Document RPC fresh-start and gap-check behavior for BACKFILL | [stellar-docs#2899#2899](https://github.com/stellar/stellar-docs/pull/2899) | #2899 PR merged, upd 2026-11-09 | declined (PR #2899 merged with the reviewed wording) | not re-run (declined) | none | on drift or new evidence |
| `sd-107` (reported-upstream) | Docs do not say that the network rejects a contract built for a newer  | [stellar-docs#3145#3145](https://github.com/stellar/stellar-docs/issues/3145); [stellar-docs#3149#3149](https://github.com/stellar/stellar-docs/pull/3149) | #3145 issue open, upd 2026-11-14; #3149 PR open, upd 2026-11-23 | PR #3149 APPROVED ×2 (kaankacar 11-23, ElliotFriend 11-23), CLEAN/MERGEABLE, 8/8 green, **unmerged 7 days** | still reproduces 2026-11-30T17:04:07Z (probe: `recurring`) and page read 17:06Z | none; hold (§2.6) | PR #3149 merged + deployed → probe |
| `sd-108` (reported-upstream) | Docs have no guidance on what to review before signing or how to treat | [stellar-docs#3146#3146](https://github.com/stellar/stellar-docs/issues/3146) | #3146 issue open, upd 2026-11-30 | community PR [#3220](https://github.com/stellar/stellar-docs/pull/3220) (EslaM-X) open, REVIEW_REQUIRED, fork preview unapproved; `bot:needs-decision` (options 1–4) undecided by maintainers | still reproduces 2026-11-30T17:06:35Z: `gh search code` for `blind signing` / `unsolicited` in stellar/stellar-docs → 0 paths | optional evidence line naming #3220; hold — maintainers' decision (§2.5) | #3220 merged or maintainer picks an option → recheck pages |
| `sd-110` (reported-upstream) | Lab Contract Explorer page lists JSON, Python, and Java as Stellar CLI | [stellar-docs#3151#3151](https://github.com/stellar/stellar-docs/issues/3151); [stellar-docs#3153#3153](https://github.com/stellar/stellar-docs/pull/3153) | #3151 issue open, upd 2026-11-14; #3153 PR open, upd 2026-11-24 | PR #3153 APPROVED (ElliotFriend 11-24; suggestion applied `26bdf26`), CLEAN/MERGEABLE, 8/8 green, **unmerged 6 days**; Lab-side sibling issue #3154 open | still reproduces 2026-11-30T17:04:07Z (probe: `recurring`) | optional evidence line (approval + `26bdf26`); hold (§2.6) | PR #3153 merged + deployed → probe |
| `sd-111` (reported-upstream) | stellar.org audit register titles 4 of 77 records Unnamed record | none (no public tracker) | n/a | no public tracker (forwarded privately 2026-11-17) | still reproduces 2026-11-30T17:06:35Z: 4 `Unnamed record` titles (2 Certora, 1 Certora/Code4rena/Zellic, 1 OtterSec) | none | next round |
| `sd-112` (reported-upstream) | Docs search omits the SEP-7 page for a query that contains its exact U | [stellar-docs#3163#3163](https://github.com/stellar/stellar-docs/issues/3163) | #3163 issue open, upd 2026-11-17 | `bot:needs-decision`; no maintainer decision | still reproduces 2026-11-30T17:04:47Z (Raven adapter, top 20): long query omits `/wallet/sep7`; bare `web+stellar:pay` ranks it #1 | none; hold — untouched open issue, stay silent | on maintainer decision |
| `sd-114` (reported-upstream) | Docs search omits the Stellar Transaction page for contract ID derivat | [stellar-docs#3170#3170](https://github.com/stellar/stellar-docs/issues/3170); [stellar-docs#3171#3171](https://github.com/stellar/stellar-docs/pull/3171); [stellar-raven#571#571](https://github.com/stellar-experimental/stellar-raven/issues/571) | #3170 issue closed (completed), upd 2026-11-27; #3171 PR merged, upd 2026-11-24; #571 issue closed (completed), upd 2026-11-27 | issue closed completed by PR #3171; our 2026-11-27 reopen request unanswered | **partial, still reproduces** 2026-11-30T17:04:47Z via production Raven `stellarDocs.search_docs` (top 20): primary query 0/20 from `stellar-transaction`; `addresses derived` 0/20; other three rank #4/#2/#1; controls #1 | none (state identical to 2026-11-27 recurrence); hold — no new comment (§2.3) | maintainer reply/reopen on #3170, or re-rank of primary query into top 5 |
| `cs-001` (reported-upstream) | codemode: searchConnectors matches unrelated methods through short tok | [agents#2296#2296](https://github.com/cloudflare/agents/issues/2296) | #2296 issue open, upd 2026-09-17 | issue open, assigned; npm `@cloudflare/codemode` latest still 0.5.6 | trigger not fired 2026-11-30T17:05:37Z (no release past 0.5.6); not re-executed | none; hold — untouched open issue, stay silent | codemode release > 0.5.6 |
| `cs-004` (reported-upstream) | CCTP Stellar contracts reference names handle_receive_* but the deploy | [stellar-cctp#36#36](https://github.com/circlefin/stellar-cctp/issues/36) | #36 issue open, upd 2026-11-02 | issue open, 0 comments | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `cs-005` (reported-upstream) | Stellar to Arc quickstart labels threshold 1000 as Fast Transfer, but  | [stellar-cctp#37#37](https://github.com/circlefin/stellar-cctp/issues/37) | #37 issue open, upd 2026-11-02 | issue open, 0 comments | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `cs-006` (verified) | Paxos stellar.toml names the pre-conversion LLC entity | none (no public tracker) | n/a | **not filed** — no public owning repo (intake `unclear`); held for owner-authorized support contact | still reproduces 2026-11-30T17:04:07Z (probe: `Paxos Trust Company LLC is`) | none; stays `verified` (hold documented in TODO) | intake repo found or owner authorizes contact |
| `cs-007` (reported-upstream) | README expands MPP as Managed Payment Protocol; the code and UI use Ma | [stellar-8004#71#71](https://github.com/trionlabs/stellar-8004/issues/71) | #71 issue open, upd 2026-11-06 | issue open, 0 comments | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `cs-008` (declined-upstream) | CAP-0046-06 names the SAC executable CONTRACT_EXECUTABLE_TOKEN; the XD | [stellar-protocol#2056#2056](https://github.com/stellar/stellar-protocol/issues/2056) | #2056 issue closed (not_planned), upd 2026-11-03 | declined (leighmcculloch, not planned) | not re-run (declined) | none | on drift or new evidence |
| `cs-010` (reported-upstream) | createAI: string catalog models drop Anthropic adaptive thinking and e | [agents#2809#2809](https://github.com/cloudflare/agents/issues/2809); [agents#2790#2790](https://github.com/cloudflare/agents/issues/2790); [agents#2631#2631](https://github.com/cloudflare/agents/issues/2631) | #2809 issue open, upd 2026-11-03; #2790 issue closed (not_planned), upd 2026-11-03; #2631 issue open, upd 2026-10-20 | issue #2809 open, bot-confirmed, assigned; no linked PR; npm `agents` moved 0.33.0 → 0.34.1 (2026-11-25) | still reproduces in source 2026-11-30T17:05:56Z at tag `agents@0.34.1` and main: `language.ts:422` `format: "chat-completions"`; chat-completions wire reads only `reasoningEffort` (traced; repro not re-run) | optional dated recurrence for 0.34.1; hold — untouched open issue, stay silent | linked PR or release note touching createAI wire |
| `cs-012` (reported-upstream) | codemode: DynamicWorkerExecutor reports no error when sandbox code thr | [agents#2897#2897](https://github.com/cloudflare/agents/issues/2897); [agents#2898#2898](https://github.com/cloudflare/agents/pull/2898) | #2897 issue open, upd 2026-11-17; #2898 PR open, upd 2026-11-17 | bot PR #2898 open since 2026-11-17 (merge state `unstable`); npm latest 0.5.6 | still reproduces in source 2026-11-30T17:05:56Z: `packages/codemode/src/executor.ts:511` on main still returns `error: err.message` (traced, not executed) | none; hold — untouched open issue, stay silent | codemode release > 0.5.6 carrying #2898 |
| `wai-001` (declined-upstream) | workers-ai-provider rejects the Unified Billing moonshotai/Kimi catalo | [ai#634#634](https://github.com/cloudflare/ai/issues/634); [ai#639#639](https://github.com/cloudflare/ai/pull/639) | #634 issue closed (not_planned), upd 2026-11-02; #639 PR closed, upd 2026-10-20 | declined (package frozen) | not re-run (declined) | none | on drift or new evidence |
| `sk-004` (reported-upstream) | sk-004: Two lumenloop-skills playbooks teach that findavpassages yield | [lumenloop-skills#1#1](https://github.com/lumenloop/lumenloop-skills/issues/1) | #1 issue open, upd 2026-07-07 | issue open, 0 comments; HEAD unchanged | unchanged by commit identity (HEAD `a87ca957`, same as last check); not re-executed | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-005` (reported-upstream) | sk-005: The Lumenloop skill corpus lacks machine-readable audience and | [lumenloop-skills#2#2](https://github.com/lumenloop/lumenloop-skills/issues/2) | #2 issue open, upd 2026-07-09 | issue open, 0 comments; lumenloop-skills HEAD `a87ca957` (2026-10-12) unchanged | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-007` (reported-upstream) | sk-007: The ecosystem-digest skill hard-codes a stale 2026-06-08 recen | [lumenloop-skills#3#3](https://github.com/lumenloop/lumenloop-skills/issues/3) | #3 issue open, upd 2026-07-09 | issue open, 0 comments; HEAD unchanged | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-014` (reported-upstream) | develop-secure-contracts omits Stellar terms and overstates its securi | [openzeppelin-skills#13#13](https://github.com/OpenZeppelin/openzeppelin-skills/issues/13) | #13 issue open, upd 2026-08-11 | issue open, 0 comments | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-015` (reported-upstream) | Scope generic Stellar triggers to OpenZeppelin-specific skills | [openzeppelin-skills#14#14](https://github.com/OpenZeppelin/openzeppelin-skills/issues/14) | #14 issue open, upd 2026-08-11 | issue open, 0 comments | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-022` (reported-upstream) | OpenZeppelin upgrade skill teaches retired derive APIs as current | [openzeppelin-skills#16#16](https://github.com/OpenZeppelin/openzeppelin-skills/issues/16); [openzeppelin-skills#14#14](https://github.com/OpenZeppelin/openzeppelin-skills/issues/14) | #16 issue open, upd 2026-09-09; #14 issue open, upd 2026-08-11 | issue open, 0 comments | still reproduces 2026-11-30T17:04:07Z (probe) | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-025` (reported-upstream) | Version the skill around V1 mainnet and V2 beta protocol profiles | [trustlesswork-skill#6#6](https://github.com/Trustless-Work/trustlesswork-skill/issues/6) | #6 issue open, upd 2026-10-03 | issue #6 open; repo HEAD moved today (`1aa9d783`, PR #22 CCTP docs, 2026-11-30T14:47Z) | still reproduces 2026-11-30T17:07:06Z at HEAD: `trustless-work-dev/skills/api/v2/core-concepts.md:30` "Never `Authorization: Bearer`" | none; hold — untouched open issue, stay silent (FYI: new upstream commit vs Raven pin `80e2467f` → expect a skills-pin drift issue) | on upstream activity |
| `sk-029` (reported-upstream) | Four Core API error codes have no page at the ungrouped errors/<code>  | [trustlesswork-skill#20#20](https://github.com/Trustless-Work/trustlesswork-skill/issues/20) | #20 issue open, upd 2026-10-27 | issue open, 0 comments | still reproduces 2026-11-30T17:06:35Z: four ungrouped error URLs → 404, control → 200; template line 215 unchanged at HEAD | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-030` (reported-upstream) | Six Lumenloop skill files still name Freighter after the wallet became | [lumenloop-skills#6#6](https://github.com/lumenloop/lumenloop-skills/issues/6) | #6 issue open, upd 2026-11-02 | issue open, 0 comments; HEAD unchanged | unchanged by commit identity (HEAD `a87ca957` = finding's commit) | none; hold — untouched open issue, stay silent | on upstream activity |
| `sk-031` (reported-upstream) | skills.stellar.org still publishes the deleted soroban skill with obso | [stellar-dev-skill#172#172](https://github.com/stellar/stellar-dev-skill/issues/172) | #172 issue open, upd 2026-11-02 | issue open; triage bot confirmed 2026-11-02; workflow still `keep_files: true` | still reproduces 2026-11-30T17:06:35Z: `skills/soroban/SKILL.md` HTTP 200, 71331 bytes, 12 `wasm32-unknown-unknown` lines | none; hold — untouched open issue, stay silent | owner applies workflow cleanup patch |
| `ll-001` (reported-upstream) | Expose an unambiguous week date for weekly-roundup canonical URLs | [lumenloop-backend#21#21](https://github.com/lumenloop/lumenloop-backend/issues/21) | #21 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-002` (reported-upstream) | State of Stellar Q1 2026 exposes only summary-length text | [lumenloop-backend#22#22](https://github.com/lumenloop/lumenloop-backend/issues/22) | #22 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-003` (reported-upstream) | ll-003: Make get_regions a controlled, typed geography vocabulary | [lumenloop-backend#23#23](https://github.com/lumenloop/lumenloop-backend/issues/23) | #23 issue open, upd 2026-07-13 | issue open; only Raven comments | still reproduces 2026-11-30T17:05:10Z via production Raven `lumenloop.get_regions` (`africa`/`Africa`, `mena`/`MENA` all present; count 100); local probe `inconclusive` (no `LUMENLOOP_API_KEY` in this worktree) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-004` (reported-upstream) | Partner-authenticated GET /v1/tools omits account-scoped tools adverti | [lumenloop-backend#42#42](https://github.com/lumenloop/lumenloop-backend/issues/42) | #42 issue open, upd 2026-07-27 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-27; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-005` (reported-upstream) | External find_content_by_entity accepts person but returns a successfu | [lumenloop-backend#19#19](https://github.com/lumenloop/lumenloop-backend/issues/19) | #19 issue open, upd 2026-07-13 | issue open; no maintainer comment | still reproduces 2026-11-30T17:07:26Z (Raven): `find_content_by_entity` person → ok, all-empty | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-006` (reported-upstream) | Production semantic article search still misses current recurring repo | [lumenloop-backend#18#18](https://github.com/lumenloop/lumenloop-backend/issues/18) | #18 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-007` (reported-upstream) | Prevent event summary prose from contradicting structured event dates | [lumenloop-backend#20#20](https://github.com/lumenloop/lumenloop-backend/issues/20) | #20 issue open, upd 2026-07-13 | issue open; only Raven comments | still reproduces 2026-11-30T17:05:10Z via production Raven `lumenloop.search_content_semantic` (ids 1597/1598: `start_at` 2026-06-27, prose "July 27"); local probe `inconclusive` (no key) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-008` (reported-upstream) | Correct or qualify directory coverage and region fields for LOBSTR and | [stellar-ecosystem-db#3#3](https://github.com/lumenloop/stellar-ecosystem-db/issues/3) | #3 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-009` (reported-upstream) | Correct Messari Q1 report attribution in published RWA and developer m | [lumenloop-backend#25#25](https://github.com/lumenloop/lumenloop-backend/issues/25) | #25 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-010` (reported-upstream) | Add source and measurement-scope provenance to RWA milestones in weekl | [lumenloop-backend#27#27](https://github.com/lumenloop/lumenloop-backend/issues/27) | #27 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-011` (reported-upstream) | Correct YieldBlox incident summaries: units, scope, and recovery statu | [lumenloop-backend#24#24](https://github.com/lumenloop/lumenloop-backend/issues/24) | #24 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-012` (reported-upstream) | search_directory broad RWA queries omit known records and lack product | [lumenloop-backend#29#29](https://github.com/lumenloop/lumenloop-backend/issues/29) | #29 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-013` (reported-upstream) | get_scf_submissions external response omits award/payment semantics | [lumenloop-backend#26#26](https://github.com/lumenloop/lumenloop-backend/issues/26) | #26 issue open, upd 2026-09-17 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-09-17; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-014` (reported-upstream) | Expose match provenance and soft-empty semantics for project-content r | [lumenloop-backend#30#30](https://github.com/lumenloop/lumenloop-backend/issues/30) | #30 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-015` (reported-upstream) | Correct Protocol 27 activation date in the July 3 weekly roundup | [lumenloop-backend#28#28](https://github.com/lumenloop/lumenloop-backend/issues/28) | #28 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-016` (reported-upstream) | Preserve provenance for disputed historical causal accounts | [lumenloop-backend#31#31](https://github.com/lumenloop/lumenloop-backend/issues/31) | #31 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-017` (reported-upstream) | ll-017: Add explicit exact-match provenance to named-person semantic a | [lumenloop-backend#36#36](https://github.com/lumenloop/lumenloop-backend/issues/36) | #36 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-018` (reported-upstream) | get_scf_submissions: exact slug "band" also returns unrelated "bando"  | [lumenloop-backend#34#34](https://github.com/lumenloop/lumenloop-backend/issues/34) | #34 issue open, upd 2026-08-11 | issue open; no maintainer comment | consistent 2026-11-30T17:07:26Z (Raven): `get_scf_submissions({slug:"band"})` returns 2 submissions (project identity not re-read) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-019` (reported-upstream) | find_av_passages response schema conflicts with live payload and field | [lumenloop-backend#35#35](https://github.com/lumenloop/lumenloop-backend/issues/35) | #35 issue open, upd 2026-08-19 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-08-19; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-020` (reported-upstream) | Keep pre-vote Protocol 27 coverage from standing in for current activa | [lumenloop-backend#32#32](https://github.com/lumenloop/lumenloop-backend/issues/32) | #32 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-022` (reported-upstream) | Preserve source-qualified CCTP milestones in generated content | [lumenloop-backend#38#38](https://github.com/lumenloop/lumenloop-backend/issues/38) | #38 issue open, upd 2026-11-06 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-11-06; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-023` (reported-upstream) | Expose structured release-state metadata for Confidential Tokens conte | [lumenloop-backend#39#39](https://github.com/lumenloop/lumenloop-backend/issues/39) | #39 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-024` (reported-upstream) | Preserve schedule supersession in Meridian event records | [lumenloop-backend#33#33](https://github.com/lumenloop/lumenloop-backend/issues/33) | #33 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-025` (reported-upstream) | Preserve planned-versus-shipped maturity in Quantum Preparedness Plan  | [lumenloop-backend#37#37](https://github.com/lumenloop/lumenloop-backend/issues/37) | #37 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-026` (reported-upstream) | Preserve announcement, scheduled-effective, and first-trade dates in c | [lumenloop-backend#40#40](https://github.com/lumenloop/lumenloop-backend/issues/40) | #40 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-027` (reported-upstream) | Add dated asset/feed scope to the RedStone SEP-40 re-coverage | [lumenloop-backend#41#41](https://github.com/lumenloop/lumenloop-backend/issues/41) | #41 issue open, upd 2026-07-13 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-07-13; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-028` (reported-upstream) | Reject or echo the sort field in list_documents instead of ignoring un | [lumenloop-backend#43#43](https://github.com/lumenloop/lumenloop-backend/issues/43) | #43 issue open, upd 2026-08-19 | issue open; no maintainer comment | inconclusive 2026-11-30 (Raven host validation rejects the unknown `sort` before the upstream call; no key for a direct call) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-029` (reported-upstream) | find_av_passages response schema conflicts with live payload and field | [lumenloop-backend#35#35](https://github.com/lumenloop/lumenloop-backend/issues/35) | #35 issue open, upd 2026-08-19 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-08-19; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-030` (reported-upstream) | Lumenloop project records count sub-products without naming them | [lumenloop-backend#44#44](https://github.com/lumenloop/lumenloop-backend/issues/44) | #44 issue open, upd 2026-09-09 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-09-09; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-031` (reported-upstream) | Document reads reject the string IDs returned by search and document r | [lumenloop-backend#46#46](https://github.com/lumenloop/lumenloop-backend/issues/46) | #46 issue open, upd 2026-10-09 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-10-09; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-032` (reported-upstream) | The freighter directory record omits the Varial name and current websi | [stellar-ecosystem-db#13#13](https://github.com/lumenloop/stellar-ecosystem-db/issues/13) | #13 issue open, upd 2026-11-02 | issue open; no maintainer comment | still reproduces 2026-11-30T17:07:26Z (Raven): `freighter` title Freighter, `other_names` [], no Varial | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-033` (reported-upstream) | The Slender directory description incorrectly says ordinary borrowing  | [stellar-ecosystem-db#14#14](https://github.com/lumenloop/stellar-ecosystem-db/issues/14) | #14 issue open, upd 2026-11-02 | issue open; no maintainer comment | still reproduces 2026-11-30T17:07:26Z (Raven): `slender` says "borrow assets without collateral" | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-034` (reported-upstream) | search_directory omits the exact Blend match when limit is 1 | [lumenloop-backend#48#48](https://github.com/lumenloop/lumenloop-backend/issues/48) | #48 issue open, upd 2026-11-02 | issue open; no maintainer comment | still reproduces 2026-11-30T17:07:26Z (Raven): `search_directory({query:"Blend",limit:1})` → `account-demolisher` | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-035` (reported-upstream) | list_documents silently ignores unknown argument names despite additio | [lumenloop-backend#49#49](https://github.com/lumenloop/lumenloop-backend/issues/49) | #49 issue open, upd 2026-11-02 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-11-02; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-036` (reported-upstream) | Seven indexed Aquarius proposals contain an HTML payload title and hav | [lumenloop-backend#50#50](https://github.com/lumenloop/lumenloop-backend/issues/50) | #50 issue open, upd 2026-11-02 | issue open; no maintainer comment | still reproduces 2026-11-30T17:07:26Z (Raven): 5 `<img src=x onerror=alert(1)> w50c` proposal rows in top 30 | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-037` (reported-upstream) | get_related_projects reports a successful empty result for an unavaila | [lumenloop-backend#51#51](https://github.com/lumenloop/lumenloop-backend/issues/51) | #51 issue open, upd 2026-11-02 | issue open; no maintainer comment | inconclusive 2026-11-30 (Raven host validation rejected my argument shape; not retried) | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-038` (reported-upstream) | The xBull directory description advertises mobile platforms with unava | [stellar-ecosystem-db#15#15](https://github.com/lumenloop/stellar-ecosystem-db/issues/15) | #15 issue open, upd 2026-11-02 | issue open; no maintainer comment | still reproduces 2026-11-30T17:07:26Z (Raven): `xbull` lists Android and iOS unqualified | none; hold — untouched open issue, stay silent | on upstream activity |
| `ll-039` (reported-upstream) | Coverage request: ingest the National Bank of Ukraine statement on the | [lumenloop-backend#52#52](https://github.com/lumenloop/lumenloop-backend/issues/52) | #52 issue open, upd 2026-11-17 | issue open; no maintainer comment | not re-run (no upstream activity since 2026-11-17; outside the closed/merged/fix-claim set) | none; hold — untouched open issue, stay silent | on upstream activity |

Rows: 81 findings. "not re-run" rows had no upstream activity since the date shown and fall outside the closed / merged / fix-claim set the brief requires re-execution for.
