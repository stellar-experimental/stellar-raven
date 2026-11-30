# Partner-doc retrieval diagnostic

Compares literal required facts in Raven results against allowlisted public partner docs (source coverage only—not answer quality or adapter approval).

## Run

Reuse the running local Raven server and substitute its bound URL (omitting `--raven-url` scores candidate docs only and marks the gate `inconclusive`):

```sh
npm run eval:partner-docs -- --raven-url http://localhost:8787/mcp
```

[cases.json](cases.json) defines questions, baseline sources (Stellar Docs ops, `scout.searchResearch`, and allowlisted pinned SDF skill reads executed separately per source and union-scored unclipped), candidate URLs, and literal fact groups (`cases.schema.json` documents the fields; `validateSuite` in `scripts/eval-partner-docs.mjs` enforces the runtime checks).

A skill source is an exact `skills.stellar-dev.*` skill or section id from `SKILL_READ_IDS`, read with `codemode.skill.read`. The OpenZeppelin suite, smart-account, and RWA cases compose one with Docs, because the pinned SDF skills are a primary source for those topics (`eval/plan/coverage-rules.json`, `openzeppelin`). A baseline without them overstates the candidate's advantage.

## Baseline scoring

Each baseline source runs in its own `execute` call and evaluates `matchFacts` inside the sandbox over the full unclipped source payload (`data` for `{ ok: true, data }` envelopes; empty string for routine `soft-empty` envelopes; non-soft-empty `{ ok: false }` envelopes count as baseline errors). Keeping scoring in-sandbox preserves the Worker's `EXECUTE_MODEL_BOUNDARY_MAX_TOKENS` limit unchanged while preventing silent 24k truncation from dropping later sources or large skill/docs payloads.

Host-appended footers (`--- SOURCE BASIS ---`, `--- SOURCE METADATA ---`, `--- CANDIDATE EVIDENCE ---`, `CORROBORATION_GUARD`, `--- EVIDENCE CHECKPOINT ---`, etc.) are stripped by `stripHostFooters` before parsing or scoring host-returned text so policy prose (such as `"its post-mortem"` in `CORROBORATION_GUARD`) cannot trigger spurious fact matches. Each row records per-source `rawChars` and `exceeds24k` in `baseline.sources`, and the summary reports `baselineSourcesExceeding24k`, so clipping pressure stays visible. Matched facts are unioned across all sources in the case's `baseline` array; any source error marks the case `score: null` and the retrieval gate `inconclusive`.

## Fetch boundaries

Read-only GETs to allowlisted candidate URLs only: Alchemy `https://www.alchemy.com/docs/**/*.md` or admitted `llms.txt`; OpenZeppelin MDX under `OpenZeppelin/docs` Stellar/Relayer roots (committed cases use pinned commits; each result records the resolved commit and body SHA-256). Validates redirects, content types, UTF-8, and a 256 KiB cap; never connects to partner MCPs or APIs. Missing/failed baselines make the gate `inconclusive` without shrinking the denominator.

## Case cohorts and scoring

- `page-derived` questions come from the candidate page; `paraphrase`, `negative`, and `conflict` require provenance of an independent need (counted, not verified by the gate).
- Because all cohorts match literal phrases from candidate pages, high candidate recall does not prove generalization or answer quality (`distinctFactGroups` separates shared evidence from `totalFacts`).
- In `alchemy-stellar-balances`, `data envelope` / `results under a data envelope` came from a sibling page ([dated review](https://github.com/stellar-experimental/stellar-raven/blob/6dd9439461a286f5ca5f87722fb60f238c610d3d/eval/partner-docs/README.md#the-one-miss-is-a-case-authoring-defect-not-a-source-gap))—treat a miss as an authoring limit, not a source gap.
- Absence claims require naming checked sources and method (rendered-HTML text search alone never proves source absence); conflict cases test retrievability only.

## Gate and interpretation

Retrieval gate requires all of: every baseline scored with zero baseline errors, candidate recall ≥ baseline + 20 pp, ≥ 3 cases improved with 0 regressions, zero candidate fetch errors, and ≥ 4 independent cases. Use a fresh paired run after source or case changes and compare declared source sets and result hashes before interpreting differences.

The harness always emits `headlineQaGate: not-run` and `shipDecision: do-not-ship-runtime-adapter`; [partner-doc-source-onboarding.md](../../research/partner-doc-source-onboarding.md) defines the remaining QA, resilience, drift, and security gates.
