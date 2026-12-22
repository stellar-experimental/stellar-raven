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
| Adjudication | Claude Opus 5.6 (`claude-opus-5-6`, read-only, independent of the PR) | Routing rerun, protected-file ID check, full read of the post-quantum files, final diff | No blocker; 3 conditions (met below) |
| Integration | Claude Fable 5.2 (`claude-fable-5-2`, round lead, separate session) | Merge of `main` after PR `#710`, regeneration, gate re-baseline | Complete |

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

## Integration onto `main` (2026-12-22)
- PR `#710` landed first (`31debec1`): pin `514f18d04a01` with the TroqPay listing, the Lumenloop
  refresh and legacy top-1 236. This branch merged `main` and regenerated `catalog/manifest.json`
  and `specs/super-spec.json` with the package scripts. `INDEX.md` and `MANIFEST.json` keep this
  branch's `19f29c34d61f` pin. `PIN-REVIEW.md` keeps both entries.
- Manifest 148 -> 161 entries (`dc20061faf9d`). Routing against `31debec1` after id normalization:
  legacy 236/293/322 with card@5 123, skills 8/12/12 and holdout 7/15/16 with 12 passed are all
  unchanged, with 0 grade changes. Extended top-1 moves 99 -> 98 (the one loss recorded above). 11
  legacy rows, 1 holdout row and 2 protocol-history rows gain the post-quantum skill in the top
  five without a grade change. These totals equal the adjudicator's forecast.
- Adjudicator conditions. (1) Human read: no person read the diff, and the owner accepted model
  reviews for this pin. The option the owner chose included rewording the `PIN-REVIEW.md` sentence
  that said a human read each diff. Its preamble now requires one complete read by an independent
  reviewer, person or model, and the owner's acceptance when no person reads a diff that adds a
  skill or a source. The adjudicator blocked the lead's first wording of that rule and wrote the
  text now used. (2) The owner accepted the
  scripted ID edits to protected files and the 10 register stamps. (3) The pin entry now names
  `514f18d04a01` as the previous pin and no longer counts the upstream merge as independent review.
- Integration check of the skill bodies: with the prefix normalized, the 24 renamed files differ
  from `514f18d04a01` only by three pointer lines to post-quantum and by renamed link texts. A scan
  of the 624 post-quantum lines found no instruction-like phrases or credential requests.

## Outcome
`eval/gates.json` re-baselined: only the catalog sha moves. Independent cross-model review of the
diff: no blocker; its three nits are fixed. No person read the skill body diff; the owner accepted
model reviews for this pin on 2026-12-22. Remaining risks: the one extended-lane top-1 loss, and
the post-quantum code samples, which no reviewer ran. Old skill IDs stop resolving at deploy with
no alias; `nearestSkillId` suggests the new ID.

## After the merge
Merged as `d141b302` and deployed as Worker version `d81424d7` on 2026-12-22. Live:
`skills.stellar-dev.stellar-post-quantum` and `skills.stellar-dev.stellar-standards` read from the
`19f29c34d61f` pin, `skills.stellar-dev.standards` returns an error with the "Did you mean"
suggestion, a post-quantum search ranks the new skill first, and the 18:07 UTC canary checked 27
files with `ok: true`. Drift issue `#708` is closed.
