---
name: truth-maintenance
description: Coordinate a multi-lane truth-maintenance pass across live drift, stale goldens, sentinels, and upstream improvements follow-up.
---
# Truth Maintenance

1. Open one round ledger under `.agents/rounds/` per `.agents/README.md` and partition disjoint lanes (live drift, stale/sentinel goldens, improvements follow-up).
2. Check upcoming `reverifyBy` expirations and `golden-sentinels` drifts; route each golden change through `golden-truth` under the maintenance exception in [eval/qa/README.md](../../../eval/qa/README.md#maintenance-exception). For a dated extension without re-verification (e.g. self-contradictory upstream), record the root cause for reviewer check.
3. Re-verify upstream issues live via `improvements-pipeline` before closing; never treat upstream issue state as truth.
4. Reconcile all lanes, run required CI gates, move durable work to `.agents/TODO.md`, and close the round ledger.
