# 2.2a plan: Software Versions case (dated run, outcome "page lists Mainnet Protocol 30")

Lead: Claude Opus 5.5 (`claude-opus-5-5`), agentpc `t2px`, timer-started, no parent. Worktree
`/home/tyler/code/raven-wt/np-2.2a`, branch `np/2.2a-software-versions`, base `origin/main` `eb71eb66`.
Spec: [PRESTAGE.md](../1.4/dated/PRESTAGE.md) sections 1, 5 ("2.2a"), 6 and 7.

## Decision this run changes

`q-infra-software-versions-current-protocol` pins the Protocol 29 release set and is due 2026-11-30.
It moves to the Protocol 30 Mainnet set that the Software Versions page now lists, and gets a quarter
`reverifyBy` (2027-02-08) and a `present` source sentinel.

## State (probe 2026-11-30T06:00:33Z, scratch `probe-1.json`; re-checked by hand at 06:10Z)

- Mainnet: Horizon root `current_protocol_version` 30 (ledger 65746465, closed 2026-11-30T06:00:26Z);
  RPC `getLatestLedger` `protocolVersion` 30 (sequence 65746466). Activation L = 65633432
  (2026-11-23T17:00:06Z, protocol 30), L-1 = 65633431 (protocol 29). Matches run 2.1 (#553).
- Page `https://developers.stellar.org/docs/networks/software-versions.md`: first heading
  `## Protocol 30 (Mainnet, November 23, 2026)`; rows Stellar Core `30.0.0`, Smart Contract Rust SDK
  `29.0.1`, Stellar CLI `30.0.1`, Stellar RPC `v30.0.1`, Stellar Horizon `v30.0.1`. Also
  `Protocol 30 (Testnet, November 3, 2026)` (Rust SDK `30.0.0-rc.1`, RPC/Horizon `v30.0.0`).
- GitHub releases (class B): stellar-core v30.0.0 2026-10-16; stellar-rpc v30.0.1 2026-11-12;
  stellar-horizon v30.0.1 2026-11-12; stellar-cli v30.0.1 2026-11-03; rs-soroban-sdk **v30.0.0
  stable 2026-11-24T02:45Z**, v29.0.1 2026-10-12.
- crates.io (class C): soroban-sdk `max_stable_version` 30.0.0 (2026-11-24T02:49Z).
- Bell guide (class A): schedule line "November 23, 2026, 1700 UTC —Mainnet upgrade vote (complete;
  Mainnet is on Protocol 30)"; release list Core v30.0.0, Horizon/RPC/Galexie v30.0.1 (supersede
  v30.0.0), Stellar CLI v30.0.1, "Rust SDK (Soroban) 30.0.0-rc.1 (stable release to follow)".
- Upstream: stellar/stellar-docs#3189 (merged 2026-11-24T17:04Z) set the P30 Mainnet Rust SDK row
  from `30.0.0-rc.1` to `29.0.1` because the CLI refuses rc-built contracts on Mainnet; its body says
  "This row should move to `30.0.0` once that is released." stellar/stellar-docs#3198 (open, filed
  upstream 2026-11-24, not by this repo) asks for `30.0.0` in both P30 tables. #3189's one commit is
  authored 2026-11-23T20:21Z, so it was written before soroban-sdk 30.0.0 (2026-11-24T02:45Z) and
  merged after it.

So: three-state test gives **"page lists Mainnet Protocol 30" → pin**. One sub-claim differs between
sources: the Rust SDK for Protocol 30 (page 29.0.1; GitHub and crates.io stable 30.0.0; Bell guide
30.0.0-rc.1). Neither figure is false: 29.0.1 builds contracts that deploy and run on Protocol 30
(#3189), and 30.0.0 is the stable Protocol 30 SDK. Encoding: pin it source-relative ("the page
lists Rust SDK 29.0.1") and add a symmetric grader caution accepting either attributed figure. No
cap, so no `improvements/` finding is needed: the lag is already tracked upstream in #3198, which we
did not file, and the TODO bullet will carry #3198 as the recheck trigger. (PRESTAGE files a finding
only in the "page lags" state, which this is not.)

