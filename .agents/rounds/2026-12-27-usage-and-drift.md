# Usage alert and Lumenloop drift — 2026-12-27

## Scope

Check the Dec 27 reminder, Raven issues and PRs, and upstream fixes. The owner approved a
reviewed PR, merge, deploy and closure after verification. No upstream posts or paid evals.
The lead used the 514-row offline comparison to reject any routing change. All times below are UTC.

## Ledger

### Usage archive — cleared

`gh run list --workflow usage-health.yml --event schedule --limit 40` showed 26 consecutive
passes through Dec 28 at 01:26. Checked the three boundary logs with `gh run view ID --log`.
The [last failure](https://github.com/stellar-experimental/stellar-raven/actions/runs/52024754897)
at 23:26 on Dec 26 flagged failed invocations. The
[first pass](https://github.com/stellar-experimental/stellar-raven/actions/runs/52033170419)
at 00:43 on Dec 27 and the
[latest checked pass](https://github.com/stellar-experimental/stellar-raven/actions/runs/52202227967)
both confirmed a recent canary and no collection gaps over 24 hours. The check ran in both.
This matches the [prior diagnosis](2026-12-26-drift-telemetry-and-registration.md).
Keep the memory monitor in place. No new failure triggered investigation.

### Upstream findings — no retirement

- On Dec 28 at 01:47, GitHub GraphQL returned state and update time for 60 distinct issue
  and PR links in the 47 active findings' frontmatter. No new completion since the Dec 26 review.
  Protocol PR 2059 is mergeable and still awaits review. No new substantive review to answer.
  `npm run improvements:probes` reproduced all nine configured active probes.
  `npm run improvements:index` and `npm run improvements:lint` left the index unchanged and passed.
- `cs-014` has a merged fix but `npm view @cloudflare/codemode version` still reports 0.5.11,
  the release that failed on Dec 26. Keep the wrapper.
- Mintlify Discovery POST search, pageSize 50, Dec 28 at 01:48. For `sd-114` the Stellar
  Transaction page ranked 35/46 for the primary query and first for the symbol control.
  For `sd-112` the long query missed SEP-7 in 40 results and the short control ranked it second.
  For `sd-059` the identifier missed the result-code page in 40 results. PR 3336 remains open.
  The search defects persist despite the deployed content change for `sd-114`.
- The GitHub check does not establish live behavior for findings without probes. Previously
  declined findings remain declined.

### Horizon monitor — pass

`GET https://stellarlight.xyz/api/repos/explain` with the queue's question for
`stellar/stellar-horizon` returned `MaxSupportedProtocolVersion = 30`,
`generatedAt` 2026-12-28T01:49:28.529Z, `answerSource` `stellarlight-code-scan`.
Verified value 30 in [internal/ingest/main.go at scannedRef](https://github.com/stellar/stellar-horizon/blob/21c946cd565710f45a1f4bf513df8e25d6e5e3ef/internal/ingest/main.go#L38).

### Lumenloop — Refs #742

- From `9f4a9133`, ran `node scripts/refresh-inventory.mjs --service lumenloop`,
  `node scripts/build-catalog.mjs`, `npm run family-text:build` and `npm run spec:build`.
  `node scripts/diff-inventory.mjs` returned 0 for surface and 1 for text and deep.
  Funding descriptions no longer attribute missing amounts to name-only links.
  The Dec 28 refresh also removed the claims field under activity areas in an excluded read.
  No input, spend policy or operation exposure changed. All 161 entries remain.
- Corrected Raven's own stale funding note. The first `npm run eval:routing -- --gate` flagged
  the manifest hash. Rejected drafts that moved routing rows. Compared every row of the
  accepted Dec 26 trace to `routing-2026-12-28T01-49-44-196Z.json` by deep equality.
  No changes across legacy, skills, holdout, extended or protocol history. Only the fingerprint,
  date, trace and evidence note need updating in `eval/gates.json`.

### Additional checks — Dec 28 at 01:52

- `gh pr view 2752 -R stellar/stellar-docs` still shows a draft with conflicts.
  No newer merged Docs PR appeared since the Dec 26 review. The latest Golden source sentinels
  and Dependency audit runs passed (52074518837 and 52070461613).
- Public GETs reproduced both privately forwarded reports. For `sd-077`, the funding index
  still requires a live product and the marketing-grants page data still includes projects
  preparing to launch. For `sd-111`, stellar.org search still returns four unnamed audit records.
  The setup page still lists Rust 1.91.0 for `sd-115`.

### Verification

The first typecheck found stale ignored bindings. After `npm run typegen` as in CI,
`npm run typecheck`, `npm test` (4,225), `npm run build` and `npm run test:smoke` (187)
passed. `npm run eval:routing -- --gate`, `npm run eval:selftest`,
`npm run eval:qa:lint -- --stale --enforce-floors` (101 warnings, zero errors),
`npm run docs:lint` and `npm run secrets:scan -- --tree` passed.

## Outcome

- Lead (Codex) and independent reviewer (Claude Opus 5.6, `claude-opus-5-6`, high, Rex
  `raven-review`, chosen for a different model family) accepted the model-facing correction
  on manifest `dacaf125432e`. No applicable eval hold. No Playground or helper change in
  this upstream refresh. The planned helper retirement remains a separate product change.
- Review requested evidence for the name-match warning. Anonymous GET
  `/v1/tools/funding_search` with query `LOBSTR` returned “LOBSTR wallet” with no credited
  projects. Query `Blend` returned “Integration of Blend Protocol into Syklo” with only Syklo
  in `projects`. The lead reproduced both at 01:53. The warning concerns title matches.
  The schema identifies `projects` as the credit field, which addresses the reviewer's
  ambiguity concern. Kept the reviewed wording.
- The reviewer also flagged wording selection against routing results. This comparison
  used aggregate change counts across lanes to preserve behavior, including one discarded
  draft with only a holdout score or order change. It establishes stability on these rows
  and gives no independent estimate of a quality gain. No case text informed the wording.
- The archive reminder is complete. The Horizon monitor in `.agents/TODO.md` retains
  this receipt. Refs #742 pending merge, deploy and verification on the production Worker.
