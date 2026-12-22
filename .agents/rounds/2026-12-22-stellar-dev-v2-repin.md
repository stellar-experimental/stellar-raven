# stellar-dev v2.0.0 re-pin — 2026-12-22

## Scope
Re-pin `stellar-dev` to upstream v2.0.0 ([stellar-dev-skill#215](https://github.com/stellar/stellar-dev-skill/pull/215)).
Every skill id becomes `skills.stellar-dev.stellar-<name>`, and `stellar-post-quantum` is new.
Decision: keep routing neutral under the rename. Stop rule: every gated routing lane at its
accepted totals. Offline only, no paid runs.

## Ledger
- `./ecosystem-skills/update.sh` pins `19f29c34d61f` (`sel:7e53661075e1`). 24 renamed files print as
  REMOVED and NEW, 3 post-quantum files are new. No scrub block.
- First `npm run eval:routing -- --gate`: legacy top-1 237 -> 219, top-3 293 -> 285, top-5 322 -> 315,
  holdout top-1 7 -> 6. Cause: the scored and admitted skill name now starts with `stellar`, a token
  in nearly every query (`skill-search-admission.ts` admits on any name token of 6+ letters).
- Added `routingName` (drops the `stellar-` prefix for scoring, admission and id suggestions):
  legacy top-1 232. Per-case diff against main: the 14 remaining legacy losses all put
  `stellar-post-quantum` into the top 5 or top 1.
- Added a host discovery description for `stellar-post-quantum` in `scripts/description-notes.mjs`:
  every gated lane back at its accepted totals.
- Per case against main: 0 grade changes in the legacy (338), skills (12) and holdout (30) lanes;
  327 of 338 legacy top-5 lists identical after id normalization. One extended-lane case loses top-1
  to `stellar-post-quantum`.
- QA corpus: ID-only rename, checked by undoing it byte for byte (no case text read). The 10
  register entries that the hash change reopened were cleared with that reason.
- All baseline and CI gates pass locally.

## Outcome
`eval/gates.json` re-baselined: only the catalog sha moves. Independent cross-model review of the
diff: no blocker; its three nits are fixed. Remaining risk: the one extended-lane top-1 loss.
