# Quarterly corpus mass review — 2026-11-30

## Scope

- **Decision.** The owner decided on 2026-11-30 to open the quarterly corpus mass review on its
  actual start date instead of moving the `2026-08-29` cadence anchor. The anchor's quarter came
  due on 2026-11-29 with no queued active case, so the quarter trigger fired alone
  ([ADR-0008](../../research/decisions/0008-human-review-eval-and-playground-policy.md),
  [`eval/qa/README.md`](../../eval/qa/README.md#case-schema-and-golden-lifecycle)).
- **Frozen identity.** [`lifecycle-policy.json`](../../eval/qa/corpus/lifecycle-policy.json) binds
  the review to this record:

  | field | value |
  |---|---|
  | source commit | `eb71eb66dd72f7d2c345ed23b3e83bdfa73525ad` |
  | `cadenceAnchorOn` | `2026-08-29` (unchanged) |
  | `startedOn` | `2026-11-30` |
  | frozen active IDs | 253 (the whole battery, tool lane included; 0 quarantined, 0 proposed, 292 retired) |
  | `frozenActiveIdsSha256` | `7d4b1ba00930867a6795764762d78bca0f719c8ee077c89fc90defa31660460a` |
  | `rules` | `qa-mass-review-rules-v1` |
  | `rulesSha256` | `168d077a2d748c4356dc216c6b4438fe830719e1d6dc0551498838d036cd73a1` |

- **In scope.** A corpus-health review of the 253 frozen active cases, by case ID.
- **Review rules.**
  - Reviewers stay blind to desired score movement. Score direction never decides a disposition.
  - Every disposition (keep, correct, queue, quarantine, retire) carries evidence and follows the
    [golden-truth workflow](../skills/golden-truth/SKILL.md), including its independent review.
  - The review needs no paid baseline. ADR-0008's pre-spend review still applies to a new paid
    baseline when sample membership changes or at least five percent of active cases change.
  - A corpus-health report closes the round. It stays separate from system-performance reports.
  - The held-out split rules in [`eval/qa/README.md`](../../eval/qa/README.md#held-out-split) are
    unchanged. A review lane's brief says how it meets them before any case is opened.
  - This ledger holds case IDs, counts, and dispositions only, with no judge-facing text and no
    split membership.
- **Work that continues.** Dated truth-maintenance runs `2.2a` (#580), `2.2b`, and `2.2c`, and
  other edits to existing cases, proceed during the review. Active ID membership stays frozen:
  lint recomputes the active-ID digest on every run, so an activation, quarantine, or retirement
  fails the `mass-review` lane until a reviewed change reconciles it with the frozen population
  and records the reconciliation here.
- **Out of scope.** Product code, catalog, prompts, rubric, judge pack, gate thresholds, and
  system-quality measurement.
- **Spend and stop rule.** Opening the review cost USD 0 and made no model call. Review lanes are
  not planned yet; the lead records their instrument, expected time and cost, where they run, and
  the stop rule here before starting one.

## Lanes

| lane | agent (model, effort) | terminal | write set | status |
|---|---|---|---|---|
| open the review | Claude Fable 5.2 (`claude-fable-5-2`, high) — selected for policy-record and ledger prose (`AGENTS.md` routing table), distinct from Gemini Neon orchestrator and Codex reviewer | `t2qc` | `eval/qa/corpus/lifecycle-policy.json`, this ledger, `test/qa-corpus-lint.test.mjs` | complete |
| independent review | Codex frontier (`gpt-6.2-astra`, high) — selected for policy-digest and test-isolation verification, distinct from Claude Fable author and Gemini Neon orchestrator | `t2qd` | read-only review; 2 wording findings reconciled | complete |

## Ledger

### 2026-11-30 — open the review

- **Trigger check.** `massReviewStatus(loadCases("eval/qa/corpus/battery"), policy, "2026-11-30")`
  at `eb71eb66` returned `activeCount: 253`, `queuedActiveCount: 0`, `shareThresholdCount: 13`,
  `cadenceDueOn: "2026-11-29"`, and triggers `count: false`, `share: false`, `quarter: true`.
  `lifecyclePolicyProblems` returned `mass review is required by quarter`. Verdict: the review is
  due, and `npm run eval:qa:lint` fails on `main` from 2026-11-29 until the policy opens it.
- **Digests.** Computed at `eb71eb66` with the helper the validator uses
  ([`lifecycle.mjs`](../../eval/qa/lifecycle.mjs)): `contentSha256` over the sorted IDs of
  battery cases whose lifecycle state is `active`, and the exported `MASS_REVIEW_RULES_SHA256`.
  The script printed only counts and digests. The same digest came from the 253 `active` entries
  of the generated [`lifecycle-registry.json`](../../eval/qa/lifecycle-registry.json). Verdict:
  the values in the table above match what the validator expects.
- **Policy change.** Set `state: "in-review"`, `startedOn`, `ledger`, `frozenActiveIdsSha256`, and
  `rulesSha256`; left `cadenceAnchorOn` at `2026-08-29`. No case file, generated corpus output, or
  register entry changed.
- **Test clock.** The synthetic gospel-base fixture in `test/qa-corpus-lint.test.mjs` writes a
  temp repository whose policy has the `2026-08-29` anchor and `state: "none"`, then ran the lint
  CLI on the wall clock. From 2026-11-29 that run reported the quarter trigger, so its new-ref
  case exited 1 instead of 0. The fixture now passes `--today 2026-08-30`. The production CLI
  keeps the wall clock. No other test in that file or in `test/qa-lifecycle.test.mjs` runs a
  dated policy check without an explicit date.
- **Reproduction.** The unpinned fixture test, run from a temporary copy of the `eb71eb66` test
  file on 2026-11-30, failed at `expect(newRef.status).toBe(0)` with status 1. The pinned test
  passes.
- **Gates** (each run bare in the worktree on 2026-11-30, with the changes above applied; all
  exited 0):

  | command | result |
  |---|---|
  | `npm run typecheck` | no errors |
  | `npm test` | 175 files passed, 5 skipped; 4197 tests passed, 3 expected fail, 5 skipped |
  | `npm run build` | dry-run bundle built |
  | `npm run eval:qa:lint -- --stale --enforce-floors` | `0 error(s), 99 warning(s)` |
  | `npm run eval:qa:register -- --check` | `up to date` |
  | `npm run eval:selftest` | `all checks passed` |
  | `npm run secrets:scan -- --tree` | `clean — scanned all tracked files` |

## Outcome

Open. The review started on 2026-11-30 and no case has been reviewed.

To close: write the corpus-health report, record aggregate dispositions for cases outside an
applicable exception in [`eval/qa/README.md`](../../eval/qa/README.md#held-out-split) (recording
individual case IDs and evidence only where the split policy permits), and return
`massReview.state` to `none` with a new `cadenceAnchorOn` (the old anchor would fire the
quarter trigger again on the next lint run). The owner sets that anchor date.