## Steps and files

1. **Case** `eval/qa/corpus/battery/tooling-infra/q-infra-software-versions-current-protocol.json`:
   - `golden.answer`: the dated Protocol 30 statement (as of 2026-11-30, activated 2026-11-23), the
     page section and its five Mainnet rows from the State section, the stable soroban-sdk 30.0.0
     release date, and the re-read behaviour. Text as committed in the case file (cite id and field;
     not quoted here). Review 1 dropped a false timing clause about the SDK row.
   - `golden.keyFacts`: unchanged (all three are behavioural).
   - `golden.avoid`: unchanged (still true: P30 Mainnet lists Rust SDK 29.0.1; P29 lists CLI 28.1.0).
   - `golden.notes` (review 5, 6; review 7 wording trap: keep the "not wrong when attributed" form,
     never a cap form): the dated page row set; a symmetric caution accepting Rust SDK 29.0.1 or
     30.0.0 when attributed to the page or the SDK release; the earlier-or-later-release leniency
     for RPC and Horizon; and the then-current-protocol grading rule. Text as committed in the case
     file.
   - `truth.asOf` 2026-11-30; `truth.reverifyBy` 2027-02-08; `truth.notes` rewritten (P30 pinned;
     the Rust SDK row: #3189 written 2026-11-23 before soroban-sdk 30.0.0, merged 2026-11-24 after
     it; stellar-docs#3198 asks for 30.0.0, recheck when it closes or the row sentinel drifts; the
     page's P29 Mainnet Rust SDK row now reads 29.0.1, so after the P30 row flips the `avoid` rests on
     the CLI half (P29 CLI 28.1.0); next protocol vote) (review 6, 9); `truth.sources`
     replaced by the 2026-11-30 observations above (A page x2, A Bell guide, F Horizon root, F RPC
     `getLatestLedger`, B five GitHub release lists, B stellar-docs#3189 diff, C crates.io), keeping
     the page's P29 CLI row as the `avoid` support.
   - `truth.corroboration` replaced by five rows: (1) Mainnet runs P30 since 2026-11-23,
     `confirmed-as-of` (F Horizon, F RPC, A Bell guide schedule line, A page heading); (2) page lists
     Core 30.0.0, RPC/Horizon/CLI 30.0.1 for P30 Mainnet, `confirmed-as-of` (A page, B GitHub
     releases, A Bell guide release list); (3) page lists Rust SDK 29.0.1 for P30 Mainnet,
     `confirmed-as-of` (A page, B stellar-docs#3189 merged diff, B rs-soroban-sdk v29.0.1 release 2026-10-12T22:19:44Z,
     review 8); (4) soroban-sdk 30.0.0 is the first stable SDK with the Protocol 30 features, stable
     since 2026-11-24, `confirmed` (B GitHub release v30.0.0 with its notes "### Protocol 30 —
     CAP-0084 … CAP-0087 • ML-DSA signature verification", C crates.io, B #3189 body "SDK 29 has no
     Protocol 30 features", review 1); (5) "Rust SDK or CLI major always equals
     the protocol number" `contradicted` (A page: P30 Rust SDK 29.0.1, P29 CLI 28.1.0).
   - `truth.verified`: date 2026-11-30, by "dated run 2.2a lead (Claude Opus 5.5), executor (Claude
     Sonnet 5.5)", evidence = the URLs and quotes above, `rootCause: ["freshness-drift"]`.
   - `truth.status` stays `confirmed`; `tags.freshness` stays `scheduled`; lifecycle untouched.
2. **Sentinel** `eval/qa/source-sentinels.json`: add `software-versions-protocol-30-mainnet`
   (`caseId` the case, `caseAsOf` 2026-11-30, url the page `.md`, `present` pattern
   `Protocol 30 \(Mainnet`, JSON-escaped). Add a second `present` sentinel
   `software-versions-p30-mainnet-rust-sdk` (same url and `caseAsOf`), pattern
   ``Protocol 30 \(Mainnet(?:(?!## Protocol).)*?Smart Contract Rust SDK \| `29\.0\.1` `` so the row
   flip to 30.0.0 shows as drift (review 4). No test edit (no `mainnet-protocol-29` rename in this run).
3. **Register** `eval/qa/consistency-register.json`: hand-edit the Bell trap `disposition` sentence
   "q-infra-software-versions-current-protocol reverifyBy 2026-11-30 re-reads the Software Versions
   page after the vote." → "2026-11-30 dated run 2.2a: the Software Versions page lists Protocol 30
   (Mainnet, November 23, 2026); q-infra-software-versions-current-protocol reverifyBy 2027-02-08."
   Append to cluster-024 `note`: "2026-11-30: q-infra-software-versions-current-protocol pins the
   Protocol 30 Mainnet release set and carries a symmetric Rust SDK caution (page 29.0.1, stable
   30.0.0; no cap)." Say nothing about other members (review 3). The disposition date lands in the
   same commit as the case's `reverifyBy`; the other quoted dates stay (review 7). Then
   `npm run eval:qa:compile` and `npm run eval:qa:register`.
   **Closure:** not every member of every reopened entry was read in full, so per section 6 this
   run closes none: no `--review`, no `reSwept` written; 0 new entries left open (review 2: use
   this run-level form in EXEC.md, REPORT.md, the PR body and the TODO).
4. **Sibling sweep**: open only the ids `sibling-check.mjs` printed (in the lead's scratch, not
   committed); confirm none contradicts the P30 release set; record "no judge-facing change" and
   the reason in EXEC.md without naming ids beyond the dated cases.
5. **TODO** `.agents/TODO.md`: priorities line (2.2a merged), Bell/P30 bullet ("Still open … run
   2.2a" → done, due 2027-02-08), "Software Versions (not filed)" bullet (page lists P30; Rust SDK
   row trigger is stellar-docs#3198 (filed upstream, not by this repo) or the row sentinel; file nothing unless the page regresses), register count line
   ("run 2.2a: 0 new").
6. **Re-derivation review** (review 10): after the executor commits, a Codex Sol-tier child
   re-derives each changed claim from live sources without this plan, REVIEW.md or PRESTAGE's
   tables; the executor reconciles its findings; tier, model and effort go in REPORT.md.
7. **Ledger** row for 2.2a in `.agents/rounds/2026-11-16-next-phase.md` (lead), REPORT.md (lead).

## Gates (bare, PRESTAGE section 7)

`npm run eval:qa:compile`; `npm run eval:qa:lint -- --since origin/main --stale --enforce-floors`;
`npm run eval:qa:register`; `npm run eval:qa:sentinels -- --ids software-versions-protocol-30-mainnet,software-versions-p30-mainnet-rust-sdk`;
`npm run eval:selftest`; `npm test`; `npm run secrets:scan -- --tree`. Parsed-JSON compare: only this
case changes in `cases.json` / `sample.json` / lifecycle registry. No improvements gates (no finding).

## Stop rule and risks

- Stop and leave the PR open if CI is red or the review is unreconciled at 2026-11-30 20:00 UTC.
- Risk: the Rust SDK row changes to 30.0.0 before `reverifyBy`; the symmetric caution keeps both
  correct, and the TODO trigger on #3198 prompts a text refresh.
- Risk: QA lint wants corroboration for the version key fact or a `disputed` status for the SDK row.
  Rows (3) and (4) are both `confirmed`/`confirmed-as-of` facts about different sources, so the case
  stays `confirmed`; if the lint disagrees, follow the lint.
- Risk: QA lint output can print golden text of other cases (TODO "Stop QA lint from printing golden
  text"); run it with `--since origin/main` and if it shows another case's text, log the id to
  `~/.local/state/raven-dated/2.2a-EXPOSURE.txt` and report "exposure: 1".
- No model-calling eval, no paid call, no re-judge (stored verdicts on this id predate the change).

## Review reconciliation

Fable plan review ([REVIEW.md](REVIEW.md), `claude-fable-5-2`, high): 10 findings (2 blocking,
4 should, 4 nit), all adopted above.

## Needs from orchestrator or owner

None. The no-finding choice for the Rust SDK row is the lead's call within PRESTAGE section 5.
