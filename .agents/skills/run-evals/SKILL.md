---
name: run-evals
description: Plan and run scoped evaluations, check routing gates, compare answer quality or client models, review stored verdicts, or close an eval round.
---
# Run Evals

See [eval/EVALS.md](../../../eval/EVALS.md) and [eval/qa/README.md](../../../eval/qa/README.md) for billing exceptions and comparability rules.

## Workflow
1. **Scope first:** state the decision, smallest run that can change it, cost/cap, and stop rule before spending. Reuse compatible stored artifacts before collecting new runs.
2. **Free checks before paid runs:** verify offline routing gate (`npm run eval:routing -- --gate`), `npm run eval:selftest`, and `npm run eval:qa:lint -- --stale --enforce-floors`.
3. **Paid runs:** reuse the clean `npm run dev:eval` server, pass explicit identity pins and one `--max-budget-usd`, and record resolved model IDs beside cost per answer. Never merge denominators across models or surfaces.
4. **Triage & act:** inspect transcripts before changing code or prompts. Check upstream source defects (`improvements/`) and golden errors (`golden-truth`) before tuning Raven. Reject any wording change that lifts one slice while adding wrong answers on controls.
5. **Close:** record verdict, cost, and open follow-ups in the round ledger. For new-source A/Bs, read [references/source-addition.md](references/source-addition.md).
