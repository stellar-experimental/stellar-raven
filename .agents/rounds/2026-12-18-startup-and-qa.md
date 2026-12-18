# Startup and QA maintenance — 2026-12-18

## Scope

Base `04bc28e2`. The owner authorized the runtime and dated maintenance blocks. Use subscriptions
for repository work. No model-calling evals, routing changes, production writes or public posts.
The current TODO cites this ledger for the rollout, dated follow-up and split decision.

## Lanes

The lead coordinated fresh Rex children. All ran at high effort. Each independent review used
Claude Fable `claude-fable-5-2` in a separate session.

| Rex lane | Author | Work |
|---|---|---|
| raven-H, raven-V, raven-G | `gemini-4-neon` | Benchmark design, dependency assessment and corpus guide |
| raven-C, raven-S, raven-Q, raven-D | `gpt-6.3-astra` | Worker, split amendment, register maintenance and SCF |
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
after a separately authorized deployment.

### Dated maintenance

- The assigned maintenance lane checked all members of 29 reopened entries. After stamping
  two further affected clusters it reviewed 64 distinct members across 121 memberships.
  The resulting 27 clusters, two numeric invariants and two date traps have review stamps.
  The lead counted 31 matching review stamps and zero open entries out of 96 on the separate
  candidate `a0b92386`. The base still has 29 open. Register sync alone cannot prove closure.
- Five retired findings checked against primary sources and resolution receipts. Provenance
  changed for sls-117 and sls-119, technical scope and provenance for sd-070. The linked
  sls-118 records remained supported. sk-027 linked only to a retirement record.
  The revised technical scope can affect grading across snapshots. The SCF recheck
  explicitly records the event trigger in two entries. The verdict covers dated consistency
  only. Keep the latest edits separate until the revised text passes independent review.
- Separate guide review corrected the deleted QA policy link and routing compiler input
  description. Manual checks covered this guide outside docs lint. Retained the existing
  protected-path policy link. No evidence justified changing historic source attribution.
- The [SCF awards index](https://communityfund.stellar.org/awards) and
  [round detail](https://communityfund.stellar.org/awards/recxrSMYwAl8vcglg) still say Panel Review.
  An individual submission shows later progress. Tracks can differ, a submission revision
  cannot date a round transition, and mirrored award data is not independent corroboration.
  Empty lists carry no weight. Fable concurred with keeping the Dec 28 date. Re-probe by
  Dec 27 UTC and recheck any entries reopened by that edit.
- The Nov 23 18:16 UTC mtime matches Run 2.1. A blind dry run on agentpc returned no-op.
  No successor was created. The original v12 digest on both hosts remains
  `6a032d098ea9f8e4dadcfdd4599d610d1d2eca9d704d6bb1a30c7f71c144c85f`
  with 98/105/44 and no consumer changes. R-S2 cleared findings 1–4 after parser,
  diagnostic and test corrections. Node 24.22.3 on Mac and 24.24.0 on Linux passed all 52
  synthetic checks. Same-directory SHA-256 checks pinned the runner `b25e0416…4f6b`
  and helper `d144315d…9b08`. For notes 5–8 the lead verified no residue, same-day execution,
  aggregate-only reporting and the pinned membership check. Fresh final review passed.
- No dated or watchdog timers were present on agentpc. Recheck before Phase B after all
  dated follow-ups merge. Item 8.2 point 3 still needs owner approval.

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
inclusivity remains unverified. The Dec 22 and 26 checks are manual. Do not combine alternate
attempts at the same interval.

The local combined candidate passed typecheck, 4,208 unit and 185 smoke tests, the dry
Worker build, docs lint, the tree secret scan, improvements lint, eval self-test, routing
gate, QA compile, stale and floor lint, and register sync. The MCP surface matched the base
byte for byte. Offline protocol history reported expired sources on both builds. No scores
were taken and no sources were repinned. No remote CI, merge or deployment was attempted.
