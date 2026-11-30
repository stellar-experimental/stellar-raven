# 2.2a re-derivation review (Codex, Sol tier, high)

You independently re-derive the changed claims of one golden QA case from live sources. Worktree
`/home/tyler/code/raven-wt/np-2.2a`. Read `AGENTS.md` (held-out and search rules) and
`.agents/skills/golden-truth/SKILL.md` sections 2-5. Do not read anything under
`.agents/rounds/` other than this brief (no plan, review, PRESTAGE or evidence tables).

## What changed

Run `git diff origin/main -- eval/qa/corpus/battery/tooling-infra/q-infra-software-versions-current-protocol.json eval/qa/source-sentinels.json eval/qa/consistency-register.json`.
Open no other file under `eval/qa/corpus/`; never read other cases from `eval/qa/cases.json` or
`eval/qa/sample.json`; search only with `rg --hidden -g '!.git'`.

## Method

1. First list every claim in the changed judge-facing text (`golden.answer`, `golden.notes`,
   `golden.avoid`), the two new source sentinels' patterns, and the register `disposition` /
   cluster `note` sentences that changed. Do not read `truth.sources`, `truth.corroboration` or
   `truth.notes` until step 3.
2. Re-derive each claim from live, keyless sources of your own choosing, at least two independent
   classes for each version or date (A official docs and sites, B repos and releases, C live service
   APIs, F ledger reads on Horizon or RPC). Record URL, observedAt (UTC) and exact quote. Check the
   sentinel patterns against the live page with `npm run eval:qa:sentinels -- --ids <ids>`.
   Keyless reads only (curl, `gh api`, `gh release view`, `gh pr view`, `gh issue view`): no paid or
   metered tool, no model-calling eval.
3. Then read the case's `truth` block and compare: any claim the evidence does not support, any
   stale or wrong quote, date or version, any grading caution that would penalize a correct answer
   or pass a wrong one.

## Output

Write `/home/tyler/code/raven-wt/np-2.2a/tmp/2.2a-REDERIVE.md`: a claim table (claim, verdict
confirmed / wrong / unsupported, evidence), then numbered findings with severity (blocking / should
/ nit) and fix. Record your model ID and effort at the top. Do not edit any other file. When done,
run `hc send t2px '/home/tyler/code/raven-wt/np-2.2a/tmp/2.2a-REDERIVE.md'`.
