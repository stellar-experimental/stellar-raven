# TODO — own-repo work queue

Own-repo work only: adapters, catalog, executor, scoring, eval instruments, goldens, gates, and
documentation. Upstream service defects go to [`improvements/`](../improvements/README.md).

Add an item when you find work you are not doing now; delete it when done (git history is the
archive). State what is wrong, current state, next step or trigger, and "done when". Keep history in
the linked ledger. Every item follows the spend rules in
[`AGENTS.md`](../AGENTS.md#spend-evals-and-case-text-privacy).

## Priorities

"Round item N" is an item of the [2026-11-16 round](rounds/2026-11-16-next-phase.md). Its
[plan](rounds/2026-11-16-next-phase/PLAN.md) proposes; the
[owner decisions](rounds/2026-11-16-next-phase/DECISIONS.md) bind.

1. Dated truth maintenance, started by timers on agentpc. Run 2.1 merged in #553 (`bdf810ef`; false-alarm issue #552 fixed and closed in #558). Run 2.2a merged in #580 on 2026-11-30, after #582 opened the quarterly mass review and turned CI green. Run 2.2c (outcome X) merged in #610, extending `q-scf-current-round` to 2026-12-11 after the `agentpc/t2tq` OAuth expired; maintenance exception #673 (merged in #675, `4f7ccadf`, outcome X) extended it to 2026-12-28. The [post-2.2c maintenance round](rounds/2026-12-18-startup-and-qa.md) covers the register, five retired findings, split check and guide audit. The 2026-12-22 SCF re-probe (outcome A, PR #727) updated `q-scf-current-round` to the round's published results state and moved its `reverifyBy` to 2027-01-11; no battery case is now due before 2027-01-01.
2. Owner decisions (the list at the end).
3. Free own-repo fixes that need no paid measurement: the case-file move once every dated run and follow-up has merged and `systemctl --user list-timers`
   on agentpc shows no `raven-dated` or `raven-watchdog` unit.

Everything not named here is a hold, a monitor, or waits on its trigger. Do not start one without
its trigger.

No third tuning loop (owner, 2026-11-16, decision 1). A QA headline run starts only when a named
decision needs it (`run-evals` section 1); it needs no approval. The general routing repair stays
held until new mechanism evidence exists. The tool surface stays trimmed `search` + `execute`
([ADR-0011](../research/decisions/0011-tool-surface-stays-code-mode-trimmed.md); live-data loss
accepted in [decision 5](rounds/2026-11-16-next-phase/DECISIONS.md), reopened by a fix that keeps
most of the token saving).

## Manual follow-ups for December 2026

Run each check manually at or after the UTC time shown. Telemetry ranges include both
listed dates in full.
Keep production data private. Record the verdict and any gaps in the
[Dec 18 ledger](rounds/2026-12-18-startup-and-qa.md) before removing each item.

- [ ] **Next, with the owner's go-ahead** — Deploy `main` for #726 (`d1cd946d`;
  [ledger](rounds/2026-12-22-evening-drift-and-cleanup.md)). Wait for `test` and `secrets` on the
  exact commit you deploy. Run `npm run deploy`, then verify `/`, `/health`, `/health/skills` (a
  `checkedAt` after the deploy), the `/mcp` 401, one connector `execute`, and
  `GET /authorize?client_id=https://example.com/c%23x`: 502 on the new code, 400 before it (the
  provider refuses a metadata URL with a fragment before it fetches anything). Add the new
  Worker version to the Dec 26 item.
- [ ] **Dec 26, 13:00** — Collect Dec 22–25 and verify whether Dec 12–25 covers 14 full
  days. Check for gaps, overlap, sampling and traffic mix before drawing conclusions.
  Four deploys on Dec 22 fall inside the range (Worker versions `eb73e5e0`, `d81424d7`,
  `6d9a8ba9` and `f9be4b3b`); split by version before comparing with earlier days. The
  version that carries #726 changes the logs: `/authorize` metadata failures use the reason
  `cimd_fetch_failed` (502) where they used `unredirectable:CimdFetchError`; an over-long
  `client_id` logs `unredirectable:invalid_request` where it logged `unredirectable:Error`; a
  storage fault at `/authorize` is an uncaught exception with no `auth_reject` line; and
  `execute_detail_logs_capped.emitted` can exceed `cap` by up to 8.

## Manual follow-ups for January 2027

Run the check manually by the UTC time shown. Record the verdict in the ledger of the round
that runs it before removing the item.

- [ ] **Jan 10, 12:00** — Re-probe SCF for `q-scf-current-round` and `q-scf-open-rfps` (both
  `reverifyBy` 2027-01-11). Check for #46 moving to Ended, a #47 listing, a new submission
  window, the announced 2027 program update and the Q1 2027 RFP roster. Complete dated
  maintenance and independent review before the Jan 11 date.

## Held-out status

The first-principles split is void, because the 2026-11-14 golden coverage audit rebuilt the
battery. The current split, the held-out status that the dated runs read, is drawn by the rule in
[`eval/qa/README.md`](../eval/qa/README.md) ("Held-out split") from the 247 headline cases:

- SHA-256 `6a032d098ea9f8e4dadcfdd4599d610d1d2eca9d704d6bb1a30c7f71c144c85f`.
- 98 tuning, 105 held-out, and 44 reserve cases.
- The file is on the owner's Linux machine at `~/backups/gca-2026-11-14-split-v12.json`; the Mac
  holds a verified byte-identical copy at the same path. Tuning scans pass
  `--split ~/backups/gca-2026-11-14-split-v12.json`.
- An earlier split file, a copy of one, or an id list taken from one is stale. The
  [round ledger](rounds/2026-11-16-next-phase.md) holds the SHA-256 and the reason of every
  amendment.

State and rules:

- Two tuning loops tuned on the tuning rows ([loop 1](rounds/2026-11-14-baseline-tuning.md),
  [loop 2](rounds/2026-11-15-tuning-loop-2.md)).
- The audit's battery test read the answers of 70 headline cases before the draw
  ([ids](rounds/2026-11-14-golden-coverage-audit/qa/ids.txt)).
- The baseline and one read per loop ran the held-out rows, counts only. The stored held-out reads
  and their thresholds are on 119 rows, and a future read pairs on the current split's 105
  held-out rows.
- An item may name a case by ID; never record which set a case is in, and tune no product change
  on a held-out or reserve case.
- A golden-maintenance lane may open and edit a held-out or reserve case without moving it, under
  the conditions in the README's "Held-out split" ("Maintenance exception").
- Routing and discovery rows whose question matches a QA headline question are confirmation-only:
  [`eval/routing-qa-overlap.json`](../eval/routing-qa-overlap.json) (`$comment`) lists them and
  states the rule, and [`eval/lib/confirmation-only.mjs`](../eval/lib/confirmation-only.mjs)
  enforces counts-only output; no lane tunes on them or reads their per-row output.

## Caps audit follow-ups

Source: [caps audit](../research/audits/2026-11-14-caps-audit.md) and round items
[3.1](rounds/2026-11-16-next-phase/items/3.1/EXEC.md) /
[3.2](rounds/2026-11-16-next-phase/items/3.2/REPORT.md). Standing limits live in
`src/executor/run.ts`. `EXECUTE_TIMEOUT_MS` is 55s since `367ac237` (2026-12-08), 5s under the 60s
client timers ([retrospective ledger](rounds/2026-12-08-runtime-hardening-and-oauth.md)); the
[2026-11-30 Workers Logs read](rounds/2026-11-30-observability-and-sdf-followups.md) had kept it at
60s on rate grounds.

### Re-verify each external client limit before changing model-facing text

`test/helpers/mcp-tool-metadata.ts` and `test/mcp-instructions.test.ts` pin client text limits
measured on 2026-11-14 in [`research/audits/2026-11-14-client-text-limits.md`](../research/audits/2026-11-14-client-text-limits.md)
(Claude Code 4,096 up front / 16,384 tool search / 25k-token output / 50k spill; Grok 2,033 cut
plus marker and 20k-byte result clip; Codex ~230-char catalogue line + full instructions appended;
OpenCode 120-char listing; claude.ai/Desktop drops server instructions per `anthropics/claude-ai-mcp#93`).
`test/mcp-instructions.test.ts` pins instructions and both tool descriptions under Grok's 2,033 cut,
with self-contained first lines. Read the current lengths from `src/mcp/tools.ts`; both descriptions
sit within about a dozen characters of the cut.

State on 2026-11-18: agentpc runs newer client versions (Claude Code 2.1.327, Codex 0.169.0, Grok
1.0.88), but re-verification waits on the trigger below.

State on 2026-12-22: `src/mcp/tools.ts` changed in 10 commits after `6d58f047`; the instructions and
`EXECUTE_DESCRIPTION` changed, `SEARCH_DESCRIPTION` did not. One re-check ran, on 2026-12-08, and is recorded only in an untracked stress-lane
report ([retrospective ledger](rounds/2026-12-08-runtime-hardening-and-oauth.md)): Grok 1.0.106 still cut
instructions and tool descriptions at 2,033 and clipped results at 20,000 bytes, Claude Code
2.1.339 still cut at 4,096, Codex 0.174.0 was unchanged, and OpenCode 2.4.4 kept the whole first
line where 2.2.7 had shortened it. The audit table still describes the 2026-11-14 versions. The
length test held throughout. Run the check before the next edit to these texts.

The same audit day found that `SEARCH_DESCRIPTION` and `EXECUTE_DESCRIPTION` repeat the one-script
rule, the exact-id rule and the `codemode.describe` pointer. A stress lane agreed that overlap is
safe to remove, and that text shared with the server instructions must stay for clients that drop
them. Bundle the removal with the next deliberate change to these texts, behind the routing gate.

Trigger: before changing server instructions or tool descriptions, or when a client's release notes
name an MCP text limit (a version bump alone does not fire it). Check Grok's 2,033-char cut first
via the audit's "Re-verifying the external facts" table.

Done when: the audit table matches current client versions and `test/mcp-instructions.test.ts`
still holds.

## Tuning loop 2 follow-ups

Record: [loop 2 ledger](rounds/2026-11-15-tuning-loop-2.md).

### Carry the guard to absence-of-standard statements

