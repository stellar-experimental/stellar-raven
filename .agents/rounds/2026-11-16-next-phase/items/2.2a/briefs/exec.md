# 2.2a executor brief (Claude Sonnet, high)

Carry out the reconciled plan for dated run 2.2a. Worktree `/home/tyler/code/raven-wt/np-2.2a`,
branch `np/2.2a-software-versions` (already checked out; `npm ci` is done).

Read first: `AGENTS.md`; `.agents/skills/golden-truth/SKILL.md`;
`.agents/rounds/2026-11-16-next-phase/items/1.4/dated/PRESTAGE.md` sections 1, 5 ("2.2a"), 6, 7;
then the plan `.agents/rounds/2026-11-16-next-phase/items/2.2a/PLAN.md` (steps 1-5) and the review
`REVIEW.md` next to it. The plan, as reconciled, is the spec. Use its exact answer and notes text.

## Held-out rule (binding)

- Open only `eval/qa/corpus/battery/tooling-infra/q-infra-software-versions-current-protocol.json`
  and, for the sibling sweep (plan step 4), the ids in
  `/tmp/claude-1000/-home-tyler-code-raven-wt-np-2-2a/c6e8363e-2326-458b-8d99-750815739d88/scratchpad/sibling.txt`
  (never copy, print into a committed file, or name that list; name no case in committed text beyond
  `q-infra-software-versions-current-protocol` and the dated cases already named in PRESTAGE).
- Never read another case's fields from `eval/qa/cases.json` or `eval/qa/sample.json`. Compare
  parsed JSON only by id sets and by which ids differ (print ids that differ, never their content).
- Search with `rg --hidden -g '!.git'` only.
- Run gates bare, never piped. If any gate output shows text of a case you may not open, do not
  use it: append the id to `~/.local/state/raven-dated/2.2a-EXPOSURE.txt` (mkdir -p), never commit
  it, and write "exposure: 1" in EXEC.md.

## Work

1. Plan steps 1-3 and 5 (case, two sentinels, register hand-edits, TODO). Live facts are in the
   plan's State section; re-read the page `.md` and the rs-soroban-sdk v30.0.0 release notes
   (`gh release view v30.0.0 -R stellar/rs-soroban-sdk`) for exact quotes, and the Horizon root for a
   fresh observation. Keyless reads only; no paid or model-calling tool, no subagents.
   Before writing the second sentinel, check its pattern holds against the live page with
   `npm run eval:qa:sentinels -- --ids software-versions-protocol-30-mainnet,software-versions-p30-mainnet-rust-sdk`.
2. `npm run eval:qa:compile`, then `npm run eval:qa:register`. Do not run `--review` (close none).
3. Sibling sweep (plan step 4): record in EXEC.md only "siblings swept: n, judge-facing changes: 0"
   plus the reason form, no ids. If a sibling contradicts the new set, stop and write it to EXEC.md
   for the lead instead of editing.
4. Gates (PLAN.md "Gates"), each bare, one-line summary each in EXEC.md. Plus: parsed `cases.json`
   before (`git show origin/main:eval/qa/cases.json`) vs after: only the one id differs.
5. Do not touch the round ledger or REPORT.md (the lead does those).
6. Commit on the branch with the normal hooks (never `--no-verify`); `npm run secrets:scan -- --tree`
   first. Message ends with `Co-Authored-By: <your exact model name> <noreply@anthropic.com>`.
   Do not push.
7. Write `.agents/rounds/2026-11-16-next-phase/items/2.2a/EXEC.md`: what you did, gate summaries,
   deviations, exposure count. Commit it too. Then report as your task line says.

Later the lead may send you a re-derivation reviewer's findings file to reconcile: adopt or decline
each with a reason in EXEC.md, re-run affected gates, and commit.
