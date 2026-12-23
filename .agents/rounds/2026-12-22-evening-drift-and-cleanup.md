# Evening drift, dependency alert and cleanup — 2026-12-22

## Scope
The owner asked the lead to fix the open Dependabot alert, finish every remaining item that is
clear and able, document the rest, and leave the repository clean locally and on GitHub. In scope:
the drift issues a manual `refresh.yml` run opened (`#718`–`#720`), the `hono` alert, the queued
check of `q-ti-scaffold-stellar`, a sweep of earlier sessions for loose ends, and branch, worktree
and temporary-file cleanup. Out of scope: every held, monitored or trigger-gated item in
`.agents/TODO.md`, the owner decisions, and the Dec 26 and Dec 27 follow-ups. No paid or
model-calling runs.

## Lanes

| Lane | Model / Effort | Scope | Status |
|---|---|---|---|
| Author and lead | Claude Fable 5.2 (`claude-fable-5-2`) | Drift absorb, gate re-baseline, `hono` bump, records, cleanup | Complete |
| Independent review | Claude Opus 5.6 (`claude-opus-5-6`, read-only) | Each PR diff with its own checks | See each entry |
| Session sweep | Claude Fable 5.2 (read-only agent) | 95 project transcripts, TODO, local leftovers | Complete |
| Golden maintenance | Claude Fable 5.2 (isolated worktree, `golden-truth` skill) | `q-ti-scaffold-stellar`, then the four members of `cluster-095` | See entry |
| Golden review | Claude Opus 5.6 (fresh agent, read-only) | The golden commits, checked against live primary sources | See entry |
| Retrospective records | Claude Fable 5.2 (read-only agent) | 2026-12-08 direct-to-main work | Complete |
| SCF golden maintenance | Claude Fable 5.2 (isolated worktree, `golden-truth` skill) | `q-scf-current-round`, then the members of the entries it reopened | See entry |
| SCF golden review | Claude Opus 5.6 (fresh agent, read-only, own live probe) | #727 | See entry |
| Hardening | Claude Fable 5.2 (isolated worktree) | #726: C1, A2, B1 | See entry |

## Ledger

### Live drift (`#718`, `#719`, `#720`)

- A manual `refresh.yml` run on `main` (run `51160012126`, 2026-12-22T20:20Z) failed on drift and
  opened the three issues. The scheduled runs of Dec 21 and Dec 22 had failed on the drift that
  `#710` and `#709` absorbed.
- Regeneration: `node scripts/refresh-inventory.mjs` rewrote `inventory/lumenloop.json` and
  `inventory/stellar-docs.json` (`stellar-light`, `stellar-org` and the Docs titles unchanged);
  `npm run docs:anchors:build` reported 990 pages, 4,471 headings, 77 ambiguous headings and 1
  changed page; `node scripts/check-skills-drift.mjs` exits 0 (`stellar-dev` at `19f29c34d61f`);
  `node scripts/build-catalog.mjs`, `npm run family-text:build` and `npm run spec:build` exit 0.
- Classification with `node scripts/diff-inventory.mjs`:
  - `inventory/lumenloop.json` (`#718`): `surface` exits 0; `text` and `deep` exit 1 on one
    operation. `knowledge_search` gains an optional boolean `pinned` input and one description
    clause naming it. Rows of `knowledge_get` and `knowledge_search` gain `happenedOn` (a date or
    null) and `pinned`. No operation, skill or stub is added or removed, and no policy field
    changes. The changelog cursor moves to a 2026-12-22 `documents_import` entry (not exposed).
  - `inventory/stellar-docs.json` (`#719`): all three modes exit 0. One page-index hash changed
    (`/_llms/data.txt`, 305 pages before and after).
  - `src/adapters/stellar-docs-anchors.json` (`#720`): one new heading, `Soroban Verifier`.
- Exposure: unchanged. No guard in `scripts/exposure.mjs` or `src/policy/scout-exposure.ts` was
  edited. The catalog stays at 161 entries.
- Routing: `npm run eval:routing -- --gate` first failed only on the manifest fingerprint.
  Compared with the accepted trace across all 514 rows, without opening holdout or
  confirmation-only rows: every lane is bit-for-bit identical (0 changed rows; legacy 236/293/322,
  card@5 123/179; skills 8/12/12; holdout 7/15/16 with 9 captures; protocol history 6/7/7;
  extended 98/114/117). `eval/gates.json` takes the new manifest SHA-256 (`dc20061faf9d` ->
  `d4cd7ad23575`), `baselinedAt`, `localTrace` and a note; no threshold or accepted total changes.
  The rerun prints `GATE PASS`.

