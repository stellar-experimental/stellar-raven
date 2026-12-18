# QA Battery Policy

`eval/qa/run-qa.mjs`, `eval/qa/judge.mjs`, `eval/qa/lint-corpus.mjs`, `eval/qa/lifecycle.mjs`,
`eval/qa/paired-verdict.mjs`, and `scripts/agent-hooks/case-search-guard.mjs` own CLI flags,
rubric/pack mechanics, schemas, and hook enforcement.

## Held-out split
- Never record a case's tuning/held-out/reserve assignment in ledgers or `.agents/TODO.md`. Any held-out or reserve case seen by a non-maintenance session moves permanently to tuning via `eval/qa/split-amend.mjs`.

### Maintenance exception

- An assigned golden-maintenance lane may open/edit a named case without moving it ONLY when triggered by a world fact (`reverifyBy`, sentinel drift, primary-source change, or reopened register entry), without reading any Raven answer/transcript/verdict or changing product/eval code, and without quoting judge-facing text outside the corpus/register.
- Prefix commands with `CASE_TEXT=maintenance` only inside an authorized golden-maintenance lane.

### Searching without reading case text
Use `rg --hidden -g '!.git' <pattern> [path]`. Where `rg` is unavailable, use `git grep` with every protected path excluded:

```sh
git grep <pattern> -- . ':!eval/qa' ':!eval/corpus' ':!eval/holdout-cases.json' \
  ':!eval/protocol-history-blind-cases.json' ':!eval/protocol-history-blind-cases-v2.json' \
  ':!.agents/rounds/2026-11-02-golden-audit' ':!.agents/rounds/2026-11-14-golden-coverage-audit'
```

## Grading & comparability
- Compare artifacts only when case snapshot, resolved models, rubric, evidence pack, and stability register match.
- For traps, a bare refusal is insufficient when the golden requires warnings, alternatives, or clarifications. A dated, source-scoped list does not fire a permanence/exhaustiveness avoid clause unless it overclaims permanence or completeness.
- Stop paired runs after an initial `PASS` or `FAIL`; allow at most one full repeat on statistical `INDETERMINATE`.
