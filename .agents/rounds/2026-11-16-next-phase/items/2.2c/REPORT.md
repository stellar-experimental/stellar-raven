# Item 2.2c: SCF current round, dated run (outcome X)

- **Outcome:** X, a dated `reverifyBy` extension with no judge-facing change.
- **Lead:** Claude Opus 5.5 (`claude-opus-5-5`), Mac lane `m1`, started by the orchestrator in
  worktree `/private/tmp/raven-worktrees/m1-2.2c`, branch `np/2.2c-scf-current-round-mac`. It ran
  under PRESTAGE.md with the Mac overrides: no subagents, no children, no timer, USD 0 API.
- **PR:** [#610](https://github.com/stellar-experimental/stellar-raven/pull/610), left open; the lead session `t4b6` squash-merges once CI is green.
- **Id edited:** `q-scf-current-round`: only `truth.reverifyBy`, from 2026-12-04 to 2026-12-11.
- **Exposure:** 0.

## Evidence

One live `probe.mjs --scf` run. The probe output stays in scratch.

| Claim | Class | URL | observedAt | Value or quote |
|---|---|---|---|---|
| Phase and "Deadline to submit" of SCF #46, #45 | A | `https://communityfund.stellar.org/awards` | 2026-12-04T19:24:28Z | #46 "Panel Review", deadline "November 9, 2026"; #45 "Ended", deadline "August 16, 2026"; #44 "Ended" |
| SCF #46 card text | A | the same page | 2026-12-04T19:24:28Z | "SCF #46 is currently in the Panel Review phase." |
| "SCF #47" listed or not | A | the same page | 2026-12-04T19:24:28Z | not listed (`scf47Present: false`) |
| SCF #46 round dates | A | the page's embedded round data | 2026-12-04T19:24:28Z | `awardSubmission` close 2026-11-09; `panelReview` 2026-11-11 to 2026-11-19; `communityVote` 2026-11-23 to 2026-12-03; notification and award distribution have no dates |
| Current round and phase (retrieval comparison only) | C | `https://stellarlight.xyz/api/rfps?status=open` | 2026-12-04T19:24:28Z | `meta.scfRound`: currentRound 46, currentPhase "Panel Review", lastConfirmedRound 45, submission window null, `verifyAt` the awards page |
| A newly pinned phase from outside the awards page | D | none | n/a | not run (see "Why outcome X") |

## Why outcome X

The awards page contradicts itself. The SCF #46 card still reads "Panel Review", but the page's
own embedded schedule closed Panel Review on 2026-11-19 and Community Vote on 2026-12-03. On
2026-12-04 the card's label does not match the published schedule. Scout mirrors the same page, so
it is a retrieval comparison and not a second class (PRESTAGE.md section 5). With no independent
second class, pinning a phase would encode one side of the contradiction. The 2.2c brief directs a
`reverifyBy`-only extension, so this run makes no judge-facing change and runs no class D sweep.

New `reverifyBy`: 2026-12-11. This is the deadline of the post-2.2c register maintenance lane
(`.agents/TODO.md`, "Close the register entries the dated runs leave open"). That lane re-probes
the page and pins the phase once the page is consistent or a second class confirms it.
**Follow-up:** no timer was scheduled (the Mac has no `schedule-followup.sh`). The orchestrator or
the owner owns the re-check by 2026-12-11.

No judge-facing field changed, so no re-derivation reviewer was needed and none ran. The SCF
sentinels were not rewritten. All three hold against the live page, and their patterns already
track the deadline, the #47 listing and #45's ended status.

## Register

- Hand edit: the SCF #46/#45/#44 trap's quoted `q-scf-current-round reverifyBy` date, from
  2026-12-04 to 2026-12-11 (it must equal the case; `lintDateContingentTraps`).
- `npm run eval:qa:register` reopened 6 entries. Under the all-or-none rule (PRESTAGE.md section 6),
  this run closed none. All 6 stay at `reopen` with no `reSwept` written.
- Left-open count in `.agents/TODO.md`: 20 to 26.

## Sibling check

Last line of `sibling-check.mjs --run 2.2c --split ~/backups/gca-2026-11-14-split-v12.json`
(split SHA-256 `6a032d09…c85f`, checked):

> pending-state matches among the cases this lane may not open: 1

No sibling was opened or edited.

## Gates (run bare)

| Gate | Result |
|---|---|
| `npm run eval:qa:compile` | exit 0; only `q-scf-current-round` changed in `cases.json` (parsed-JSON compare against `origin/main`); `sample.json` has no case change; the case's lifecycle registry hash changed |
| `npm run eval:qa:lint -- --since origin/main --stale --enforce-floors` | exit 0; 0 errors (warnings only) |
| `npm run eval:qa:register` / `-- --check` | exit 0; 6 reopened, then "up to date" |
| `npm run eval:qa:sentinels -- --ids scf-46-submission-deadline,scf-47-not-listed,scf-45-ended` | exit 0; all three `hold` |
| `npm run eval:selftest` | exit 0; all checks passed |
| `npm test` | exit 1 on the Mac under load (load average 42): 28 of 4111 failed, all `Test timed out in 5000ms`, in process-spawning suites this diff does not touch. Re-running the failed files: 874 of 876 passed. Re-running the last two: only `test/dated-launcher.test.mjs` readiness-loop cases still time out, and a different case each run. CI's `test` job decides |
| `npm run secrets:scan -- --tree` | exit 0; clean (+ gitleaks), all tracked files |
| `git diff --check` | exit 0 |

## Spend

No model-calling eval, no paid call, and no re-judge. Stored verdicts on `q-scf-current-round`
predate this change, which leaves judge-facing text unchanged. USD 0.
