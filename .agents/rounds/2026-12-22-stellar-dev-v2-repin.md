# stellar-dev v2.0.0 re-pin — 2026-12-22

## Scope
Re-pin `stellar-dev` to upstream v2.0.0 ([stellar-dev-skill#215](https://github.com/stellar/stellar-dev-skill/pull/215)).
Every skill id becomes `skills.stellar-dev.stellar-<name>`, and `stellar-post-quantum` is new.
Decision: keep routing neutral under the rename. Stop rule: every gated routing lane at its
accepted totals. Offline only, no paid runs.

## Lanes

| Lane | Model / Effort | Scope | Status |
|---|---|---|---|
| Author | Claude Opus 5.5 (`claude-opus-5-5`) | Re-pin, id rename, search changes, gate re-baseline, verification | Complete |
| Independent review | Claude Sonnet 5.5 (`claude-sonnet-5-5`, read-only) | PR diff, without protected case text | No blocker, 3 nits (fixed) |
| Second look | Claude Fable 5.2 (`claude-fable-5-2`) | Code diff, skill body diff, id suggestions | 1 finding (fixed) |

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
- Second look: a bare `stellar-assets` got no "Did you mean" suggestion, because the suggestion
  compared `routingName` values and that function strips the prefix only from `skills.*` ids.
  `nearestSkillId` now strips `stellar-` on both sides. A test covers `stellar-assets` and `assets`.
- Second look, skill body diff: outside `stellar-post-quantum` the only removed words are the 8 old
  skill names. The three pinned post-quantum files equal the files merged upstream in #212, apart
  from 7 renamed lines in `SKILL.md`.
- All baseline and CI gates pass locally.

## Outcome
`eval/gates.json` re-baselined: only the catalog sha moves. Independent cross-model review of the
diff: no blocker; its three nits are fixed. No human has read the skill body diff yet; PIN-REVIEW.md
says so. Remaining risk: the one extended-lane top-1 loss.
