# Startup and QA maintenance — 2026-12-18

## Scope

Base `04bc28e2`. The owner authorized the runtime and dated maintenance blocks, then release.
Subscription agents handled review. No model-calling evals, routing changes or posts to third-party repos.
The current TODO cites this ledger for the rollout, dated follow-up and split decision.

## Lanes

The lead coordinated fresh Rex children and isolated review sessions at high effort.
Independent Fable reviews used `claude-fable-5-2`. Sol inspected protected wording
as an assigned maintenance reviewer under the maintenance exception.

| Lane | Model | Work |
|---|---|---|
| raven-H, raven-V, raven-G | `gemini-4-neon` | Benchmark design, dependency assessment and corpus guide |
| raven-C, raven-S, raven-Q, raven-D | `gpt-6.3-astra` | Worker, split amendment, register maintenance and SCF |
| Local QA review | `gpt-6.2-sol` | Initial findings and corrected wording recheck |
| Lead | Astra | Integration, compact harness, npm lock generation and private telemetry |

## Ledger

### Worker

Wrangler 4.171.0 dry builds on Node 24.22.3 retained canonical JSON, runtime validation,
the compatibility date and locales. The only Vite loader hook is shared by both Vitest configs.
In clean checkouts run `npm ci`, CI placeholder type generation and `npm run build`. Compare with
`node scripts/measure-startup.mjs BASE/dist CANDIDATE/dist`. Use the same baseline twice first.
The harness alternates order over 25 pairs, each observation in a fresh process. It excludes
disk reads and times UTF-8 decoding through evaluation. It retains all three Text strings
through the heap read to include their cost even if workerd could defer it. Only the two directories are inputs.

| Local measure | Base | Text modules |
|---|---:|---:|
| Entry JS bytes | 3,808,623 | 2,393,839 |
| Total upload KiB | 3,719.36 | 3,772.92 |
| Total gzip KiB | 943.69 | 942.05 |
| Median startup ms | 115.26 | 100.04 |
| Median absolute deviation ms | 2.17 | 1.60 |
| Median retained heap delta bytes | 7,957,056 | 10,894,760 |

The initial proxy omitted Text decoding. Its 15.44% and independent 15.28% estimates
are superseded. The table uses the corrected harness on agentpc, Node 24.24.0, 16 cores,
load below 1 before and after. Both server hashes matched the Mac dry builds. Startup
improved 13.20% with a 0.35% same-build difference. Holding all Text strings cost 2.8 MiB
of additional heap in this proxy.
Total upload rose 1.44%. Both the 10% improvement floor and 5% upload growth cap held.
A separate 25-pair Node probe after tools/list observed first search at 21.29 vs 16.45 ms
and warm search at 2.76 vs 2.70 ms. These are local proxies. Offline workerd exercised
the emitted modules twice each for search, spec and a fixture-backed Docs anchor. It
confirmed first-use parsing and cache reuse. Rebuilding unchanged bytes preserves mtimes. Tool metadata stayed byte-identical.
Compare private production startup P90/P99 over matched 24-hour windows by script version
after deployment.

### Dated maintenance

- The assigned maintenance lane checked all members of 29 reopened entries. After stamping
  two further affected clusters it reviewed 64 distinct members across 121 memberships.
  The resulting 27 clusters, two numeric invariants and two date traps have review stamps.
  The lead verified 31 matching review stamps and zero open entries out of 96.
  The owner approved publication of the seven reviewed files. PR #696 merged as
  `a251cd66` with QA subtree `f913b89c` identical to the reviewed revision.
  Register sync alone cannot prove closure.