The corroboration guard addresses claims a source makes, not bare absence statements (e.g., "no
official standard or SEP") inferred from empty hits. In loop 2, P2 and R read 0 violations in 25
and 20 claim-word answers, and readers disagreed on whether absence-inferred statements violated the
rule. Do not reword on that evidence.

Held: zero P2/R violations, reader disagreement, and no third tuning loop (owner decision 1).
Trigger: the next corroboration-guard revision, or a QA/production transcript review surfacing
repeated bare absence-of-standard claims with the guard present.

Done when: readers agree on the class on a panel with enough absence rows, and a general wording
change is measured against the unchanged sentence.

### Watch required-service coverage on the 58-row panel

Monitor: `npm run eval:plan` covered 58/58 rows' required services in P0, 56 in P1, and 55 in P2
(verdicts did not move; the planner does not list `stellarOrg`).

Trigger: the next 58-row panel run. Done when: it reports coverage against 55/58, and any drop to
53 or fewer is traced in transcripts before shipping.

### Test the `stellarOrg` result rule for the corroboration guard

`stellarOrg` stays outside the corroborating families (each result carries the guard line;
unit coverage lives in `test/corroboration-guard.test.ts`;
`eval/qa/claim-read-brief.md` treats `get_page` as class 2 for SDF programmes and class 3 for
governance/incidents). Neither the rule nor its over-hedging risk is tested on judged answers (0 claim statements in
P2/R rested on `stellarOrg`).

Held: the [12-case provenance diagnostic](rounds/2026-11-20-stellar-org-answer-provenance.md)
observed three answers using `stellarOrg` evidence. Trigger: a judged QA run or corroboration review
produces at least 5 claim-word answers resting on `stellarOrg`; do not run a dedicated collection for
this alone.

Done when: readers score violation and over-hedge counts on at least 5 such answers; change the rule
only on that read.

## Family decider follow-ups

### Hold the sealed FAM confirmation rows

82 FAM confirmation questions, written without goldens and labeled by two lanes, stay sealed and
unspent ([record](../research/audits/2026-11-14-family-decider.md);
[decision](rounds/2026-11-16-next-phase/DECISIONS.md), "Follow-up answers (2026-11-17)"). SHA-256:
`07587dc04e2c993a92736d18610e4fc8fa78e04e77541863df4cfa83c85244ec` (held by the orchestrator; second
copy in `~/backups/stellar-raven/fd-2026-11-14-split/` on the Mac, checksum confirmed 2026-12-22).

Single-use rule: spend them once, only on an answer-outcome test (not routing reach) with a
pre-registered pass rule and named decision. No test is planned.

Done when: spent once on such a test, or retired by the owner; record which.

## Golden answers

### Monitor stellar.org routing and search depth

The [12-case provenance diagnostic](rounds/2026-11-20-stellar-org-answer-provenance.md)
confirmed that one answer used a judged fact supplied only by `stellarOrg` in its returned
evidence. Keep both operations. The diagnostic measured source use on the shipped surface.

- **Routing reach (accepted, owner 2026-11-17):** top-5 on 8/40 off-golden questions; displaces
  non-SDF cards on 0/1/3 of 25 at limits 5/7/10 ([3.3 MEASURE.md](rounds/2026-11-16-next-phase/items/3.3/MEASURE.md)).
  General ranker tweaks failed no-loss; no `stellarOrg`-only rule. Reopen only on a production
  transcript where a `stellarOrg` card cost an answer.
- **Algolia `pages` index (held):** ranked ~5/9 missed body-text phrases in top 4 (2026-11-14
  dashboard check; audit coverage unconfirmed). Add depth only on a production detail-lookup
  failure, using a search-only key.

### Re-verify the event-tied goldens after SCF #46 Panel Review and the Bell vote

`npm run eval:qa:lint -- --stale --enforce-floors` fails every pull request once a `reverifyBy`
date passes. Event-tied pre-2027 status (Run 2.1/2.2a moved all five Bell/Protocol 30 cases into 2027):

- **SCF.** Run 2.2c (2026-12-04, outcome X, merged in #610) extended `q-scf-current-round` to 2026-12-11 with no
  judge-facing change: at 2026-12-04T19:24Z the official awards page contradicted itself (the SCF
  #46 card reads "Panel Review" while its embedded Community Vote window closed 2026-12-03), Scout
  mirrors that page, and no second independent class pinned a clean phase. Re-checked live on
  2026-12-08: `https://communityfund.stellar.org/awards/recxrSMYwAl8vcglg` still reads "Panel
  Review" with the Nov 23–Dec 3 Community Vote window. Maintenance exception #673 (merged in #675, `4f7ccadf`,
  2026-12-14T02:09Z, outcome X again) extended `reverifyBy` to 2026-12-28 with no judge-facing
  change: the awards index and SCF #46 detail page still read "Panel Review" (Community Vote window
  closed 2026-12-03, notification TBD, no awarded submissions, no SCF #47 listing); Scout mirrors
  it; stellar.org search and Lumenloop `documents_search` publish no SCF #46 result or new phase.
  The [Dec 18 interim check](rounds/2026-12-18-startup-and-qa.md) found conflicting evidence.
  The dated re-probe of 2026-12-22T22:32Z (outcome A) resolved it: the awards index and SCF #46
  detail page now read "Notification & Award Distribution" (no round in Submission, no SCF #47
  listing, notification dates TBD), the official results post of 2026-12-18 announces the awards
  and gives no next date, and Scout mirrors the index. `q-scf-current-round` now carries that
  state with `reverifyBy` 2027-01-11 (no next date is published). Its #46 sentinel
  (`scf-46-submission-deadline`) pins the new phase; `scf-47-not-listed` got a wider guard,
  `scf-45-ended` only a new `caseAsOf`, and the new `scf-2027-update-pending` watches the SCF
  home page notice of the 2027 update. `q-scf-open-rfps` received the matching consistency edit
  and an earlier `reverifyBy` of 2027-01-11, because its quarter rolls over on January 1 and its
  roster sentinel would not notice. All seven reopened register entries were read and closed.
  Re-probe both cases by 2027-01-10 UTC, or sooner on sentinel drift.
  (Historical RFP Scout-lag check complete; survivor due 2027-01-28.)
- **Bell/P30 Mainnet vote (complete — receipts #553, #580):** Run 2.1 (`#553`, `bdf810ef`) and Run 2.2a (`#580`) recorded Protocol 30 Mainnet activation and moved all five Protocol 30 / Bell / Software Versions cases into Feb–Mar 2027 with updated sentinels.

Round items carry the work. Item 1.4 staged it as timer-started dated runs
([PRESTAGE.md](rounds/2026-11-16-next-phase/items/1.4/dated/PRESTAGE.md)): 2.1 merged in #553 and
2.2a in #580, and 2.2c (outcome X) in #610. A run that cannot show the
event extends the dates and schedules its own follow-up. Each run updates its own bullet here.

Use the `golden-truth` skill, then `npm run eval:qa:register`.
[Ledger](rounds/2026-11-12-truth-maintenance.md).

Done when: no battery case has a `reverifyBy` date before 2027-01-01. This holds after the
2026-12-22 run (earliest date 2027-01-11); remove this section once that run has merged.

### Recheck consistency after the next dated edit

The [Dec 18 round](rounds/2026-12-18-startup-and-qa.md) covered all 31 affected entries
and five retired findings. PR #696 merged with zero open entries. Split v12 stands.
The maintenance hold is lifted. A headline run still requires a named decision.

The 2026-12-22 SCF edit reopened seven entries. The maintenance lane read every member and
closed all seven, leaving zero of 96 open. The [January follow-up](#manual-follow-ups-for-january-2027)
carries the next re-probe of both SCF cases. Record conflicting evidence explicitly. A one-time
public capture cannot replace independent review.

Trigger: a dated edit reopens entries. Under the maintenance exception read every member of
each affected entry before recording a supported verdict and matching review stamp. Confirm
the aggregate open count separately from `npm run eval:qa:register -- --check`.

On the next edit to `eval/qa/register-helper.mjs`, replace the `entryLabel()` fallback to register
labels or event text in WARN/REOPEN output with entry indexes.

Done when: all affected entries are reviewed or explicitly accepted by the owner and the
diagnostic fallback is safe.

### Golden follow-ups from the sls-024 and sls-029 cap review

From [review-caps-fable.md](../research/audits/2026-11-12-truth-maintenance/review-caps-fable.md):
reword the "state-conditional sls-024 discriminator" label on `q-live-fluxity-status-provenance`
(grading rule holds; editing notes changes the frozen `live-data-canonical-v3` digest).

Trigger: next deliberate live-contract revision. Done when: that revision carries the reworded
label.

### Resolve held source ownership and bounty policy

Three corrections from [source triage](../research/audits/2026-11-03-qa-followup/additional-source-triage.md)
and [bounty access record](../research/audits/2026-11-03-qa-followup/bounty-policy-access.json)
remain held (do not infer from search snippets):

- **RWA:** source owner, measurement period, denominator, and component set.
- **Phoenix:** source owner, dated submission IDs, and award-status filter reconciliation.
- **Bounty:** readable current controlling HackerOne policy revision.

Held: primary evidence was unpublished or returned an application error on 2026-11-03. Trigger:
primary evidence becomes readable, or a `golden-truth` / `improvements` review touches one of the
three topics.

Done when: primary evidence supports a reviewed correction or an explicit continued hold.

### Review the codegen-adjacent goldens by case id

The [2026-08-07 codegen partner report](../research/audits/2026-08-07-codegen-partner-report.md)
found no battery case directly testing its Soroban defect classes. Cases below are nearest matches
or carry a stale pointer (ids and fields only):

| Case id | Field | Concern |
|---|---|---|
| `q-zk-nullifier-storage` | golden | Closest to persistent-collection vs. entry-cap gap; not a match |
| `q-soroban-wasm-size-limit` | avoid clauses | Same gap; adjacent only |
| `q-sor-decode-hosterror-codes` | golden | Closest to event-assertion reset and auth-error-surface gaps |
| `q-soroban-unit-testing` | notes | Points at a case id absent from the owned battery |
| `q-sor-testing-negative-auth-events` | none in owned battery | Exists only in retired prior art; author or reroute pointer |
| `q-sor-evm-to-soroban-porting` | golden | Only EVM-vocabulary entry; retrieval-vocabulary candidate |

Four unowned topics: entry-cap write failure on growing persistent collections, per-call reset of
test-side event reads, auth failure error remapping, and `try_*` client method semantics.

Held: coverage gaps and stale pointers are not maintenance-exception triggers
([`eval/qa/README.md`](../eval/qa/README.md), "Held-out split"), so opening held-out/reserve cases
amends the split. Trigger: next deliberate corpus-coverage revision.

Done when: each row is edited via `golden-truth`, confirmed unchanged, or rerouted, and each topic
is authored or declined with a reason.

## Improvements follow-up

Recheck only when the named trigger fires (full per-finding tables in the
[2026-11-05 ledger](rounds/2026-11-05-truth-maintenance.md)).

- **Docs pull requests:** unmerged PRs, blockers, and triggers (including draft2752 and
  author-owned protocol PR2059) live in the
  [Docs table](rounds/2026-11-05-truth-maintenance/docs.md) and
  [continuation table](rounds/2026-11-06-remaining-sweep/docs.md). Recheck pages after deployment
  (green checks close nothing); answer substantive review on PR2059 without keepalive rebases.
- **cs-006:** Paxos `stellar.toml` wording still reproduces with no public owning repo. Hold until
  an intake repo is found or the owner authorizes published support contact.
- **Coins.ph (not filed):** Scout partner profile describes current PHP ramps while marked `aging` /
  `isCurrent: false`. File only if it drops that flag while keeping the claim.
- **Lumenloop NG post-launch & post-cutover sweep (PR #604):** PR #604 switched production Raven
  live to `https://api.lumenloop.dev` ahead of `api.lumenloop.com` DNS cutover.
  - *Trigger 1 (PR #604 Rung 2 paired A/B — checked 2026-12-04):* Instrument C recorded 1
    `knowledge_search` call and zero observed cases of a model stopping at `projects_get` and
    missing standalone `knowledge_search` notes; defer `knowledge_search` prompt/recovery-edge
    tuning until upstream `project.knowledge`/`parts` backfill lands or a targeted hold-window A/B.
  - *Triggers 2 & 3 (complete — 2026-12-13; Trigger 2 ledger [2026-12-05-issues-and-improvements.md](rounds/2026-12-05-issues-and-improvements.md),
    Trigger 3 cutover/closeout in PRs `#667` and `#676`; see [`improvements/INDEX.md`](../improvements/INDEX.md)
    and `improvements/resolved.json`):* 27 NG-era Lumenloop findings retired across Trigger 2, `#634`,
    `#650`, and `#668`, `ll-039` moved to `declined-upstream`, Raven cut over defaults to
    `api.lumenloop.com` (`#667`), and retired `api.lumenloop.dev` allowlists were removed (`#676`).
    `projects_get` still returns empty `knowledge`/`parts` where standalone `knowledge_search` notes
    exist.

Done when: each triggered check has a fresh live result and independent retirement review, or a
precise remaining defect in its active finding.

### Monitor the Horizon protocol-ceiling note

The Scout DeepWiki note for `stellar/stellar-horizon` goes stale at protocol bumps (failed as
`sls-087` and `sls-115`; passed 2026-11-16 at value 30, `scannedRef` `01ba44a9`,
[item 0.2](rounds/2026-11-16-next-phase/items/0.2/EXEC.md); passed 2026-12-08 at value 30,
`scannedRef` `4e13b1b`, `generatedAt` `2026-12-08T01:27:55-57Z`, `answerSource`
`stellarlight-code-scan`, on both exact-constant and general phrasings; passed 2026-12-10 at value
30, `scannedRef` `4e13b1b`, `generatedAt` `2026-12-10T15:35:41.168Z`, `answerSource`
`stellarlight-code-scan`; passed 2026-12-14 at value 30, `scannedRef` `4e13b1b`, `generatedAt`
`2026-12-14T02:03:40.141Z`, `answerSource` `stellarlight-code-scan`; passed 2026-12-18 at value 30,
`scannedRef` `21c946cd`, `generatedAt` `2026-12-18T16:47:55.229Z`, `answerSource`
`stellarlight-code-scan`; passed 2026-12-19 at value 30, `scannedRef` `21c946cd`,
`generatedAt` `2026-12-19T13:05:19.248Z`, `answerSource` `stellarlight-code-scan`; passed
2026-12-22 at value 30, `scannedRef` `21c946cd`, `generatedAt` `2026-12-22T14:56:26.598Z`,
`answerSource` `stellarlight-code-scan`).

Trigger: each improvements or drift round. Run one free local `scout.explainRepo` query on
`stellar/stellar-horizon`: "Which Horizon ingestion constant pins the highest supported protocol
version, and what is its value?" Record value, `generatedAt`, `scannedRef`, and `answerSource` in
the ledger. Passes only when the value matches source at `scannedRef`; on failure, file a finding
citing both receipts.

The backing repository-recovery program stays rejected
([closeout](rounds/2026-08-31-rejected-experiments-closeout.md); earlier candidate in closed PR
#102 at `6baec0a4`). Passing readings authorize nothing. Reopening requires three qualifying
positive operation-selection misses (Docs-vs-repo conflicts stay monitor-only until three dated
successful Docs-first → inspect → `scout.explainRepo` re-executions), a reviewed plan citing
ADR-0008, and the 10/12 positive + 0/8 premature-detour gate.

Done when: a reviewed v3 plan ships, or the owner retires the recovery program.

## Routing

Search stays lexical-only (owner, 2026-11-03;
[results](rounds/2026-11-03-model-ranking/results.md)). Repairs must not depend on model evidence.

### Preserve structured routing intent across extraction caps and gate tiers

The scorer flattens phrases, truncates at early tokens, lets generic schema words and substrings
satisfy the coverage gate, and lets five weak gated rows beat strong ungated evidence. About 30
lexical designs across four rounds ([2026-10-08](rounds/2026-10-08-maintenance.md),
[2026-10-09](rounds/2026-10-09-backlog/routing-design/),
[2026-10-28](rounds/2026-10-28-routing-repair.md),
[2026-11-02](rounds/2026-11-02-routing-repair.md)) and 8 model-ranking variants failed acceptance
checks, so the current scorer stands.

Held: no baseline change or operation/question-specific exception authorized. Trigger: owner
authorization for a general scoring repair with new mechanism evidence.

Held by this item:

- **Excluded Scout ops (`src/policy/scout-exposure.ts`):** `GET /api/rwa` (issue #167 closed
  2026-11-18 after three pre-registered answer tests returned exclude:
  [6.3 RESULTS](rounds/2026-11-16-next-phase/items/6.3/RESULTS.md),
  [RESULTS-2](rounds/2026-11-16-next-phase/items/6.3/RESULTS-2.md),
  [7.2 RESULTS](rounds/2026-11-16-next-phase/items/7.2/RESULTS.md); reopen only on `/api/rwa`
  schema change, general mixed-intent routing, or owner product need — never on routine drift, and
  any re-test needs an owner or orchestrator decision; 2026-11-27 Scout 1.9.173 response-only
  `assets.items.integrations` addition deferred by orchestrator — stays excluded),
  `GET /api/quality`, `reviewSubmission`, `analyzeHackathonSubmissions`, `getHackathonSubmission`,
  and `locateSource`.
- **Builder extraction of Scout enums and examples:** `scripts/build-catalog.mjs` turns input-schema
  enum values into `keywords` (`anchor`, `dex`, `rpc`, `indexer`) and generic `exampleQuestions`
  tokens into `routingKeywords` (`stellar`, `building`, `use`, `show`), admitting
  `analyzeHackathonSubmissions`, `getHackathonSubmission`, and `searchHackathonBuilds` to
  non-hackathon pages ([evidence](rounds/2026-10-28-routing-repair/verify/final.md), O3). Fix with
  this repair (needs the 12 checks below plus the verify lane's 22 hackathon negative probes, with
  no graded loss).
- **Mixed-intent controls:** previously held as three `it.fails.each` cases against the excluded
  `/api/rwa` fixture in `test/drift-141-routing.test.ts` (pruned in the test audit while `/api/rwa`
  remains excluded); add behavioral mixed-intent controls when the routing repair lands.
- **Zero holdout headroom (`eval/gates.json`, `holdout`; #223 closed):** on the 30 kept cases
  `top1`, `top3`, and `top5` sit at their floors (7 / 15 / 16) and `forbiddenCaptures` at its
  ceiling (9). Any single-row loss or extra capture fails the gate.
- **`ROUTING_PHRASE_TOKEN_CAP` whole-phrase eviction (`src/catalog/extract-routing-phrases.ts`):**
  when an upstream `x-routing` phrase grows past the remaining 256-token budget, `extractRoutingPhrases`
  drops it whole (in Scout 1.9.157, `scout.searchResearch` `useWhen[4]` for `sdf-org` grew 33→41
  tokens and was evicted, dropping `SDF board roster` (rank 2→absent) and `SDF quarterly reports index`
  (rank 1→absent) from top-5 while admitting `useWhen[5]`; [review](rounds/2026-11-23-upstream-handoffs/review-drift-fable.md) S1;
  a 2026-11-23 post-deploy assurance probe also observed natural-language `Where can I find SDF quarterly reports?`
  drop from rank 2 to absent).
  Address generally with this repair, never with a per-query patch.
- **`SKILL_DESCRIPTION_OVERRIDES`** holds `skills.stellar-dev.stellar-dapp`'s search text and, since the 2026-12-22 v2.0.0 re-pin, a narrower `skills.stellar-dev.stellar-post-quantum` text (pinned `stellar-dev@052e1ccbbfbd`, #611; since 2026-11-27 the upstream description names `dapp/walletconnect.md` and "WalletConnect and WalletConnect Pay"; the override keeps WalletConnect out of discovery text until the next override review).
- **Stopwords in the coverage gate (2026-12-22, `#704`):** one new upstream sentence put `of` into
  `lumenloop.funding_search`. The first scoring pass uses the unfiltered query, so `of` counted
  toward the 60% coverage gate (`src/catalog/vendor/search-scoring.ts:132`) and matched `offer` by
  reverse prefix (`cs-001`). It cost legacy top1 and card@5 one row each and was absorbed inside the
  band ([ledger](rounds/2026-12-22-drift-improvements-telemetry.md)). Requiring an entry to also
  pass the gate with stopwords removed failed five gate checks on `main` (one variant, tried by the
  adjudicator). The band follows the anchor, so it does not catch slow loss: the legacy top1
  anchor went 240 (2026-11-30), 238 (2026-12-04), 237 (2026-12-13), 236 (2026-12-22).
- **Known test/selector traps from prior rounds:** `test/search.test.ts` (`rfp` case) relies on
  schema-only `scout.getRfps` admission; check 11 is a selector gap in `src/catalog/search.ts`
  (quota replacement cannot fire above quota). Restore legitimate recall before removing spurious
  schema/substring admission; measure the current 514-row routing gate (historical helper
  `rounds/2026-10-09-followup/routing-step1/acceptance.mjs` predates the 544 → 514 ADR-0012 corpus split).
- **Optional no-loss lane (64 FAM dev rows; [audit](../research/audits/2026-11-14-family-decider.md)):**
  archived in agentpc bundle `~/backups/raven-next-phase/raven-branches-2026-11-16.bundle`
  (`refs/heads/exp/family-decider`, archived `fam.development.discovery.json`, not tracked on
  `main`) and `~/backups/stellar-raven/fd-2026-11-14-split/` (Mac copy, checksum confirmed
  2026-12-22), SHA-256
  `0246ad022163f1d67247671b8ed640d7bb61f1aec6cad65a937ffa33b56cf89c`. Move into `eval/discovery/`
  only as part of that attempt.

Acceptance checks:

1. Protocol-history additions do not remove `yieldblox` or `reflector` intent.
2. `through`, `network`, `each`, and `walk through` cannot route alone.
3. `contract` cannot route `explainRepo` without a repository or code anchor.
4. Added `use` cannot promote `hackathonBrief` above account-merge Docs.
5. `has` cannot match inside the schema keyword `phase`.
6. Strong Docs evidence remains eligible after five weak gated Scout candidates.
7. All eight regression rows meet their clean grades.
8. A general RWA query reaches `scout.getRwaAssets` *(currently excluded in `src/policy/scout-exposure.ts`; applies on re-exposure)*, while unrelated Friendbot, RPC, WASM,
   simulation, and balance questions do not capture it.
9. The leaderboard and RFP improvements remain.
10. The legacy, skills, and holdout routing gates pass, with no extended-diagnostic regression.
11. A controlled-vocabulary operation reaches the top five for general directory-taxonomy queries.
12. On a fresh Scout snapshot (1.9.71+), the four real 1.9.71 regressions meet main grades,
    `reviewSubmission` *(currently excluded in `src/policy/scout-exposure.ts`; applies on re-exposure)* does not rank on non-hackathon questions, and absorb needs only a
    manifest-fingerprint re-baseline.

Done when: all twelve checks pass in a reviewed general scoring/builder change, and
`analyzeHackathonSubmissions`, `getHackathonSubmission` *(both currently excluded in `src/policy/scout-exposure.ts`; applies on re-exposure)*, and `searchHackathonBuilds` no longer enter
non-hackathon pages in the current 514-row routing gate (historical 544-row helper epoch) or the verify lane's 22 hackathon negative probes, with no
graded loss.

### `search` does not surface the research lane for protocol-history questions

`scout.searchResearch` does not rank in top 10 for protocol-history or standards questions
(`stellarDocs.*` wins). Three reviewed attempts failed
([last record](rounds/2026-09-02-protocol-history-free-evidence.md)); the v2 contracts
([decisions](rounds/2026-09-03-owner-decisions.md)) specify 19 required, 9 forbidden, and 4 neutral
cases.

`npm run eval:protocol-history` stops as `source-expired` (v2 contracts pin an old manifest epoch);
do not repin them. Run it as a free diagnostic after changes to `src/catalog/**`,
`catalog/manifest.json`, `scripts/build-catalog.mjs`, or `src/catalog/vendor/search-scoring.ts` and
record its output.

Held: owner ruled on 2026-11-16 (decision 6(a)) that the 2026-11-14 baseline did not meet PH4 and
PH3 does not open. Reopen rules:

- **PH4 (new live routing evidence):** two dated transcripts from different question families and
  entities showing the same absent-lane pattern, neither paraphrasing a frozen positive. Opens a
  token-reachability audit; owner then decides on PH3.
- **PH3 (new non-card evidence box):** owner-opened for corpus-derived route vocabulary or another
  non-card source, with an independently authored contract on an accepted epoch and a
  pre-registration brief carrying every item from the attempt-three brief §16 that passes
  independent review before any fetch.

The **identifier pointer** is part of this hold. Loop 2's host-pointer trial R did not ship (21%
per-fire follow rate vs. >33% bar; 0 traced verdict moves; archived in
`~/backups/raven-next-phase/raven-branches-2026-11-16.bundle`, `refs/heads/tune/loop-2-runs`,
commits `a49ee918`, `940dc013`, replay `3d65d0ff`). Carry two fixes into any later attempt: select
identifiers from the question rather than the first three seen, and do not fire on a `get_doc_page`
path already being read. A later attempt also needs a different surface and a case where the exact
row supplies judged facts beyond a preamble.

Done when: a reviewed mechanism passes both contracts (19/19 required top-5, 0 forbidden) and all
routing gates. For a pointer attempt: a general mechanism raises per-fire follow rate >33% on
SEP/CAP rows and lifts ≥2 distinct rows by traced cause, with no grade, cost, or trap regression,
over ≥17 rows run twice.

### Stop identity substitution on spelling-corrected matches

On `q-edge-strupey-ambiguous-stellar-history`, one run treated Stroopy.AI as the asked entity
despite Scout's `caveat: "unverified-match"`
([result](rounds/2026-10-10-weekend/answer-style/result-v2.md)). Scout's `didYouMean` path needs no
change.

Held: single-row residual risk, model-facing fix requires paid verification, and no third tuning
loop is planned. Trigger: a second distinct ambiguous-entity case or production transcript
presenting an `unverified-match` result as the asked entity, or the next deliberate answer-style or
adapter-envelope revision.

Done when: a reviewed general mechanism (no per-question rule) makes both runs flag identity as
unverified or ask for context, with no abstention/absence regression.

### Recheck codemode search and error handling on a matching release

- **`cs-001`** ([Cloudflare #2296](https://github.com/cloudflare/agents/issues/2296)) still reproduces
  on 0.5.9, 0.5.10, and 0.5.11 (checked 2026-12-22). Rerun the ten short-token controls when upstream changes prefix scoring. Check routing
  before mirroring any fix. Removing reverse prefixes and stemming both lost coverage.
- **Execute throw safety.** Upstream fixed empty error messages in `@cloudflare/codemode@0.5.11`
  (`cs-013`, retired 2026-12-22), and Raven pins 0.5.11 since 2026-12-22. Keep
  `wrapExecuteCodeForThrowSafety`: a thrown value that cannot be converted to a string
  (`Object.create(null)`, a throwing `toString` or `message` getter) still makes `execute()`
  reject and drop the logs. That defect is `cs-014`, reproduced on 0.5.10 and 0.5.11 and filed as
  [Cloudflare #4142](https://github.com/cloudflare/agents/issues/4142) on 2026-12-22 with owner
  approval. Upstream opened a fix in
  [Cloudflare #4143](https://github.com/cloudflare/agents/pull/4143). When a release with that
  fix passes a live `cs-014` recheck, decide whether to give up the wrapper's clearer error text
  (an empty string, a plain object, an unprintable value); removing the wrapper means changing
  the smoke cases in `test/smoke/executor.test.ts` that assert that text.
- **Executor `limits`.** `DynamicWorkerExecutor` accepts `limits: { cpuMs, subRequests }`, and Raven
  sets none (`src/executor/run.ts`). Per the package's own types, `timeout` does not stop code
  that never yields to the event loop (`while (true) {}`) and `cpuMs` does. Not measured: what
  Cloudflare's default CPU limit is for a loaded Worker, and how such a run ends today. Trigger:
  an `execute` invocation ends at the platform CPU limit in Workers Logs, or before raising
  `EXECUTE_TIMEOUT_MS`. Measure the default in workerd first; set a limit only with that number.

### Revisit general directory admission after the rejected D3 experiment

D3 failed its answer gate on 2026-09-17 and did not ship; the directory field-placement exception
remains a known design risk ([evidence](../research/audits/2026-09-17-routing-audit/m1-c1-passkeys-loss-review.md)).
Do not repeat D3 or add entity-specific exceptions.

Held: same trigger as "Preserve structured routing intent across extraction caps and gate tiers",
or a routing defect traced directly to the directory field-placement exception.

Done when: a general mechanism passes frozen routing controls and independently reviewed answer
checks.

### Re-evaluate Scout exposure after a routing-contract change

Trigger: a new Scout inventory changes `x-routing`, description, request schema, or response schema
of `GET /api/quality` or `GET /api/verify` (version-only bumps do not count). `scout.verifyClaim`
ships only after general Scout routing regressions resolve
([review](rounds/2026-09-03-truth-maintenance/final-routing-review-terra.md)). Last full review
2026-11-16 (Scout 1.9.150): `GET /api/quality` stayed excluded
([SCOUT-EXPOSURE.md](rounds/2026-11-16-next-phase/items/0.2/SCOUT-EXPOSURE.md)). On 2026-11-27
(Scout 1.9.173), response-only schema additions landed on `GET /api/quality` (`weakestRows.*`,
`deploymentSplit`, `strongBasisSplit`, `knowledgeNotes`, `byFailureMode`) and `GET /api/verify`
(`meta.searched.stablecoins`) with zero `x-routing` or description changes; candidate re-exposure
was explicitly deferred by the orchestrator and both stay in `EXCLUDED_SCOUT_OPERATIONS`
([review](rounds/2026-11-27-issue-pr-triage/review-drift-fable.md) S2; unchanged through Scout 1.9.186 on 2026-12-18).

When triggered: rebuild catalog/surfaces, run exposure tests and `npm run eval:routing -- --gate`
without changing `eval/gates.json`, and record manifest hash and lane totals.

Done when: a changed contract passes the gate and independent review; otherwise both stay in
`EXCLUDED_SCOUT_OPS`.

### Re-expose `scout.matchPartners` when `sls-123` is fixed

`scout.matchPartners` was excluded on 2026-11-17 (round item 5.1; `eval/gates.json` `evidence.notes`
quotes owner authorization for raising holdout `forbiddenCaptures` ceiling 10→11 for this removal
only). The adapter's 503 hint stays and routes to `scout.getPartners`. The 2026-11-30 holdout
membership change (49→30 cases, ADR-0012) set the ceiling to the measured 9; nobody has checked
whether the removal's extra capture is among the 9 kept.

Trigger: `sls-123` ([stellarlight#1976](https://github.com/Stellar-Light/stellarlight/issues/1976))
verified live (one POST from the finding returns 200 with `matches`; single call only — upstream
model-backed).

Re-exposure steps:
1. Delete `["POST /api/partners/match", "matchPartners"],` from `EXCLUDED_SCOUT_OPERATIONS`.
2. Reverse edits in [item 5.1 EXEC.md](rounds/2026-11-16-next-phase/items/5.1/EXEC.md).
3. Run per-case routing comparison on both manifests.
4. Lower the holdout ceiling by each capture the comparison shows cleared (at most one, to 8);
   otherwise report the count.

Done when: re-exposed via steps 1–4, or owner decides to keep it removed and deletes this item.

## Executor and tool surface

### Recheck `sd-059` after upstream action on Mintlify Discovery search

`sd-059` ([stellar/stellar-docs#2995](https://github.com/stellar/stellar-docs/issues/2995)):
Mintlify Discovery rarely indexes `<ResponseField>` text. Raw-candidate comparisons ruled out
Raven's filter, site-MCP fusion/replacement failed latency/recall checks (2026-11-03), and tuning
arm 1 shipped the `stellarDocs.get_doc_page` pointer (#446,
[ARM-1.md](rounds/2026-11-14-baseline-tuning/ARM-1.md)).

Trigger: upstream action on `stellar/stellar-docs#2995` (open; PR `#3336` opened 2026-12-17,
not yet deployed; raw Discovery rechecked 2026-12-22). Re-run the `op_bad_signer` (`pageSize: 50`)
and 190-token checks in
[`improvements/stellar-docs/sd-059-responsefield-text-unsearchable.md`](../improvements/stellar-docs/sd-059-responsefield-text-unsearchable.md)
after `#3336` deploys.

Done when: `sd-059` is fixed upstream and retired under `improvements-pipeline`.

### Fix two Raven `search` misroutes of canonical Docs pages

Raven `search` sends two questions to an operation whose path scope excludes the canonical page,
while `stellarDocs.search_docs` ranks the page in its top 5 (re-probe 2026-11-20,
[PROBE.md](rounds/2026-11-16-next-phase/items/8.13/docsprobe/PROBE.md)):

- Testnet reset: `search_soroban_contract_docs` ranks first and excludes `/docs/networks`.
- Fee sponsorship: `search_rpc_horizon_data_docs` or `search_protocol_concepts_docs` ranks first;
  both exclude `/docs/build/guides/transactions/*`.

The Custom Account example now passes on both paths. The contract-id derivation miss is Mintlify
ranking, filed as `sd-114` ([stellar-docs#3170](https://github.com/stellar/stellar-docs/issues/3170);
PR [#3171](https://github.com/stellar/stellar-docs/pull/3171) merged 2026-11-24 and lifted 3/5
natural queries to ranks #1–#4, but the primary query `"how is a Soroban contract ID derived"`
still returned 0/40 sections on 2026-11-27; verification reply
[7229315504](https://github.com/stellar/stellar-docs/issues/3170#issuecomment-7229315504) asks to
reopen `#3170`, and `sd-114` stays active as `reported-upstream`).

Held: holdout top1, top3 and forbidden captures sit on their gate limits, and per-query exceptions
are banned. Trigger: the general routing repair ("Preserve structured routing intent across
extraction caps and gate tiers") gains headroom. Then add routing cases for both pages first; a fix
must be general and pass a free retrieval A/B ([`docs/stellar-docs.md`](../docs/stellar-docs.md))
and `npm run eval:routing -- --gate`.

Done when: for both questions, the top-ranked operation can return the canonical page.

### Decide on structural truncation at the `execute` boundary

`runExecute` cuts an oversized result at a character offset (`truncateForModel`, then a slice back
to the cap in `src/executor/run.ts`); upstream codemode's `truncateResult` shortens the structure
and keeps valid JSON. The reason for the deviation is written only in round working files
([item 6.1 PLAN](rounds/2026-11-16-next-phase/items/6.1/PLAN.md),
[REPORT](rounds/2026-11-16-next-phase/items/6.1/REPORT.md)). A 2026-12-08 stress lane kept the
structural output valid on a synthetic set and named five integration risks (Node import
boundary, long strings, a false loss detail, marker collision, top-ranked row bodies shrinking);
it advised a paired QA with a TypeScript port before any change
([retrospective ledger](rounds/2026-12-08-runtime-hardening-and-oauth.md)). The same slice removes the
`--- TRUNCATED ---` result footer that `src/policy/truncate.ts` builds, so on this path only the
loss detail reaches the model.

Trigger: the next authorized QA run that includes truncating cases, or a parse failure on a
truncated result in a judged answer. Done when: structural truncation ships with a measured
win, or an ADR or `ARCHITECTURE.md` states why Raven keeps the character cut.

### Decide the public `search` maximum

`SEARCH_MAX_LIMIT` (`src/mcp/tools.ts`) is 50. [Item 3.1](rounds/2026-11-16-next-phase/items/3.1/EXEC.md)
kept 50 after testing a drop to 10 only. The three 2026-12-08 audit lanes proposed 20, 15 and 10;
a stress lane said a drop to 20 for the public tool (keeping 50 for `codemode.search`) needs a
live `requestedLimit` read first and changes schema prose.

Trigger: the Dec 26 Workers Logs read. Apply item 3.1's 5% rule to requests above 20, then lower
the public maximum or record "keep 50".

### Small contract gaps from the 2026-12-08 audit

Still true on `main` on 2026-12-22 ([retrospective ledger](rounds/2026-12-08-runtime-hardening-and-oauth.md)):

- `codemode.search` ignores a non-number `limit` and defaults to 10 (`src/executor/providers.ts`),
  while public `search` validates and defaults to 7. #726 changed that file for logging only and
  left this out, because it changes what model-written code sees. Fix it with the next
  model-facing change there.
- `WiderCandidate` rows still carry `signature` and output keys (`src/catalog/search.ts`); the audit
  asked to slim them. Measure the token cost before changing a model-facing shape.
- OAuth provider follow-ups for the next `@cloudflare/workers-oauth-provider` bump: tests and
  `docs/operations.md` pin the provider's `cimd:v2` key prefix under a caret range; no test covers
  refusal of a redirecting CIMD document or the wider `/register` grant-type handling; provider
  `console.warn` lines log the raw client-id URL outside the `logEvent` allowlist.

Done when: each ships in a reviewed change or is retired with a reason.

### Fix the remaining low findings from the retrospective review of four 2026-12-08 commits

`ac1b791c`, `d8807ca6`, `55930d86` and `b6f95c62` reached `main` with no review on file. Claude Opus 5.6
reviewed them as they stood at `807b3475` on 2026-12-22
([ledger](rounds/2026-12-22-evening-drift-and-cleanup.md)): all four pass, nothing needs a revert,
and each finding is low. #726 fixed C1 (notice escape), A2 (`/authorize` status) and B1
(detail-log cap). The reviewer reproduced each finding below except where noted.

- **D1, `eval/qa/execute-result.mjs`:** the shared eval parser strips terminal colour codes after
  the Worker has escaped markers, so a string result holding a marker split by a colour code is
  cut there, marked truncated, and can carry a forged artifact id into the evidence pack. The file
  feeds `qaImplementationSha256`; batch with another hash-moving change.
- **D2, same file:** the parser also ends the body at the plain guidance sentence that begins
  "Audit, incident, governance and standards-authorship claims", which the Worker does not
  escape, so a result quoting that sentence loses the text after it.
- **A3, `src/auth/workos.ts`:** the invalid-redirect check matches the provider's message text, and
  the repo test copies that text into a stub. Add one test through the real library so a reworded
  message fails a test instead of becoming an uncaught error. Found by reading, not reproduced.
  Checked for #726: provider 1.4.1 throws a plain `Error` there with no class or code, so the
  text match stays. Look again at the next provider bump.
- **A1, provider `console.warn`:** an unauthenticated `/authorize` with a CIMD `client_id` URL puts
  that URL and the fetch error into Workers Logs outside `logEvent` (the same gap as the OAuth
  follow-up in "Small contract gaps from the 2026-12-08 audit"). Check for a provider option
  before patching around it.
- **B2, `src/mcp/tools.ts` (batches):** only detail lines are capped; a batch of 100 `execute`
  messages could pass the Tail Worker size limit and lose the last events. Needs an authenticated
  caller; worst case not measured.
- **D3, `src/adapters/stellar-docs.ts`:** a failed anchor load turns a good Docs search into an
  error; falling back to the page URL would be safer. Found by reading, not reproduced.
- **Outside those commits, `src/executor/runner.ts`:** a failed import of the runner module is kept
  for the life of the isolate, so the retry the code sets up cannot work. Not reproduced.
- **From the #726 review, `src/mcp/tools.ts` and `src/demo/tools.ts` (lone notice after the cut):**
  the truncation notice is labelled only when it stands alone on its line, and the error cut can
  make it stand alone. A notice placed just before the cut with prose after it on the same line
  reaches the model unlabelled. Present before #726; lane and reviewer both reproduced it. Escape
  the shown text again after the cut.
- **From the #726 lane, `src/policy/truncate.ts` (escape window):** `EXECUTE_ERROR_ESCAPE_CHARS`
  assumes callers cut errors at `EXECUTE_ERROR_MAX_TOKENS` or less. `truncateErrorForModel` falls
  back to 6,000 tokens when given a cap below 1,000, which would show text past the escaped
  head. No production path passes one. Found by the lane; the reviewer confirmed it afterwards
  (a cap of 999 cuts at 24,000 characters). Clamp it when that function next changes.
- **From the #726 review, alerts:** anyone can now cause a 502 at `/authorize` with a `client_id`
  URL that cannot be fetched. An alert on 5xx responses should exclude `cimd_fetch_failed`.

Trigger: the next change to each file. Done when: each
ships in a reviewed change with a test, or is retired with a reason.

### Clarify the model-facing `codemode.describe` response shape

`codemode.describe` returns `{ ok: true, signature, inputSchema, ... }` at top level, while service
calls use `{ ok: true, data }`. One 2026-11-09 Playground check hit and recovered from reading
`spec.data.signature` ([record](../research/audits/2026-11-09-playground-product-decision.md)).

Held: single recovered failure does not justify a standalone model-facing eval. In `2197092f`,
`codemode.describe` made `outputSchema` opt-in (`{ includeOutputSchema: true }`) and
`codemode.search` inside `execute` (`src/executor/providers.ts`) gained `cardCaveat` propagation.
Default `codemode.describe(id)` now brings **52/53** exposed operations under the 24,000-char model
boundary (`wrangler.jsonc`); the sole remaining default exception is `lumenloop.documents_search` at
**31,384 chars** (`signature` 14,694 + retained `inputSchema` 8,599 + `description` 6,881; omitting
`inputSchema` would bring 53/53 under cap at 22,770 chars, but `inputSchema` carries validation
bounds not encoded in `signature`). Trigger: repeated `spec.data.*` shape errors, `codemodeHelpers.describe`
telemetry, or `codemode.describe` truncation spills in Playground/QA transcripts or production logs,
or the next measured change to `src/mcp/tools.ts`, `src/demo/tools.ts`, or `src/executor/providers.ts`.

Done when: one reviewed, measured change (docs or forward-only shape change) clarifies the shape.

### Triage the runtime and client gaps from the HackMeridian telemetry

Private evidence: `2026-10-26-hackmeridian` (`usage/README.md`), plus the
[2026-11-30 Workers Logs read](rounds/2026-11-30-observability-and-sdf-followups.md)
(`2026-11-23T20:45:00Z`–`2026-11-30T20:45:00Z`, `abr_level = 1`). Check each before fixing:

- **`recoveryHint`:** 2026-11-30 read confirmed `recoveryHint` is emitted on the large majority of
  successful (`ok = true`) `execute` calls (`conditional-alternatives` dominating, plus
  `detail-only` and `narrow-only`; zero on `ok = false` or zero-`ok`-op runs). Next: decide
  whether to test limiting `recoveryHint` to empty, thin, or conflicting results (model-facing
  change — requires measured verification before shipping) or record "no change". A 2026-12-08
  stress lane read the tuning-loop verdicts and advised keeping the checkpoint's detail sentence
  and the corroboration guard, and deferring the other modes to a paired QA
  ([retrospective ledger](rounds/2026-12-08-runtime-hardening-and-oauth.md)).
- **Client loops (2026-11-30 user-agent read; Copilot CLI 404 closed — zero observed):**
  - **Grok CLI 401 loop:** `grok-cli` logged low-volume `POST /mcp` `401`s with zero `200`s (no
    flood in this window, and low-volume `401`s alone cannot separate a retry loop from an
    uncompleted OAuth sign-in; `grok-connectors-manager` and `Grok` `/token` succeeded; local
    no-auth run in item 4.1 succeeded on protocol 2026-07-28, pointing at OAuth). Next: reproduce
    OAuth sign-in with Grok CLI against post-1.x production or record "no change".
  - **Browser CSRF mismatch on consent:** `auth_reject` (`303`, `CSRF token mismatch`) remained
    non-zero at very low volume. Next: reproduce multi-tab/stale-cookie consent submit against
    post-1.x production or record "no change".
  - **Refresh-token `/token` `400` retries:** `refresh-token-grant` `client_mismatch` and
    `refresh_token_mismatch` came predominantly from `Hermes-Agent` (with secondary `/token` `400`
    volume from `codex-mcp-client`; `grant_not_found` was not attributed to a specific client).
    Next: if elevated retries persist, join `/token` `400`s by `$metadata.rayId` to check whether
    `Hermes-Agent` changed client-ID form across the 1.x deploy, or record "no change" (server
    rejects stale credentials correctly).
  - **claude.ai `grant_not_found` after a second sign-in:** traced on 2026-12-08 to the OAuth
    provider revoking existing grants whenever a CIMD client completed another authorization, so
    a second claude.ai account or device revoked the first. Provider 1.4.1 (`51095065`) stops
    that ([retrospective ledger](rounds/2026-12-08-runtime-hardening-and-oauth.md)). Not recorded:
    that two claude.ai accounts coexist and refresh in production since. Next: on the Dec 26
    telemetry read, add one read-only `/token` query by client since the 1.4.1 deploy, and ask
    the owner whether the revoked account was reconnected.
- **Codex / Grok ergonomics ([item 4.1 RECORD.md](rounds/2026-11-16-next-phase/items/4.1/RECORD.md)):**
  Codex often relied on the catalogue line alone and sent `execute` without `code` in 3/24 rows.
  Test a stronger first instruction line or catalogue argument hint only as a measured
  routing/description change. Grok's 20,000-byte clip lost 0/61 answers (spend/time only).

Done when: each bullet has a merged fix or a recorded "no change" decision.

### Fix the `getChangelog` ranking trap for release questions

Raven lacks current npm/JSR/crates versions, latest OpenZeppelin stellar-contracts releases, and
`stellar-rpc` release dates; `search` also ranks `scout.getChangelog` (Scout's API log) above
`scout.searchResearch` (`source: "release"`). Owner decision 2 owns the release-source choice; this
item owns the ranking trap independently ("proceeds either way" in decision 2 means neither branch
resolves or blocks it).

Held: no measured demand in round item 3.1 (few first-place `scout.getChangelog` searches overall;
upper bound only since query text is not logged), the held general routing repair, and zero holdout
headroom in `eval/gates.json` (`holdout`: `top1` 7, `top3` 15, `top5` 16, `forbiddenCaptures` 9,
all at the measured boundary). Trigger: owner authorization for the general scoring repair
("Preserve structured routing intent across extraction caps and gate tiers"), an Owner decision 2
choice that adds a release source and revisits release-query routing, or production/query-log
evidence of release callers hitting `scout.getChangelog`.

Fix must be a general mechanism or description change (no operation-specific exception) passing
`npm run eval:routing -- --gate` with no holdout loss (tested on HackMeridian probes Q5, R23, R33,
R35).

Done when: the trap is fixed via a gated general change, and either the four probes pass or Owner
decision 2 leaves release data upstream and the request is filed in `improvements/`.

### Add a `projects_get` `cardCaveat` projection hint if coverage spills recur post-cutover

Live staging probes (2026-12-03) showed bare `lumenloop.projects_get.item` is 1.5K–2.7K chars
(well under the 24,000-char model boundary), whereas `include: ["coverage"]` alone is ~29.6K chars
and spills past the boundary.

Held: post-cutover, telemetry-triggered; no observed truncation failures yet. Trigger: post-cutover
production logs or QA runs showing repeated `projects_get` truncation spills from
`include: ["coverage"]`. Add a concise, routing-neutral `cardCaveat` advising projection and
revisit the `scripts/catalog-data/card-caveats.mjs` scope note.

Done when: a routing-neutral `cardCaveat` ships after a confirmed trigger, or post-cutover
telemetry shows no spill problem and this item is retired.

### Lumenloop NG post-launch follow-ups from the PR #604 cutover audit

The 2026-12-04 four-agent cutover audit (ledger [2026-12-03-lumenloop-ng-migration.md](rounds/2026-12-03-lumenloop-ng-migration.md))
cleared the NG launch; the 2026-12-08 follow-ups (bounded untrusted `didYouMean`/`data.next`,
`F3` Horizon/SCF checks, Varial alias override, and retirement of the paid `p11` confirmation
slice) were closed on 2026-12-08 (only the `p11` retirement is recorded in that ledger). Remaining
queued items:

- **Prefer `happenedOn` for event claims:** since 2026-12-22 `knowledge_get` and `knowledge_search`
  rows carry `happenedOn` (the day the event took place; null when unknown) beside the note's
  `date`. The catalog note in `scripts/description-notes.mjs` tells models to cite the note's
  date. The field was rare when it shipped (independent review of #722). Trigger: the field is
  common in `knowledge_search` rows, or an answer misdates an event from a note's `date`. The
  edit moves scored routing text, so compare the routing gate per row before accepting it.
- **Evidence-pack cleanup (next pack number; `3001c332` used `p11` for the notice and footer
  parser):** drop dead `match.passage.startOffset` on the next A/V-bearing QA
  run (see [2026-12-03-lumenloop-ng-migration.md](rounds/2026-12-03-lumenloop-ng-migration.md)).
- **Golden-truth check on `stellar.org/enterprise-fund/apply`:** the page is a live HTTP 200
  contact/application form (2026-12-04). The post-2.2c maintenance lane closed in #696 without
  naming it. It joins the next golden-maintenance lane as a named trigger only if a qualifying
  stale golden claim is identified (`golden-truth` skill).

Done when: each item ships in its own reviewed change, is filed, or is retired with a recorded
reason.

## Observability and retention

### Monitor cold-isolate memory terminations on `usage-health` alerts

The Nov 28 `17:02:11Z` producer `exception` was a cold-isolate `Error: Worker exceeded memory
limit.` surfacing while awaiting an `OAUTH_KV` lookup before Raven handler code ran (Nov 23
expired unread; zero recurrences inside the trailing 7-day windows on Nov 30 and Dec 8 — see
[2026-11-30 ledger](rounds/2026-11-30-observability-and-sdf-followups.md)).

The [2026-12-08 cold-boot audit](../research/audits/2026-12-08-cold-boot-and-runtime-leanness.md)
answered the module-scope heap question: production isolate memory stays well below the 128 MiB
ceiling with substantial headroom after PR `#644` (exact production quantiles are kept in
owner-controlled private storage; local module-scope retained heap is ~8.5–9.7 MiB). Cold-boot
startup work is tracked separately below.

Trigger: on any `usage-health` failed-invocation alert, read the producer trace in Workers Logs
within 7 days (`cf o11y telemetry query`, filtering `$workers.outcome` != `ok` and != `canceled`);
a second memory-limit termination investigates **per-request peaks** (buffered upstream bodies,
2 MiB artifact writes, full-catalog `structuredClone`, and occasional per-request spikes) rather
than static module-scope imports alone.

Done when: triggered peak-memory audit lands a fix, or trigger stays as a passive monitor.

### Reduce cold-boot startup CPU, eager data evaluation, and discovery blind spots

Source: [2026-12-08 cold-boot and runtime-leanness audit](../research/audits/2026-12-08-cold-boot-and-runtime-leanness.md)
(independent Fable, Astra, and Neon lanes on `2197092f` / deploy `307ce178`).

Pre-PR-1 baseline: production `startupCpuTimeUs` reached high-tail latencies hundreds of milliseconds
above Wrangler's warm-machine `82 ms` deploy readout (with a material share of invocations
cold-starting; exact production quantiles stay in owner-controlled private storage), dominated by V8
parsing the single `3.76 MB` JS file (~60 of 72 ms in Node harness). Cold boot eagerly evaluated
`catalog/manifest.json` (`920 KB`), 64 unused `zod/v4/locales/*` files (`269 KB`, dragged in by lazy
`@ai-sdk/*` named `z` imports), and `src/site.ts` + `src/demo/page.ts` (`128 KB`); `GET /` and
`GET /docs` ran full Zod catalog validation just to render 3 counts. Separately, `artifact_read`
omitted `ageMs` (needed for self-contained retention queries across the 7-day log window and wide
ABR-sampled scans) and `codemode.spec()` / `catalog()` / `describe()` emitted no dispatch telemetry.

Ordered PRs (no paid model run needed for PR 1 or PR 2; use the audit's stop rules):

1. **PR 1 — Telemetry + zero-risk deferrals (landed on `main`; free, zero model impact):**
   - Logged `ageMs` on `artifact_read` hits (`kind: "read" | "info"`) from `meta.createdAt` (omitted
     on misses, errors, and invalid/future timestamps).
   - Attached bounded `codemodeHelpers` dispatch counters (`spec`, `catalogFull`, `catalogCompact`,
     `describe`, `search`) to existing `execute` and `demo-execute` events.
   - Generated static `CATALOG_COUNTS` from `scripts/build-family-text.mjs` so `/` and `/docs` never
     read or validate the runtime catalog.
   - Folded `src/catalog/load.ts` into a single async `loadCatalog()` loader and deferred HTML
     templates (`src/site.ts`, `src/demo/page.ts`), `specs/super-spec.json` (`codemode.spec()`), and
     `src/adapters/stellar-docs-anchors.json` (Docs search anchor resolution).
   - Verified locally via all bare gates, `test:smoke`, static `esbuild` import-graph guard
     (`test/site-lazy-counts.test.ts`), and isolated offline `workerd` cold-boot smoke test
     (`test/smoke/cold-boot-lazy.test.ts`). Post-deploy check verified 2026-12-18: read-only
     `cf o11y telemetry query` (`preview: true`, Dec 12–18 UTC) confirmed numeric nonnegative
     `artifact_read.ageMs` on hits and integer `codemodeHelpers` counters on both `execute` and
     `demo-execute`.
2. **PR 2 — Wrangler Text modules (deployed in #694, see the [Dec 18 round](rounds/2026-12-18-startup-and-qa.md)):**
   - Closed 2026-12-22. The Dec 19 comparison across `261247a0`, `6650e2d9`, `7d87f532`, and
     `8cb30f52` found zero Worker runtime errors and no stop rule triggered; the production startup
     CPU effect stays inconclusive (cold-start share unmeasured). A per-invocation CPU-time read of
     `POST /mcp` on 2026-12-22 was inconclusive for first-use cost, which remains unmeasured in
     production. It found no outcomes other than `ok` or `canceled` and no invocation near the CPU
     limit, so the lead and adjudicator closed PR 2 on its decision rule. The owner approved merging the
     round but was not asked about PR 2 by name.
   - Accepted 2026-12-22 with first-use cost unmeasured: the owner delegated the decision to the
     lead ([ledger](rounds/2026-12-22-evening-drift-and-cleanup.md)). Stored logs cannot separate
     an isolate's first request from later ones, so the expiring pre-deploy window could not
     have settled it. Reopen only on a CPU-limit error or an invocation near the CPU limit.
3. **PR 3 — Telemetry-gated & owner-decision items (wait 14–30 days post-PR 1):**
   - Private aggregate coverage covers Dec 12–21 UTC (10 days captured at `abr_level = 1`, zero
     missing counters). Collect Dec 22–25 UTC on Dec 26 before treating the evidence as 14 complete
     days.
   - Bound how many current artifact hits a shorter R2 TTL (`1d` vs `7d`) would lose from
     `artifact_read.ageMs` (hit ages cannot measure latent demand beyond 7d because expired artifacts
     produce the same `ARTIFACT_NOT_FOUND` miss as nonexistent IDs; a 30-day extension requires
     separate miss-rate/expired evidence). Record keep or retire for the artifact store beside
     the TTL decision: the three 2026-12-08 audit lanes disagreed (keep and prove the benefit;
     conditional retire; keep with fixes and defer expansion, since current use could not support
     retirement) and nothing tracked decides it.
   - Decide `codemode.spec()` disposition from `codemodeHelpers.spec` (retire via ADR-0001 amendment
     only on near-zero organic use across MCP + Playground), or Playground preamble steering if
     `codemodeHelpers.catalogFull` paired with `resultOriginalChars` / `resultTruncated` confirms
     oversized full-catalog dumps (note `catalogFull` counts all non-compact dispatch attempts,
     including filtered/rejected calls; gated on Playground semantic eval per ADR-0008).
   - Decide whether to drop unused `@ai-sdk/google` (`176 KB`) or isolate `/playground/chat`
     (depends on owner decision vs auxiliary-Worker consolidation and `cs-010`).

Done when: each PR 3 sub-item is either shipped or closed with telemetry evidence (PR 1 post-deploy
log check verified 2026-12-18; PR 2 closed 2026-12-22).

### Keep 30 days of observability data, including queries and responses

Owner, 2026-11-18: "30 is an allowance, today we have 7. I'd like to convert to actually doing 30
everywhere. Do this work carefully, or plan for it maybe for now in TODO."

Current state: `/terms` (`src/site.ts`, "Operational and quality logs" and "Your choices";
counsel-owned, treated by the owner as a 30-day allowance) permits storing observability data,
"which may include the queries submitted and the responses returned, for 30 days, after which it is
deleted", with opt-out and account deletion on request. Production today keeps less:

- Workers Logs/traces/request metadata: ≤7 days (Cloudflare platform limit).
- AI Gateway request metadata: row-count policy (`docs/operations.md#data-retention`; payload
  collection off in `src/demo/model-config.ts`).
- No query or response text is logged (several TODO items assume this).
- R2 `stellar-raven-artifacts`: 7 days (result cache; whether to extend to 30 days is part of this
  design). D1 usage rows (13 months) and OAuth records do not change.

References: `docs/operations.md#data-retention`, `src/auth/retention.ts`, and
[`ideas/observability-r2-retention.md`](../ideas/observability-r2-retention.md).

Design study required before code (with Fable review and Codex frontier security review, since this
stores user content):

1. Transport & cost: Workers Logpush to an R2 bucket (30-day lifecycle) vs. tail consumer
   (`stellar-raven-usage`) writing to R2.
2. Capture set: `search` queries, `execute` code, capped tool responses (with artifact pointers),
   Playground turns. Never capture credentials or tokens (hard rule); also exclude emails and IPs
   (matching the usage-statistics promise unless the owner decides otherwise).
3. Opt-out: per-account flag keyed by hashed WorkOS subject, enforced in capture path with a test.
4. Deletion on request: delete one account's archive records by hashed subject.
5. Access: private bucket, read-only analysis tooling, never commit production data/counts.
6. Single retention constant in `src/auth/retention.ts`, enforced by bucket lifecycle and
   `test/retention.test.ts`.

Stays within `/terms` as written (no counsel review unless expanding beyond `/terms`).

Trigger: Owner decision 5 go (touches no dated-run files).

Done when: Raven's archive retains 30 days and deletes after 30 days (platform Workers Logs stay
≤7 days; AI Gateway stays on row-count policy), opt-out and per-account deletion are tested,
`docs/operations.md`, `src/auth/retention.ts`, `/terms`, and `usage/README.md` agree, TODO items
assuming no query logging are updated, the idea file is folded/deleted, and a day-31 read confirms
expiry.

## Eval instruments

### Method note: same-surface verdict noise, and the judge-tier cap

Standing note, not a task. Same-surface 50-row reruns differed on 17 rows (8 up, 9 down; 7/35 once
judge tier matched; [STEP-0-PRIME.md](rounds/2026-11-14-baseline-tuning/STEP-0-PRIME.md)), partly
from mismatched `--max-panel-cases` caps. Standing rules:

- Fix `--max-panel-cases` and the stability register across compared runs; report every changed
  row's tier and the tier-matched net beside the all-rows net.
- Treat changes inside the independent-flip null as noise (50 rows at 0.12–0.20 flip rate gives
  95th-percentile net 4–5; 0.34 gives 7); trace every moved row in its transcript before counting.
- Never read a single row's move as an effect.

Already enforced: `eval/qa/paired-verdict.mjs` (`comparisonProblems`) rejects mismatched
`tieringTuple` fields (`policy`, `judgePanel`, `stabilityThreshold`, `maxPanelCases`,
`maxPanelCasesSource`, `defaultPanelPolicy`, `stabilityRegisterSha256`) on cross-revision runs
(requiring ≥100 eligible rows for a statistical verdict), and `eval/qa/run-qa.mjs --judge-stored`
rejects mismatched `--max-panel-cases`. Remaining: sub-100 comparison paths
(`eval/qa/heldout-read.mjs`, `eval/qa/compare-architecture-ab.mjs`, manual 50-row reads) do not
enforce a matching tiering tuple, and no same-surface full-panel repeat (50+ rows, unlike loop 2's
17-row trial R) at a fixed tiering tuple on the current surface has measured the panel null directly.

Done when: either `heldout-read.mjs` and `compare-architecture-ab.mjs` enforce the full matching
`tieringTuple` and these rules move to `eval/EVALS.md`, or a same-surface full-panel repeat (50+
rows) at one fixed tiering tuple measures the null directly. Delete this note then.

### Build a subscription second judge on OpenCode when a decision needs one

One judge exists today: Claude Sonnet via Claude Code (`eval/qa/judge.mjs`; item 8.6 removed AI
Gateway judging). No current decision needs vendor diversity. Agentpc CLI checks (2026-11-18/19):

| CLI | Tool-blind? | Evidence |
|---|---|---|
| Codex (`0.169.0`) | No (unsupported) | Offline `codex debug prompt-input` still exposes `exec`, `wait`, `request_user_input`, `collaboration` with all `--disable` flags ([8.7 EXEC.md](rounds/2026-11-16-next-phase/items/8.7/EXEC.md)) |
| Grok (`1.0.88`) | No | Probe with `--tools ""`, `--deny 'mcp__*'` still executed `read_file` ([PROBE.md](rounds/2026-11-16-next-phase/items/8.7/probes/PROBE.md)); version change or non-empty allowlist needs a new pre-registered probe |
| OpenCode (`v2.3.0`) | Yes at execution boundary | `permission: {"*": "deny"}` resolves to deny-all in `opencode debug agents --standalone` (tool defs may still reach model) |

Trigger: a decision requiring a non-Claude judge (e.g., cross-arm dispute a second Claude family
cannot settle). Steps under a cap:
1. Run the [`eval/EVALS.md#model-call-billing`](../eval/EVALS.md#model-call-billing) OAuth probe
   for `openai` (ChatGPT) or `xai` (SuperGrok); confirm model via `opencode models --standalone`.
2. Define a `judge` agent with `permission: {"*": "deny"}`, verify via `opencode debug agents
   --standalone`, and run `--standalone -m <provider>/<model> --agent judge`.
3. Calibrate on the 7 `npm run eval:qa:selftest` fixtures.
4. Verify `opencode.db` has zero tool parts for the session after every run.

Done when: calibration passes with a clean after-run check, or the decision settles without it.

### Close the remaining claim-support gaps of judge pack p10

Pack `p10` (inherited from `p9`, [result-p9.md](rounds/2026-10-12-pack-p9/result-p9.md)) has known limits:

- **Long-list truncation:** an 85-row tag list clipped to 82 rows in the Nov 3 sweep
  ([ledger](rounds/2026-11-03-playground-model-sweep.md)); before another model-selection round,
  inspect the rendered pack and repair confirmed truncation.
- **Field/unit limits & probe losses:** Etherfuse 5/7 records, stablecoin issuers 41/42, ERC-8004
  0/2; 5 control rows lose 1–3 probes vs. p8; R8-1 sentence scope unresolved.
- **Capped-transcript vs. artifact gap:** agents read full payloads via `codemode.artifact.read`
  while judges see capped transcripts, leaving live aggregates ("N of M") unanchorable. Root fix: a
  gitignored per-stamp pre-cap evidence sidecar in `run-qa.mjs` preferred by the pack builder
  (runner + pack-version change; needs reviewed measurement).
- **Cited-text input check (from `fp-2026-11-12`):** the round harness called correctly quoted
  facts "fabricated" in ~2% of prototype `retrieve`/`read` answers and 0% of arm A (`search` +
  `execute`). `eval/qa/evidence-pack.mjs` omits source-basis blocks for `freshness: stable` cases,
  and non-`execute` sources had no block. Before revising `p9`/rubric, reviving a non-`execute`
  prototype, or if a cited-fact dispute appears on the committed QA judge, inspect the exact stored
  judge prompt to separate harness input, pack, and rubric causes (confirming disputes disappear
  without grading unsupported claims up).

Held: no pack revision is scheduled. Trigger: before another model-selection round (to inspect the
rendered pack and repair confirmed truncation), next deliberate `p10` revision, revival of a
non-`execute` prototype, or a cited-fact dispute on the committed judge.

Done when: a reviewed, measured later pack closes these gaps, or the owner accepts them as standing
`p10` limits.

### Decide whether a sourced summary error matches must-avoid "unsupported memory"

In review R8 (PR #264), 2/3 judges matched a misread directory status to must-avoid "Do NOT claim
unsupported memory is a source-supported current observation" (forcing `wrong` under rubric
`v2.11`), though saved evidence showed no memory. Separating misread sources from unsupported memory
is a judging-semantics change (paid 7-call self-test, independent review, paired re-judge).

Held: single historical row, not worth a standalone rubric change. Trigger: next deliberate revision
to rubric `v2.11` or judge pack `p10` (alongside "Close the remaining claim-support gaps of judge
pack p10"), or another judged run matching a sourced misread to unsupported memory.

Done when: a reviewed decision is recorded, with measurement if the rubric changes.

### Reconcile the QA answering prompt with out-of-scope goldens

`eval/qa/run-qa.mjs` asks for brief out-of-scope refusals, while goldens like
`q-edge-oos-solana-vs-aptos` and `q-raph-stolen-wallet-recovery` require decision support or
acknowledgment. The delegated 2026-10-01 adjudication keeps both
([record](rounds/2026-10-01-backlog-closeout/owner-adjudications.md), owner veto open).

Held: editing the prompt changes `qaImplementationSha256` and requires paid before/after
measurement. Trigger: owner veto of the 2026-10-01 adjudication, a prompt revision already moving
`qaImplementationSha256`, or repeated out-of-scope failures traced to the brief-refusal rule.

Done when: a reviewed decision measures a prompt change on out-of-scope cases or records why it
stays.

### Monitor Raven capability-boundary offers

Three reviewed QA cases offered a later Raven lookup by G-address or tx hash (unexposed).
Monitor-only by owner decision ([decisions](rounds/2026-09-03-owner-decisions.md),
[adjudications](rounds/2026-10-01-backlog-closeout/owner-adjudications.md)); any future fix must not
suppress public lookup guidance (`q-jutsu-check-account-history`).

Trigger: production occurrence, transcript attempting an account-scoped op, model-facing prose
advertising it, or a new distinct QA case. Reopens a free cause audit and reviewed plan (no extra
QA-prompt layer or case facts in prompts); paid diagnostics run under their own caps.

Done when: owner retires the monitor or a fired trigger reaches a reviewed resolution.

### Monitor Friendbot network-context synthesis

`q-edge-send-me-free-xlm` twice called Friendbot Testnet-only without a tool call (Docs distinguish
Testnet, Futurenet, and local Quickstart). Single-case repeats do not fire this monitor.

Trigger & done when: the same defect recurs in a second unrelated case (different question family
and primary service), a contract mismatch appears, or traces show the prompt asks for it. Record
recurrences with case ID, stamp, and transcript.

### Fix the re-baseline pointer in the routing gate's failure text

`eval/lib/gate-evidence.mjs` (`REBASELINE_POINTER`) sends a failed fingerprint check to "run-evals
skill, section 6". That skill has five workflow steps and none covers re-baselining; the
procedure in use is the routing step of the `live-drift-resolution` skill. Every `.mjs` file in
`eval/lib/` feeds `qaImplementationSha256` (`eval/qa/run-qa.mjs`), so a one-line fix there moves
the QA implementation hash.

Trigger: the next change that already moves that hash. Done when: the pointer names a section
that exists and describes the per-row comparison.

### Move the compiled case files into `eval/qa/compiled/`

`eval/qa/cases.json`, `sample.json`, and `tool-cases.json` sit where an unguarded `rg -g '*.json'`
can reach them (hooks block this only where active; see `eval/qa/README.md`, "Searching without
reading case text"). Moving them closes the hole (~30 references).

Trigger (priority 3): after every dated run and follow-up merges and `systemctl --user list-timers`
on agentpc shows no `raven-dated` or `raven-watchdog` unit (dated scripts and
`~/.local/share/raven-dated/` read current paths).

Done when: `rg -g '*.json'` from repo root reaches none of the three files, and hook + `.ignore`
tests are updated.

### Tag confirmation-only rows in the agent discovery runner and the agentic workflow

`eval/run-routing.mjs`, `eval/run-protocol-history.mjs` (`eval/lib/protocol-history-report.mjs`),
`eval/discovery/run-discovery.mjs`, and `eval/discovery/run-replay.mjs` import
`eval/lib/confirmation-only.mjs`. `eval/discovery/run-agent-discovery.mjs` (prints per-row stdout),
`eval/discovery/classify-misses.mjs` (stdout is `{ outPath, counts }` only; JSON writes untagged
`rows`), and `eval/agentic/{workflow-agentic-routing.js,capture-proxy.mjs,reconcile-capture.mjs}`
do not, though the confirmation-only rule
([`eval/routing-qa-overlap.json`](../eval/routing-qa-overlap.json) `$comment`,
[`eval/lib/confirmation-only.mjs`](../eval/lib/confirmation-only.mjs)) mandates counts-only
reporting.

Held: neither paid diagnostic is scheduled and `classify-misses.mjs` stdout is counts-only. Trigger:
before the next paid run of `run-agent-discovery.mjs` or the agentic workflow, or before inspecting
per-row `classify-misses.mjs` output (unless owner accepts the counts-only policy rule). Wire
`confirmation-only.mjs` fail-closed so listed rows print `confirmation-only`.

Done when: every runner replaying listed rows tags them, or owner accepts the counts-only policy rule.

### Bump the Playground catalog IDs when the AI Gateway lists a newer model

`DEMO_CATALOG_LATEST` in `src/demo/model-config.ts` pins exact AI Gateway IDs for Terra, Haiku, and
Grok (no provider offers a family alias).

Trigger: AI Gateway lists a newer Terra, Haiku, or Grok (owner: orchestrator on next catalog read).
Bump the constant and check `DEMO_ANTHROPIC_5X_MODEL` (matches gen 5 only; an unmatched Claude ID
silently drops adaptive thinking). Run the Playground gauntlet (`scripts/run-demo-model-gauntlet.mjs`; see
[`eval/EVALS.md#model-call-billing`](../eval/EVALS.md#model-call-billing)) first for any new
primary/fallback.

Done when: no trigger remains open (delete and re-add at next trigger).

### Test the keyless Docs search endpoint when Discovery misses recur

Docs pages advertise `https://developers.stellar.org/.well-known/search?q=`, which needs no key and
is unused by Raven. On 2026-12-22 it returned the expected page in the top 5 for all seven `sd-059`
queries, ranked SEP-7 ninth for the `sd-112` query, and missed both failing `sd-114` queries. That
is a small sample with no latency test.

Held: no backend change on this evidence. Trigger: `sd-059` stays unfixed after
`stellar/stellar-docs#3336` deploys, or the next Docs retrieval review. Then run the free retrieval
A/B in [`docs/stellar-docs.md`](../docs/stellar-docs.md) with a latency check.

Done when: the A/B is recorded and the endpoint is adopted, rejected, or filed upstream.

## Dependencies

### Move `wrangler`, `miniflare`, and `@cloudflare/vitest-plugin` together

Standing note. `@cloudflare/vitest-plugin` stopped pinning `wrangler` at 1.9.0, but `wrangler` and
the plugin each still pin `miniflare` exactly (the plugin also pins `esbuild` and `zod`).
`package.json` holds exact pins for `wrangler`, `miniflare`, and `esbuild` with no `overrides` (root
`zod` stays ranged, so a nested dev-only `zod` copy is expected while the plugin's pin trails root).
Move all three together, check the lockfile for exactly one `node_modules/workerd` entry, and check
`vitest` (`^5.1.0`) against the plugin's peer range (`^4.1.0 || ^5.0.0`). Never revert to deprecated
`@cloudflare/vitest-pool-workers` (breaks on `miniflare >= 5.20261103.0-beta`) or `overrides`. #612
cleared the #596 root audit to 0 vulnerabilities.

Done when: `wrangler` and the plugin stop pinning `miniflare` exactly. Delete this note then.

### Move the demo off the deprecated `workers-ai-provider`

`workers-ai-provider@4.0.1` is frozen and deprecated. Replacement `createAI` (`agents/models/ai-sdk`)
needs `agents >= 0.32.0` (met at `0.33.0`) but is blocked on `cs-010`
([cloudflare/agents#2809](https://github.com/cloudflare/agents/issues/2809)): string catalog models
drop `providerOptions.anthropic` (adaptive `thinking`/`effort`) on the binding `/run` path (repro in
`rounds/2026-11-03-demo-createai/repro/`, reproduced on `0.33.0`, `0.37.1`, and `0.38.0` on 2026-12-22). Owner decided (2026-11-03) not
to change transport. `createAI` also has no stream-resume opt-out (`cloudflare/agents#2790` closed
not-planned), so migration needs a reviewed decision covering stream resume.

Trigger: an `agents` release forwarding `providerOptions.anthropic` for `anthropic/*` catalog IDs.

Done when: `cs-010` repro passes, stream-resume decision is reviewed, `src/demo` and
`test/demo-{model-config,chat,eval-cost}.test.ts` drop `workers-ai-provider`, `npm run test:smoke` +
single-`workerd` + full Playground model runs pass, and `wai-001` closes via a reviewed lifecycle
decision (migration alone is not `fixed-upstream` evidence).

### Verify that xAI accepts the explicit tool `strict` field

Both Playground tools set `strict: false`, which reaches `DEMO_GROK_CONTROL_MODEL`'s
OpenAI-compatible transport unverified.

Trigger & done when: before the next Grok control-model lane, the gauntlet (`--models`) confirms xAI
accepts it, or a reviewed change omits `strict` for that transport.

## Deferred programs

### Execute Option C Phase B: post-Dec-11 prune and TypeScript-everywhere migration

Owner approved **Option C** (Node 24 + npm + Vitest + strict erasable TypeScript everywhere; Bun
rejected after the 2026-12-05 spike). **Phase A is complete** (`#629` `P2`, `#630` `T0`, `#631` `P0`,
`#632` `P1` — 168 uncited Tier A round files pruned); full decision, merged Phase A record, and
Phase B sequencing live in [2026-12-05-prune-and-ts-plan.md](rounds/2026-12-05-prune-and-ts-plan.md).

Trigger: all dated runs and follow-ups have merged and `systemctl --user list-timers` on
agentpc shows no `raven-dated` or `raven-watchdog` unit. PR #696 completed the register and
retired-finding work. The Dec 18 timer check was clear. Recheck after the Dec 28 SCF
deadline and any resulting follow-ups. Recompute deletion candidates against current citations.
Run Phase B waves
`P3`–`P4` (Tier B/C rounds prune), Priority 3 (`eval/qa/compiled/` case-file move, opening the QA
comparison epoch), and strict erasable TS migration waves `T1`–`T8` (including updating
`qaImplementationSha256` and deleting the three test-only `eval/qa/` helpers
`diagnose-stable-evidence.mjs`, `planning-text.mjs`, and `cluster-missing-facts.mjs` together with
`test/qa-stable-evidence.test.mjs`, `test/qa-planning-text.test.mjs`, and the
`cluster-missing-facts.mjs` entry in `test/quarantine-reader-rejection.test.ts` in QA epoch `T7`).

Done when: `P3`–`P4`, the `eval/qa/compiled/` move, and `T1`–`T8` merge with independent reviews and
green baseline/eval gates.

### Write ADRs for the per-origin OAuth design and the stellar.org admission

Neither has an ADR; living docs cite
[DESIGN.md](rounds/2026-11-16-next-phase/items/7.3/pr4-oauth/DESIGN.md) and #447.

Trigger (owner, 2026-11-18): next change to OAuth host model, callback allowlist, or the
`stellarOrg` source/admission. Done when: ADR is in `research/decisions/` and indexed.

### Keep `sources.locate` deferred

Deferred by owner (2026-08-28). Reopen rule:
[`ideas/source-delivery-ranked-references.md`](../ideas/source-delivery-ranked-references.md) §8.
Condition 3 needs live repository-recovery steering (does not exist); log incidents meeting
conditions 1, 2, and 4 in the Horizon monitor item without counting them until condition 3 holds.

Done when: full §8 trigger fires and owner approves a phase-0 study, or owner retires the program.

### Consider consolidating the auxiliary Workers

Three auxiliary Workers run beside `stellar-raven-codemode`: usage collector, usage report API, and
OpenAI domain challenge. Owner asked (2026-10-25) whether fewer would do. Answer before any change:

- Can the main Worker serve the report API and challenge on fixed routes without widening MCP, the
  sandbox, or D1 reach?
- Can a Worker be its own tail consumer? (Cite Cloudflare docs.)
- Does the collector's "no HTTP route" isolation (`usage/README.md`) hold if it absorbs the report
  API?
- What changes in `usage-health`, `scripts/check-usage-deployment.mjs`, fork setup, and
  `USAGE_REPORT_URL`?

Done when: owner accepts and ships a reviewed design note, or keeps the split and deletes this item.

### Revisit Lumenloop `projects_analytics_get`

Excluded as a name-only stub in `scripts/exposure.mjs` (#623) alongside `projects_tokens_history_get` when both reads required sign-in and were omitted from keyless discovery and keyless OpenAPI (`lumenloop/lumenloop-ng#5728`). On 2026-12-05, `lumenloop/lumenloop-ng#5754` fixed `anonymous_mcp: false` on `projects_analytics_get` (still sign-in-only) and `#5767` removed `projects_tokens_history_get` from the public API. On 2026-12-06, the Lumenloop `.dev` 471 drift refresh dropped `projects_tokens_history_get` from `inventory/lumenloop.json` (10 tools: 9 public + 1 stub) while retaining its name in `EXCLUDED_LUMENLOOP_OPS` as a retired-name emitted-text guard target.

Trigger: Lumen Loop lists `projects_analytics_get` in keyless discovery and keyless OpenAPI. Before admission, verify read-only/no-spend metadata, measure a multi-token project against the 24,000-character return boundary, retain upstream source credit, and demonstrate distinct daily-series coverage against Scout with zero routing or holdout regressions. Refs #623.

Done when: admitted via reviewed PR with passing routing/holdout gates, or explicitly kept excluded after keyless listing.

### Measure long-horizon codegen with Raven installed

No instrument exists; the only evidence is n=1
([2026-08-07 codegen partner report](../research/audits/2026-08-07-codegen-partner-report.md),
unattributed defects despite served guidance).

Trigger: partner's per-round bug report arrives, or owner funds a capped with- vs. without-Raven
codegen A/B against the partner taxonomy. Done when: a capped A/B attributes the defects or owner
retires the question.

## OpenAI plugin submission

### Obtain a written exception for the accepted two-tool endpoint

Package `0.1.2` submitted 2026-10-23; last recorded portal state is `In review` / `Not published`
with an unsent draft reply ([`plugins/openai/README.md`](../plugins/openai/README.md)). Check portal
and correspondence first; re-run the rehearsal because the trimmed surface changed tool descriptions.

Before publication, resolve publisher verification and privacy coverage (the `/terms` 30-day
allowance vs. 7-day metadata-only practice is tracked in "Keep 30 days of observability data,
including queries and responses"). After the final decision, revoke reviewer key
`openai-review-20261007`.

Done when: OpenAI grants the exceptions, or owner approves another approach.

### Remove the OpenAI domain verification Worker after approval

Trigger: OpenAI publishes the app or owner withdraws the submission. Confirm in the portal that the
challenge is no longer needed, then delete `stellar-raven-openai-verification` Worker + route,
delete `plugins/openai/domain-verification/`, and update `plugins/openai/{README,VERIFICATION}.md`.

Done when: Worker, route, and source are gone, and the published app passes portal connection checks
(or withdrawal is confirmed).

## Owner decisions

Each decision states the question and safe default. Record the answer in a round ledger or ADR, then
delete it here.

1. **Which source, if any, to test for facts no reached source holds.** Round item 1.3 classed every
   residual source gap ([CLASSIFICATION.md](rounds/2026-11-16-next-phase/items/1.3/CLASSIFICATION.md),
   [LEAVES.md](rounds/2026-11-16-next-phase/items/1.3/LEAVES.md)). Lumenloop ingested the NBU
   release (`01a25ea9-e3f0-791a-bca5-4dea128719cc`) and declined to publish a separate article
   (`ll-039`, `lumenloop/lumenloop-ng#5627#issuecomment-7677169187`), with curated knowledge note
   `01a23052-e65d-75c5-bc26-3857688d7c61` / revision `01a27041-4cbf-727a-a4ef-2a9fffa77d4f`
   surfacing the statement via `knowledge_search`;
   Pi Network does not earn a source and is not forwarded (owner, 2026-11-17). The
   remaining candidate is an other-chain source for XRP Ledger (`ecosystem.chain-comparisons`,
   xrpl.org). Pass bar: more correct answers and no more wrong ones. No query/answer logging means
   no measured demand (not absence); item 3.1 decides nothing here. Safe default: test none.
2. **Release and package-version data, and the Dashboard lumens API (decision 6(b)).** Options:
   upstream Scout request in `improvements/`, or a new host adapter (ADR-0003 exposure change). Safe
   default for release data: leave upstream and file the request. Safe default for Dashboard lumens
   API: do not add (no telemetry proxy; item 1.3 `sdf-mandate-holdings` shows it is unneeded for
   that fact). "Fix the `getChangelog` ranking trap for release questions" proceeds either way.
3. **The MCP Skills extension** (SEP-2640, MCP SDK 2.4; experimental `attach`). Could expose pinned
   ecosystem skills via native client skill listing/reading. ADR-0003 surface change: needs this
   decision, a design study, and a measured A/B. Safe default: not started.
4. **A production bearer credential for post-deploy checks**
   (`research/audits/2026-11-06-remaining-sweep/live-host-check.mjs`, skipped after 7.3 deploys
   because no prod bearer credential sits on Mac/agentpc). Only free check of both wire eras on all
   three hosts. Safe default: none (keep OAuth metadata, `/mcp` 401, and one connector `execute`).
5. **Keep 30 days of observability data, including queries and responses.** Whether to start the
   design study for 30-day retention and query/response capture ("Keep 30 days of observability
   data, including queries and responses"). `/terms` (counsel-owned, treated by the owner as a
   30-day allowance) permits storing observability data, "which may include the queries submitted
   and the responses returned", "for 30 days, after which it is deleted", with opt-out and account
   deletion on request; production keeps ≤7 days in Workers Logs (AI Gateway on row-count policy)
   and logs no query text. Safe default: not started (stay at 7 days, no query/response capture).

Owner-blocked actions that already have an item (no decision needed here):

- OpenAI portal check and reply: "Obtain a written exception for the accepted two-tool endpoint".
- `cs-006` contact authorization: "Improvements follow-up".
- Auxiliary-Workers question (2026-10-25): "Consider consolidating the auxiliary Workers".