### Horizon protocol-ceiling monitor (PASS)

- `GET https://stellarlight.xyz/api/repos/explain` for `stellar/stellar-horizon` with the monitor
  question returned HTTP 200, `MaxSupportedProtocolVersion = 30`, `generatedAt`
  `2026-12-22T20:24:28.448Z`, `scannedRef` `21c946cd565710f45a1f4bf513df8e25d6e5e3ef`,
  `answerSource` `stellarlight-code-scan`.
- Source at that commit, `internal/ingest/main.go` line 38: `MaxSupportedProtocolVersion uint32 = 30`.
  Same commit and value as the reading `.agents/TODO.md` already records for 2026-12-22.

- Review and merge: Opus rebuilt the anchors and generated files, checked the public Lumenloop
  OpenAPI file against the inventory, reran the routing gate and compared all 514 rows by hash:
  PASS at `369a368a`. One low follow-up (prefer `happenedOn` over a note's `date` for event
  claims once the field is common) is queued in `.agents/TODO.md`. #722 merged as `807b3475`;
  `test` and `secrets` passed on that commit.
- Local `npm test` hit 5-second timeouts in subprocess tests three times while other lanes loaded
  the machine (27, 2 and 3 failures, different tests each time). The three files from the last
  run pass alone (113 of 113). CI is the clean full run.
- Production before the deploy already returns `happenedOn` and `pinned` on
  `lumenloop.knowledge_search` rows (connector `execute`, 2026-12-22T20:31Z): the row fields pass
  through. The `pinned` input is rejected until the new catalog deploys.

### Dependency alert (#721)

- Dependabot alert 68 (`hono` below 4.13.26, low, development scope). `npm update hono` moved the
  lockfile from 4.13.19 to 4.13.28: three lines, `npm audit` 0. `hono` reaches the tree only
  through the dev dependency `@modelcontextprotocol/sdk`.
- Opus: PASS at `529a5679`, no findings. It built the Worker from the base and the head; the
  bundle is byte-identical, so no deploy was needed. Merged as `835ee2bc`.

### Session sweep

- A read-only agent covered 95 transcripts (37 in detail, 58 one-shot judge calls or pings) and
  checked about 45 findings against `main`. The lead verified each item below before acting.
- Corrected in `.agents/TODO.md`: the execute timeout (55 s since `367ac237`, not 60 s); the
  stale description lengths under "Re-verify each external client limit"; the Mac path of the
  sealed FAM files (checksums of both recorded hashes confirmed at the new path); the closed lane
  the `enterprise-fund/apply` check pointed at; the stale `src/executor/run.ts` comment about
  executor limits.
- Queued with triggers: executor `limits`; the routing gate's re-baseline pointer (the file feeds
  `qaImplementationSha256`, so it waits for a hash-moving change); `happenedOn`. New owner
  decisions 6 (cold-boot PR 2 first-use gap; the logs begin to expire 2026-12-24 19:20 UTC) and 7
  (`sd-081` wider scope upstream).
- Checked and closed without a change:
  - Lumenloop note with a `sourceUrl` on the retired `lumenloop.dev` host (reported 2026-12-11):
    three `knowledge_search` queries returned 74 distinct notes, none on that host; self-hosted
    links use `lumenloop.com`. Does not reproduce; nothing filed.
  - agentpc leftovers from the failed 2.2c launch: `git worktree list` shows one worktree, only
    `main`, no stash, no `raven` timer, and `hc ls` has no terminal `t2tq`. The clone is at
    `12250df1` (behind `main`, expected). `/home/tyler/code/raven-wt/orch` holds notes from the
    2026-11-16 round and is not a worktree; left in place.
- Not checked, the owner's: two personal follow-ups outside this repo, reported by a 2026-12-08
  session.

### Work of 2026-12-08 with no ledger

- Twelve commits reached `main` that day with no pull request and no ledger. A records lane wrote
  [the retrospective ledger](2026-12-08-runtime-hardening-and-oauth.md) from git history and the
  local audit reports; the lead spot-checked its code locations, the twelve empty pull-request
  lookups, and the recorded reason for the truncation deviation.