- Five retired findings checked against primary sources and resolution receipts. Provenance
  changed for sls-117 and sls-119, technical scope and provenance for sd-070. The linked
  sls-118 records remained supported. sk-027 linked only to a retirement record.
  The revised technical scope can affect grading across snapshots. The SCF recheck
  explicitly records the event trigger in two entries. The verdict covers dated consistency
  only. Sol requested narrower SDK scope and restoration of two dated observations.
  Astra addressed both findings, rechecking all nine distinct members of two affected
  entries. Sol passed the revised wording. Fable cleared the final dispositions against
  public evidence and sanitized reports. The merged tree regenerated cleanly.
  The two source-only updates preserve grading. The technical edit retains an existing
  length warning. Keep scores separate under the
  [comparability rules](../../eval/qa/README.md#grading--comparability).
- Separate guide review corrected the deleted QA policy link and routing compiler input
  description. Manual checks covered this guide outside docs lint. Retained the existing
  protected-path policy link. No evidence justified changing historic source attribution.
- The [SCF awards index](https://communityfund.stellar.org/awards) and
  [round detail](https://communityfund.stellar.org/awards/recxrSMYwAl8vcglg) still say Panel Review.
  An individual submission shows later progress. Tracks can differ, a submission revision
  cannot date a round transition, and mirrored award data is not independent corroboration.
  Empty lists carry no weight. Fable concurred with keeping the Dec 28 date. Re-probe by
  Dec 27 UTC and recheck any entries reopened by that edit.
- The dated re-probe ran at 2026-12-22T22:32Z (outcome A). The index and round detail now say
  Notification & Award Distribution, and the official
  [results post](https://medium.com/stellar-community/scf-46-build-award-results-c5d6d5c42880)
  of Dec 18 announces the awards, which resolves the conflict above. No round is in Submission
  and no SCF #47 is listed. Scout mirrors the index. The case moved to 2027-01-11 because no
  next date is published. Seven reopened entries were read in full and closed; zero are open.
- The Nov 23 18:16 UTC mtime matches Run 2.1. A blind dry run on agentpc returned no-op.
  No successor was created. The original v12 digest on both hosts remains
  `6a032d098ea9f8e4dadcfdd4599d610d1d2eca9d704d6bb1a30c7f71c144c85f`
  with 98/105/44 and no consumer changes. R-S2 cleared findings 1–4 after parser,
  diagnostic and test corrections. Node 24.22.3 on Mac and 24.24.0 on Linux passed all 52
  synthetic checks. Same-directory SHA-256 checks pinned the runner `b25e0416…4f6b`
  and helper `d144315d…9b08`. For notes 5–8 the lead verified no residue, same-day execution,
  aggregate-only reporting and the pinned membership check. Fresh final review passed.
- No dated or watchdog timers were present on agentpc. Recheck before Phase B after all
  dated follow-ups merge. The owner approved item 8.2 point 3 after #696 merged.

### Verification Worker

The nested verification lock changed independently. A scratch npm install with temporary
Vite 8.3.7 and pluginutils 1.0.1 pins and `--before 2026-11-10` followed by a lock-only
install with the original manifest reproduced blob `f92ea4a8` on clean tree `a5a65c75`.
The nested clean install, typecheck and build passed. The initial audit exited 1 with five
pre-existing high ws findings. The Vite critical is gone. The plugin pin is 2.0.0-beta.v.12 and 2.2.0 is the audit target. Fable reviewed the reproduction, audit delta and diff.

After #694 the stable Vite plugin 2.2.0 and CLI 1.2.0 cleared the remaining findings.
The old CLI expected build format v0 while the stable plugin emits v1. Upgrading both
resolved that mismatch and selected a single ws 8.23.1. Kept the CLI range policy and
committed the lock. No script uses the removed cf-vite binary or v0 path. The lock already
supplies zod 4.6.6. Fable reviewed the paired diff and the build and audit evidence.
Node 24.22.3 passed a clean nested install, typecheck, build and dependency graph check.
The built response matched source status, headers and body on GET, HEAD, POST, wrong host
and wrong path. Both audits including development dependencies were clean. No challenge,
routing or Worker source change.

### Observability

Private aggregate collection began with Dec 12 through Dec 17 UTC. The initial field
presence check could not establish 14 days of coverage. Dec 22 and Dec 26 are the next
read targets. Check collection boundaries, sampling, versions, missing counters and capped
detail lines before making an inference. Helper dispatches include filtered and rejected
attempts. Same-event truncation does not establish a cause, and organic traffic cannot be
isolated from these fields. No TTL, spec or prompt change is justified by this read.

## Outcome

The local Worker clears both thresholds. Fable closed the measurement and module findings.
The lead restored the full `src` watch after review to avoid stale development builds.
Repeated builds preserved the measured entry digest `c2712ff2…4520f`. The generated modules
stay ignored. Only the compact benchmark ships with the change.

Fable cleared the Dec 12–17 aggregate collection after a separate offline check of dates,
coverage, labels and both age bounds. The snapshot and its digest stay private. UTC boundary
inclusivity remains unverified. The owner switched all four checks to
[manual follow-up](https://github.com/stellar-experimental/stellar-raven/blob/b3c59c6811aacf55e5566b8e7b996920d12d4619/.agents/TODO.md#manual-follow-ups-for-december-2026) on Dec 18.
The lead stopped the waiting Rex jobs before they ran. Never combine alternate attempts.

The integrated QA candidate and the pinned review tree passed typecheck, 4,208 unit and
185 smoke tests, dry Worker build, docs lint, tree secret scan, offline eval self-test,
routing gate, QA compile, stale and floor lint and register sync. The MCP surface matched
the base byte for byte on the runtime change. Offline protocol history reported expired
sources on both builds. No scores were taken and no sources were repinned. The separate
release PRs #694, #695 and #696 passed CI before and after merge.

## Release

PR #694 deployed from `dbae9ff9` at 19:20 UTC. Cloudflare routed all traffic to `7d87f532`.
Wrangler reported 48 ms startup versus 64 ms on `6650e2d9`. The latter started at 17:48 UTC
and ran for only 92 minutes. Keep it separate from `261247a0` in the prior 24-hour window.
The first full comparison window ends 2026-12-19 at 19:20:26 UTC. Wrangler's reading
cannot establish production P90 or P99. Neither the prior 24 hours nor the new version's
first five minutes showed runtime errors in the private aggregates.

The usage postdeploy check, canonical site and health, both 308 aliases and all three
origin-specific MCP challenges passed. Live search, 56 spec paths and a Docs result
with a section anchor exercised the three modules. The scheduled skills canary returned a fresh
healthy verdict at `2026-12-18T20:07:40.201Z`. The site, health, redirects, MCP challenges
and domain verification response passed again after the refresh.

PR #695 deployed the separate OpenAI domain verification Worker from `c21cc1ad` as `abdab124`.
Live GET and HEAD responses and no-store policy matched the source. The main service and
its aliases passed again.

## Scout follow-up

The [November review](2026-11-30-observability-and-sdf-followups.md) left the cause of
`scout.getRepoTrust` misses open. On Dec 18 the documented sample and `stellar/stellar-core`
returned reports. A repository URL produced HTTP 400, an input error. An unindexed
synthetic owner/name repeatedly returned HTTP 404 classified as soft-empty. Historical
arguments were never logged, so these probes cannot attribute earlier misses.

Keep owner/name input and the current hint. It already scopes the miss to the index
and suggests a broader pass. There is no evidence to justify normalizing URLs or changing
the runtime. Fable concurred.

## Deferred guidance

After #696 the owner approved [item 8.2, point 3](2026-11-16-next-phase/items/8.2/RECONCILE.md).
The lead updated roles, posting authority, handoffs, verification guidance, source controls
and production KV instructions. The gauntlet sets per-run Wrangler overrides, so it needs
exclusive use of the server slot. The hook and all three ignore headers now point directly
to the search instructions. The opt-in and ignore entries are unchanged.

The update applied the `CLAUDE.md` prohibition, posting and role terms (O-10, O-27),
KV read guidance (O-30) and server exception (C-17). It clarified control samples,
handoffs, ID reservations, branch retention and independent review (O-32 through O-37).
Manifest guard names stayed next to their implementations. `AGENTS.md` now links the
exposure decision (O-38). B-13 points to the upstream PR rule. The filing skill routes
Raven scoping gaps to the repo queue. The golden-truth skill links the maintenance
exception and leaves lifecycle mechanics to code.

B-12 was superseded. Earlier cleanup had cut the outdated lint description (B-14),
the Solo rule (O-40) and the size preference. The proposed O-12 file split was declined.
The original audit described an 864-line QA guide. Only 24 lines remained, with operator
policy in `eval/EVALS.md` and mechanics in code. The maintenance exception now has its
own heading. Fable cleared the corrections in a second review.

`npm run docs:lint` and `./node_modules/.bin/vitest run test/case-search-guard.test.mjs test/case-search-ignore.test.mjs test/check-agent-docs.test.mjs`
passed, including 314 focused tests.

## December 19 & 22 telemetry follow-ups (recorded 2026-12-22)

**Dec 19 startup check.** Compared the 24 hours before and after the Dec 18 19:20:26 UTC deploy,
plus an extended read through Dec 21. Four versions were separated: `261247a0` and the 92-minute
`6650e2d9` before, `7d87f532` and `8cb30f52` after. The last carries the same Text-module runtime
with refreshed data. No Worker runtime errors appeared, excluding client cancellations.
Both new versions had lower P90 and P99 than `6650e2d9`, but that slice was short and followed a
fresh deploy. Against `261247a0`, P90 was higher and stayed higher in the extended window, while P99
showed no clear change. All-invocation quantiles mix cold-start share with cold-start cost, and
share was not measured. The production effect is inconclusive and the local 13.2% improvement is
neither confirmed nor refuted. First-use cost was not measured: the `search` timer does not
advance during CPU work. No stop rule triggered.

**Dec 22 aggregate check.** Collected Dec 18 through Dec 21 UTC with the same 16 definitions as
Dec 12–17. Timestamps are contiguous, all queries were unsampled, and version, counter and age
totals reconcile. Additivity held at one interior split. Exact endpoint inclusivity remains
unverified, with exposure limited to events on the boundary millisecond. Some detail lines were
capped, but artifact-read totals match the execution events. Ten of the 14 days are captured.
The Dec 26 collection remains due.

**PR 3 signals, no decision.** No artifact hit reached one day of age in either window.
`codemode.spec()` use was absent in the first window and rare in the second. Most Playground
executions were truncated in both windows, but none of those used the full catalog helper, so
this data does not support full-catalog dumps as the cause. Playground volume is small and
organic traffic cannot be isolated.

Independent adjudication by Claude Opus 5.6 (`claude-opus-5-6`, high effort) cleared both private
snapshots (`chmod 600` outside the repository) and reconciled all findings before recording here.
See [2026-12-22 round ledger](2026-12-22-drift-improvements-telemetry.md).

**PR 2 invocation CPU read (2026-12-22, closes PR 2).** Workers Logs keeps per-invocation CPU time.
The read covered successful `POST /mcp` invocations from Dec 15 18:00 UTC to Dec 22 16:00 UTC,
grouped by script version, at `abr_level = 1`. It compared the share of invocations above seven
CPU-time thresholds from 5 ms to 500 ms. Against `261247a0`, `7d87f532` had lower shares at every
threshold. `8cb30f52` had modestly higher shares at 25 ms and 50 ms and no clear increase at the
others. Its gap changed direction between days.

The result is inconclusive for first use. The read cannot separate an isolate's first request from
later ones, the request mix is uncontrolled, and PR 2 moved parsing into the first request by
design. First-use cost in production remains unmeasured. The local 25-pair probe above found a
faster first search.

PR 2 closes on the decision rule Opus 5.6 proposed without sight of the result: only CPU-limit
errors or invocations near the CPU limit reopen it. Neither appeared. No Worker invocation in the
window ended with an outcome other than `ok` or `canceled`, and none used more than 10 s of CPU.
The lead and adjudicator closed PR 2 with first-use cost unmeasured. The owner approved merging the
round but was not asked about PR 2 by name.
Raw output stays in owner-controlled private storage. The lead's first draft of this record
overstated the result; Opus's final review corrected it.
