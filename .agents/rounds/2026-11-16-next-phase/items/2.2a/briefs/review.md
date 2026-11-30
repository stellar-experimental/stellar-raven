# 2.2a plan review (Claude Fable, high)

You review the lead's plan for dated run 2.2a. Read-only except for your report file.

Worktree: /home/tyler/code/raven-wt/np-2.2a. Read, in order:

1. `AGENTS.md`.
2. `.agents/rounds/2026-11-16-next-phase/items/1.4/dated/PRESTAGE.md` (sections 1, 5 "2.2a", 6, 7).
3. `.agents/skills/golden-truth/SKILL.md`.
4. The plan: `.agents/rounds/2026-11-16-next-phase/items/2.2a/PLAN.md`.
5. The case file `eval/qa/corpus/battery/tooling-infra/q-infra-software-versions-current-protocol.json`.

Held-out rule (binding): open no other file under `eval/qa/corpus/`; never read another case's
fields from `eval/qa/cases.json` or `eval/qa/sample.json`; search only with `rg --hidden -g '!.git'`
as AGENTS.md says. You may read `eval/qa/consistency-register.json`, `eval/qa/source-sentinels.json`,
the QA lint sources under `eval/qa/` (code, not case data), and `.agents/TODO.md`.

You may re-check live facts with keyless reads (curl of the Software Versions page `.md`, Horizon
root, `gh api` release lists, `gh pr view 3189 -R stellar/stellar-docs`,
`gh issue view 3198 -R stellar/stellar-docs`). No paid or model-calling tool, no subagents.

Review the plan for:
- correctness against PRESTAGE (outcome choice, write set, register closure all-or-none, sentinel,
  reverifyBy, held-out rule in committed text);
- golden-truth: is the Rust SDK encoding honest (pin source-relative + symmetric caution, no cap, no
  finding)? Should it instead be `disputed`, capped, or carry an `improvements/` finding?
- lint risk: read the QA lint code (`eval/qa/` scripts the `eval:qa:lint` npm script runs) for
  rules this edit could trip (gospel-change, corroboration requirements, notes form, sentinel
  `caseAsOf`, trap disposition quoted-date equality, answer length);
- anything missing or wrong in the proposed answer, notes, sources or corroboration rows.

Write findings to `/home/tyler/code/raven-wt/np-2.2a/.agents/rounds/2026-11-16-next-phase/items/2.2a/REVIEW.md`:
numbered, each with severity (blocking / should / nit), the evidence (file:line or URL + quote),
and the fix. Keep it short. Then report as your task line says.
