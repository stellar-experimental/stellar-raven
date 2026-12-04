---
name: retrieval-system-audit
description: Audit and improve stellar-raven-codemode retrieval across exposed operations and skills using live probes and measured A/B evidence.
---
# Retrieval System Audit

Respect [AGENTS.md](../../../AGENTS.md) boundaries (manifest exposure, exact IDs, distinct envelopes, secrets host-side, no per-question tuning).

## Audit loop
1. Define scope and baseline against clean regenerated artifacts.
2. Probe exposed operations and skills live for shape drift, missing caveats, or silent truncation.
3. Separate upstream service defects (`improvements/`), golden defects (`golden-truth`), and Raven retrieval/description gaps.
4. Propose general mechanisms only; verify with offline routing gates and paired A/B evidence per [references/evidence-contract.md](references/evidence-contract.md) before landing.