- Its open items are in `.agents/TODO.md`: structural truncation, the public `search` maximum, the
  small contract gaps, the claude.ai `grant_not_found` confirmation, the description overlap, the
  2026-12-08 client-limit re-check, the reused `p11` name, and the artifact-store decision.
  `docs/operations.md` now says to wait for the required checks on the exact commit before a
  deploy.

- Retrospective review. Four of the twelve commits had no review on file: `ac1b791c`,
  `d8807ca6`, `55930d86`, `b6f95c62`. Opus reviewed each as it stands at `807b3475`, in its own
  clone: 20 targeted test files (512 and 292 tests) and `npm run test:smoke` (185) pass, typecheck
  exits 0, and it ran throwaway reproductions, including a full CIMD sign-in against the real
  provider library with the client document changed between consent and callback. Verdict for
  each: PASS WITH FINDINGS, no high or medium finding, nothing to revert. No server fault becomes
  a redirect and no error body leaks internals. Ten low findings are queued in
  `.agents/TODO.md` ("Fix the low findings from the retrospective review of four 2026-12-08
  commits"). Not checked by the reviewer: production, the full `npm test`, real Tail Worker
  truncation, and `/token` and `/register` beyond the existing tests.

### Golden maintenance (#723)

- Trigger: the retired finding `sd-074` cited `q-ti-scaffold-stellar`, and the Docs rewrote and
  moved the Scaffold page on 2026-12-18 (`stellar/stellar-docs` `00853f54`, #2708). A
  golden-maintenance lane in its own worktree found one judge-facing clause and one source URL no
  longer true, and stopped before editing because the edit would reopen register entry
  `cluster-095`, whose other members it could not read.
- The lead widened the lane to the four members of `cluster-095` (reopened-entry trigger), and
  later to the second member of `cluster-103`, read-only, so the lane could fix a dated CLI
  version note in `q-soroban-cli-bindings` that stellar-cli v30.1.0 (2026-12-15) had outdated.
  Five case files were opened in total; no result, verdict or compiled case file.
- Edits, by field: `q-ti-scaffold-stellar` `golden.answer`, `golden.notes` and `truth`;
  `q-soroban-cli-bindings` `golden.notes` and `truth`; `q-sor-build-target-wasm32v1` `truth`
  only (dated soroban-sdk 30.x evidence). No key fact or avoid item changed. Each root cause is
  a release or a Docs commit.
- Register: each edit reopened only `cluster-095` or `cluster-095` and `cluster-103`. All members
  were read; both are recorded `consistent` on 2026-12-22. 0 of 96 entries open, counted apart
  from `npm run eval:qa:register -- --check` (exit 0).
- Gates, each bare, exit 0: `eval:qa:compile`, `eval:qa:lint -- --stale --enforce-floors` (0
  errors), both `lint-corpus.mjs --since` forms, `docs:lint`, the QA and routing builders with no
  further diff, the secrets scan, three QA tooling test files (106 passed).
- Independent review: Claude Opus 5.6 in a fresh read-only context, checking each evidence line
  against live sources. PASS on `b7297ccb`, on `46e6926e` and on the head `aa1b1f60`; seven low
  findings across the rounds, all fixed in `a6e98f0a` and `aa1b1f60`.

### Late close-out under the owner's delegation

After the deploy record (#725) the owner told the lead to finish what remained on its own
judgment and to leave only clear items. What followed:

- **Owner decision 7, the wider `sd-081` scope: posted.** One follow-up comment on
  `stellar/stellar-docs#2562`
  ([comment](https://github.com/stellar/stellar-docs/issues/2562#issuecomment-7970187986), read
  back). The lead and Opus each type-checked the two live examples with `@stellar/stellar-sdk`
  17.5.0 and TypeScript 5.9.3: 5 errors combined, 4 with only the 2026-11-17 fix, 0 with the new
  one. Opus vetted the draft and supplied the posted text. The finding file carries the receipt.
  No further comment there until a maintainer replies or the page changes.
- **Owner decision 6, the first-use cost of cold-boot PR 2: accepted unmeasured.** Stored logs
  cannot separate an isolate's first request from later ones, so the expiring pre-deploy window
  could not have settled it. PR 2 reopens only on a CPU-limit error or an invocation near the
  limit.

### SCF #46 golden (#727)

The Dec 27 follow-up ran early. On 2026-12-22 at about 22:32Z the official awards index and the
SCF #46 round page showed a new phase, and the official results post of 2026-12-18 on a separate
channel announced the awards. The Dec 18 conflict was the round page lagging that post.

- The lane updated truth and provenance of `q-scf-current-round`, made one stale clause of
  `q-scf-open-rfps` phase-neutral, re-pinned the three sentinels that were drifting on `main`, and
  reviewed and closed the seven register entries that reopened. The lead widened its scope to
  those entries under the reopened-entry trigger. 0 of 96 open.
- Independent review, with its own probe at 22:47Z: PASS at `ca8a5ca8` with four low findings, all
  applied in `8365cb63` (the 36-versus-38 count in the results post recorded in provenance; a TODO
  sentence corrected; a new sentinel on the home page's 2027 notice; `q-scf-open-rfps` set to
  reverify with its sibling). PASS on the delta. One optional note stays open: a register
  disposition still ends "No deadline change" though both recheck dates moved. Fixing it would
  reopen seven entries again, and the January re-probe rewrites that entry.
- Both cases reverify by 2027-01-11; the follow-up is dated Jan 10 in `.agents/TODO.md`. No
  battery case has a `reverifyBy` before 2027-01-01. Merged as `7eb1799d` with `test` and `secrets`
  green. No deploy.

### Hardening (#726)

Three of the ten low findings, each reproduced by the lane before the fix: C1, A2 and B1.

- **Review, first head (`a725ae15`): BLOCK.** The lane's escape folded the whole text into two
  arrays. The lead had checked that results are cut before the escape and missed that error text
  is not. Opus showed one 30,000,000-character error raising peak memory from 480 MB to 1,184 MB
  in the local Workers runtime. A2 and B1 passed: 94 odd unauthenticated requests reached no
  uncaught error.
- **Second head (`e5b65067`): not sent for review.** The lane found that the reviewer's smaller
  prototype overflows the regex stack on long runs of zero-width characters, and replaced the
  Unicode classes with listed ranges. The lead rejected that and asked for the root fix.
- **Final design (`bd55feeb`):** the error branch escapes only the head the later cut can keep,
  `truncateAtom` cuts before it escapes, and the escape is one Unicode-aware pattern per marker.
  The largest input is now 128,000 characters. Opus: PASS. No caller passes unbounded text, cost
  is linear (10.6 ms at the largest input), exact host forms are byte-identical to `main` on
  90,569 random mixes, and the 30,000,000-character error measures as on `main`. Its one
  condition, a CodeQL alert on a `replace` without the `g` flag, is fixed in `b0eb4815`.
- **A2 as shipped:** `/authorize` answers 502 when client metadata cannot be fetched or validated,
  including a malformed metadata URL, keeps a caller's mistake and an over-long `client_id` at
  400, and rethrows anything else. The lane added the over-long guard after the literal fix turned
  that request into an uncaught error in the local runtime.
- **Left queued in `.agents/TODO.md`:** the other seven lows, and three points from this work (a
  notice that the cut leaves alone on its line, present before #726; the escape window's
  assumption about error caps, found by the lane and confirmed by the reviewer afterwards;
  excluding `cimd_fetch_failed` from any 5xx alert).
- Merged as `d1cd946d` with `test`, `secrets` and CodeQL green.
- **Deployed.** The owner approved the deploy in the lead's terminal. `test` and `secrets` were
  green on `35cbbbf3`; `npm run deploy` exited 0 at 2026-12-22T23:45:21Z, Worker version
  `a7322bc3`. Live checks at 23:45Z: `/`, `/health` and `/health/skills` 200, `POST /mcp` 401;
  `GET /authorize` with a metadata URL that carries a fragment answered 502 (400 on `f9be4b3b`
  an hour earlier), and with no parameters, an unknown `client_id` or a 600-character
  `client_id` answered 400; connector `execute` returned a Docs search and labelled a near-copy
  marker (double spaces, lower case) in a result and in an error, leaving prose untouched.
  The first skills canary on `a7322bc3` passed at 2026-12-23T00:07:43Z (`ok: true`, 27 checked).

### Cleanup

- Branches: `chore/hono-lockfile` (`529a5679`) and `chore/drift-2026-12-22-evening` (`369a368a`)
  each equal their squash merge for every file they changed. Bundled as
  `~/backups/raven-next-phase/raven-branches-2026-12-22-evening.bundle`, verified, then deleted.
  `chore/golden-scaffold-cluster-095` (`aa1b1f60`): its files equal `ee31be89`; bundled as
  `raven-branch-golden-2026-12-22.bundle` in the same folder, verified, worktree removed, branch
  deleted. The earlier `raven-branch-followup-record-2026-12-22.bundle` there holds
  `chore/followup-prs-record` (`b5f30fdb`, merged as #717) and had no ledger entry until now.
  The branch of this ledger's own PR is bundled the same way after merge, as
  `raven-branch-evening-records-2026-12-22.bundle`.
- Late close-out branches, each bundled in the same folder, verified, then deleted with its
  worktree: `chore/evening-deploy-record` (`96f30506`, merged as #725) in
  `raven-branch-evening-deploy-record-2026-12-22.bundle`; `chore/golden-scf46-reprobe`
  (`8365cb63`, #727) in `raven-branch-golden-scf46-2026-12-22.bundle`; `fix/retro-low-findings`
  (`b0eb4815`, #726) in `raven-branch-retro-low-findings-2026-12-22.bundle`. The branch of the
  late close-out record (`d5009a22`, #728) is bundled as
  `raven-branch-close-out-decisions-2026-12-22.bundle`. Lane briefs and review findings are in the archive folder under `dec22-handoff/`.
- GitHub: `main` is the only branch. No stash, one worktree. Dependabot, code-scanning and
  secret-scanning alerts: 0 open after #721.
- Local scratch (gitignored `tmp/`): the folders no tracked file cites (`audit-2026-12-08`,
  `cold-boot-2026-12-08`, `audit-dec16`, `2026-11-09-upstream-handoffs`, `lumenloop-ng-archive`,
  `dec22-briefs`, and `dec22-handoff` at round close) moved to
  `~/backups/raven-next-phase/tmp-archive-2026-12-22/` (owner only), with three stray review
  scratch files from `/tmp`. Nothing was deleted. Folders that tracked files cite stay in `tmp/`.
- Left alone, not this round's: `~/Desktop/raven-next-20261218/` (a Dec 18 scratch folder of
  unknown origin) and the private evidence folder beside the repo.

## Outcome

- **Merged:** #721 (`835ee2bc`, `hono` 4.13.28), #722 (`807b3475`, drift), #723 (`ee31be89`,
  goldens), and this ledger's PR. Each had an independent Opus review and green `test` and
  `secrets` checks before merge.
- **Deployed.** The owner approved the deploy in the lead's terminal. `test` and `secrets` were
  green on `eef9f0b2`; `npm run deploy` exited 0 at 2026-12-22T21:11:52Z, Worker version
  `f9be4b3b`. A first attempt minutes earlier failed on an expired Cloudflare token before any
  upload. Live checks: `/`, `/health` and `/health/skills` 200, `POST /mcp` 401; connector
  `execute` at 21:12Z: `lumenloop.knowledge_search` with `pinned: true` returned only pinned rows
  and with `pinned: false` only unpinned rows, `codemode.describe` shows the new input and row
  fields, and `stellarDocs.search_docs` returned the `security-tools#soroban-verifier` anchor.
  `#718`, `#719` and `#720` are closed with a resolution note each.
- **Skills canary:** the 21:07:40Z run passed on the previous version `6d9a8ba9` (the follow-up
  ledger of the afternoon left that open). The first run on `f9be4b3b` passed at
  2026-12-22T22:07:47Z (`ok: true`, 27 skills checked), read from `/health/skills` at 22:08Z.
- **Late close-out:** #727 (`7eb1799d`, SCF golden) and #726 (`d1cd946d`, hardening) merged after
  independent review; #726 is live as Worker version `a7322bc3`. Owner decisions 6 and 7 are
  answered.
- **Remaining risk:** seven low findings from the retrospective review, three points from the
  #726 work and the open items of the 2026-12-08 work, all in `.agents/TODO.md`. Local full `npm test` runs timed out under load;
  CI passed on every merged head.
- **Retained evidence:** the bundles and the archive folder named above. The
  [retrospective ledger](2026-12-08-runtime-hardening-and-oauth.md) needs the archived audit
  reports until its open items are dispositioned.
