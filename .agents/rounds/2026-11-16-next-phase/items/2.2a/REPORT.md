# Run 2.2a report: Software Versions case

> **Blocker, resolved the same day.** CI `test` was red on `main` and on this pull request for a
> reason outside this run. From 2026-11-29 the QA lint reported `[mass-review] mass review is
> required by quarter` (`eval/qa/corpus/lifecycle-policy.json`: `cadenceAnchorOn` 2026-08-29,
> `massReview.state` `none`), and `test/qa-corpus-lint.test.mjs` failed one case on the same
> trigger. Both reproduced on an untouched `origin/main` (`eb71eb66`). The fix was an owner decision
> outside this run's write set (PRESTAGE section 1). The lead alerted in issue
> [#579](https://github.com/stellar-experimental/stellar-raven/issues/579); the `hc` alert to the
> orchestrator was denied ("agentpc may only reach the terminals here that started its own"). At
> 17:47Z #582 opened the quarterly mass review, and its ledger lets run 2.2a proceed during the
> review. The lead merged `main` (`cd36bfc4`) into this branch, re-ran compile, register and every
> gate (below), and merged before the 20:00Z cutoff.
>
> **Deviation:** PRESTAGE says to switch to outcome X after two red attempts. This run did not.
> The red check came from a date and failed identically on `main`, so an X commit (a `reverifyBy`
> extension only) would have been just as red, and it would have dropped verified Protocol 30
> truth.

- **Outcome: page lists Mainnet Protocol 30 (pin).** Mainnet runs Protocol 30. The Software Versions
  page lists `Protocol 30 (Mainnet, November 23, 2026)`.
- **Lead:** Claude Opus 5.5 (`claude-opus-5-5`), agentpc `t2px`, timer-started, no parent.
- **Pull request:** [#580](https://github.com/stellar-experimental/stellar-raven/pull/580), squash-merged by the lead; the post-merge report records the merge commit.
- **Deploy:** not needed (`eval/qa` data and records; no Worker bytes change).
- **Exposure: 0.**
- **Spend:** no model-calling eval, no paid call, no re-judge. Stored verdicts on the edited id
  predate the change. Subscription CLIs only, USD 0 API.

## Ids edited

`q-infra-software-versions-current-protocol` only. `golden.answer`, `golden.notes` and the `truth`
block changed. `golden.keyFacts` and `golden.avoid` are unchanged. `truth.asOf` is 2026-11-30 and
`reverifyBy` is 2027-02-08. Root cause: `freshness-drift`. New `present` sentinels
`software-versions-protocol-30-mainnet` (the heading) and `software-versions-p30-mainnet-rust-sdk`
(the Protocol 30 Mainnet Rust SDK row, so a change to `30.0.0` shows as drift). There is no sentinel
rename and no test edit.

The Rust SDK row is recorded source-relative. The page lists `29.0.1` (stellar-docs#3189, merged
2026-11-24T17:04Z), while soroban-sdk `30.0.0` has been stable since 2026-11-24T02:45Z
(stellar-docs#3198, open, asks for `30.0.0`; filed upstream, not by this repo). The notes accept
either figure when its source is described accurately. There is no cap and no `improvements/`
finding: PRESTAGE files a finding only in the "page lags" state, and the upstream issue already
exists.

## Evidence rows (observed 2026-11-30)

| Claim | Class | URL | observedAt | Value or quote |
|---|---|---|---|---|
| Mainnet protocol today | F | `https://horizon.stellar.org/`; `https://mainnet.sorobanrpc.com` `getLatestLedger` | 06:00Z, 06:09Z | `current_protocol_version` 30 (ledger 65746465 and 65746572); RPC `protocolVersion` 30. Activation L 65633432 (17:00:06Z, P30), L-1 65633431 (P29) |
| Heading "Protocol 30 (Mainnet" and its rows | A | `https://developers.stellar.org/docs/networks/software-versions.md` | 06:00Z, 06:10Z | `## Protocol 30 (Mainnet, November 23, 2026)`: Core `30.0.0`, Rust SDK `29.0.1`, CLI `30.0.1`, RPC `v30.0.1`, Horizon `v30.0.1` |
| Release set for Protocol 30 | A, B, C | Bell upgrade guide; GitHub releases of `stellar-core`, `stellar-rpc`, `stellar-horizon`, `stellar-cli`, `rs-soroban-sdk`; crates.io | 06:05Z | Guide: Core v30.0.0, Horizon/RPC v30.0.1 ("install v30.0.1 rather than v30.0.0"), CLI v30.0.1, Rust SDK 30.0.0-rc.1 "(stable release to follow)". GitHub: core v30.0.0 2026-10-16; rpc and horizon v30.0.1 2026-11-12; cli v30.0.1 2026-11-03; rs-soroban-sdk v30.0.0 2026-11-24 (stable), v29.0.1 2026-10-12. crates.io soroban-sdk `max_stable_version` 30.0.0 |

## Gates (run bare by the lead after merging `main` at `cd36bfc4`)

- `eval:qa:compile`: exit 0, no change after the merge.
- `eval:qa:lint -- --since origin/main --stale --enforce-floors`: exit 0, 0 errors, 99 warnings,
  none on the edited case. (Before #582: exit 1, 1 `[mass-review]` error, also on `main`.)
- `eval:qa:register`: exit 0, up to date. `-- --check`: exit 0.
- `eval:qa:sentinels -- --ids software-versions-protocol-30-mainnet,software-versions-p30-mainnet-rust-sdk`:
  exit 0, both hold (matches 1).
- `eval:selftest`: exit 0.
- `npm test`: exit 0, 4197 passed, 3 expected fail, 5 skipped. (Before #582: 1 failure, the
  mass-review test.)
- `secrets:scan -- --tree`: exit 0.
- Parsed compare against `origin/main`: `cases.json` 247/247 cases and `lifecycle-registry.json`
  differ only on the edited id; `sample.json` differs only in `corpusContentSha256`;
  `tool-cases.json` is unchanged.
- No improvements gates ran (no finding filed).

## Register

Reopened by the edit: 2 (already at `reopen` since run 2.1). Closed: 0. Not every member of every
reopened entry was read in full, so under the all-or-none rule (PRESTAGE section 6) this run closes
none and writes no `reSwept`. New entries left open: 0 (recorded in `.agents/TODO.md`). Hand-edited
while open: the Bell trap `disposition` (quoted Software Versions `reverifyBy` 2027-02-08, equal to
the case) and the cluster-024 `note`.

`sibling-check.mjs` last line: "pending-state matches among the cases this lane may not open: 0".
Sibling sweep: no judge-facing change.

## Reviews

- **Plan review:** Claude Fable (`claude-fable-5-2`), high. 10 findings (2 blocking, 4 should,
  4 nit), all adopted ([REVIEW.md](REVIEW.md); quotations of proposed golden text there were
  replaced by descriptions, per the case-text rule).
- **Re-derivation reviewer:** Codex Sol tier (`gpt-6.2-sol`, resolved at launch), high. It worked
  without the lead's notes or evidence tables. It saw the case's `truth.notes` early through its
  diff filter, and says so. Every changed claim and both sentinels were confirmed. 3 findings
  (1 blocking: pair each SDK figure with its source and stop excusing v30.0.0 as the page's Mainnet
  entry; 1 should: `truth.notes` CLI-check wording and the Protocol 24 counterexample; 1 nit:
  per-release evidence URLs), all adopted by the executor ([CODEX-REVIEW.md](CODEX-REVIEW.md),
  [EXEC.md](EXEC.md)).
- **Executor:** Claude Sonnet 5.5 (`claude-sonnet-5-5`), high.
