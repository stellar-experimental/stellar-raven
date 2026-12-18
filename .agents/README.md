# `.agents/` — agent instructions and working state

| Path | Holds | Lifetime |
|---|---|---|
| `skills/` | Repeatable task procedures (`<name>/SKILL.md`). `.claude/skills` is a committed symlink to it. | Durable |
| `model-roster.md` | Authoritative family-to-launch-line map for repo-work tiers and the eval/test model set (paired with `AGENTS.md` review-independence and spend rules) | Durable; names families, so a family move needs no edit |
| `hooks.json` | Antigravity's `PreToolUse` hook config, which runs the case-search guard (`scripts/agent-hooks/case-search-guard.mjs`); the other CLIs' configs are `.claude/settings.json`, `.codex/hooks.json` and `.grok/hooks/case-search-guard.json` | Durable |
| `TODO.md` | The own-repo work queue and open owner decisions | Until each item is done |
| `rounds/` | `<YYYY-MM-DD>-<slug>.md` ledger per multi-lane round, plus an optional `<YYYY-MM-DD>-<slug>/` working folder for briefs, plans, and reviews | Until reconciliation (see Retention) |

Working state lives in the repository so that the next agent and CI can read it. A decision
recorded elsewhere does not exist for them.

## Where a note goes

| Note | Place |
|---|---|
| Upstream service defect | `improvements/<collection>/` ([`improvements/README.md`](../improvements/README.md)) |
| Own-repo fix, gap, follow-up, or owner decision | `TODO.md` |
| Working ledger of a round in progress | `rounds/<YYYY-MM-DD>-<slug>.md` ([`rounds/README.md`](rounds/README.md)) |
| Evidence from a dated investigation | `research/audits/` or `eval/qa/reviewed/` |
| A rule that binds future work | `AGENTS.md`, a skill, or an ADR under `research/decisions/` |

A ledger records what happened. It never sets a rule.

## Retention

- Keep one ledger while a round runs.
- At closure, move open work to `TODO.md` and durable rules to the nearest guide or ADR.
- Keep a dated ledger or raw report only while a current artifact cites it or needs it to
  interpret retained evidence. Name that artifact in the round's Outcome section. A link from
  another historical record is not such a need.
- Delete other briefs, intermediate reviews, raw outputs, and finished ledgers after
  reconciliation. Git keeps the history; do not rewrite a retained record to describe current
  tools.
- Before deleting a branch, including a merged PR branch, check that each added line or its
  successor survives in `main` or an open PR tip. Review any missing capability. Create
  and verify a Git bundle outside the repository before deletion.
- Deleted branches are archived in dated git bundles outside the repository; the item record that
  deleted them lists each ref, SHA, and bundle
  ([`rounds/2026-11-16-next-phase/items/0.3/DISPOSITION.md`](rounds/2026-11-16-next-phase/items/0.3/DISPOSITION.md),
  [`rounds/2026-12-18-maintenance-round.md`](rounds/2026-12-18-maintenance-round.md),
  retained for this index).
