# Evaluation Policy

`eval/gates.json`, `package.json`, and the runner scripts own thresholds, flags, and schemas.

## Evaluation rules
1. Keep one headline measure (QA battery) and three offline routing gates (legacy, skills, holdout); all other instruments stay diagnostic.
2. Keep every instrument denominator separate; compare only matched IDs, case content, judge contracts, and resolved model IDs. A resolved answering or judge model change starts a new baseline (run the paid 7-case judge self-test before a new judge baseline).
3. Fix general mechanisms; never tune on individual questions or alter failed holdout labels.
4. Use behavioral goldens for volatile facts and the `golden-truth` workflow for expected-answer edits.
5. Never edit generated eval outputs by hand. Route confirmed upstream defects to `improvements/` and Raven bugs to `.agents/TODO.md`.

## Model-call billing
Run evals, judging, and testing on subscription CLIs as `hc` children (no AI Gateway judging; unset provider API keys and verify subscription auth before paid runs). `test/model-call-billing.test.mjs` enforces the code allowlist. Only two API-billed AI Gateway exceptions exist (both require an explicit `--max-budget-usd` cap):
- **E1** (`scripts/run-playground-semantic-eval.mjs`): Playground product questions through local `/playground/chat`, judged by subscription Claude Code.
- **E2** (`scripts/run-demo-model-gauntlet.mjs`): 8-case Playground SSE transport & tool-loop smoke test.
  Unlike the semantic eval, which reuses a running server, the gauntlet starts and stops
  Wrangler for each model and reasoning configuration to set its overrides. Reserve Wrangler
  exclusively. Each configuration takes the next port starting at `--port-base`, with its
  inspector 1,000 ports higher. Without a budget cap the gauntlet prints the plan and
  exits with an error before starting a server.
