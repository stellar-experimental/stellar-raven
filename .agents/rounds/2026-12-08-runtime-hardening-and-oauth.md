# Runtime hardening, OAuth 1.4.1 and cold-boot deferrals — 2026-12-08

Retrospective. Written on 2026-12-22 by a Claude Fable 5.2 records lane from `git log`, the
gitignored folders `tmp/audit-2026-12-08/` and `tmp/cold-boot-2026-12-08/`, and extracted reviewer
reports; the lead spot-checked it against `main`. No ledger was kept on the day. "Report" below
means a file in those folders, never tracked. Both folders were archived outside the repo on
2026-12-22 (see [the cleanup ledger](2026-12-22-evening-drift-and-cleanup.md)).

## Scope
Twelve commits reached `main` on 2026-12-08 with no pull request (`gh api
repos/<repo>/commits/<sha>/pulls` is empty for each): `367ac237`, `a6a9d6f0`, `3001c332`,
`ac1b791c`, merge `2197092f`, `51095065`, `750ab74d`, `d8807ca6`, `4803bd0f`, `04f6a870`,
`55930d86`, `b6f95c62`. Four pieces of work: a three-lane audit with fixes, an OAuth provider
upgrade, cold-boot PR 1 of the tracked
[cold-boot audit](../../research/audits/2026-12-08-cold-boot-and-runtime-leanness.md), and a
telemetry cap. Out of scope: the cold-boot plan, which `.agents/TODO.md` tracks through PR 3.

## Lanes

| Lane | Model / Effort | Scope | Status |
|---|---|---|---|
| Audit: Fable | `claude-fable-5-2`, high (`fable-meta.json`) | `BRIEF.md`, read-only on `5de76918` | `fable-audit.md`, R0–R12 |
| Audit: Astra | Codex Astra, high (`run-astra.sh`; no meta file) | same brief | `astra-audit.md` |
| Audit: Neon | Gemini Neon via `agy`, high (`neon-meta.json` has no model id) | same brief | `neon-audit.md` |
| Stress 1–4 | Gemini Neon, high (`run-stress.sh`) | test the auditors' claims locally | `stress-<n>-report.md` |
| Hardening author | Gemini Neon (named only in the `run-review-astra.sh` prompt) | branch `audit/2026-12-08-runtime-hardening` | merged `2197092f` |
| Hardening review | Codex Astra, high | `367ac237`, `a6a9d6f0`, `3001c332` | REQUEST CHANGES three times |
| OAuth evaluation | `claude-fable-5-2` (extract of `tmp/eval-fable.md`) | `51095065` after deploy | PASS WITH FINDINGS |
| Cold-boot lanes | Fable, Astra `gpt-6.2-astra`, Neon `gemini-4-neon` (ids from the tracked audit) | `brief.md`, on `2197092f` | in the tracked audit |
| Full-session review | `claude-fable-5-2` (extract of `tmp/final-eval-2026-12-08/fable.md`) | `cab4660a` | REQUEST CHANGES (docs only) |

Inference: the audit-day Astra and Neon ids match the cold-boot ones. The authors of the OAuth,
cold-boot and telemetry commits are not recorded.

## Ledger
- **Audit.** All three kept the two-tool surface. Shared findings (reports): a thrown non-`Error`
  value returned as a successful `undefined`; a failed `codemode.artifact.read` still counted as
  artifact evidence; `codemode.describe` returned the types twice and overran the model boundary;
  `search` sent the same JSON twice on the wire. Workers Logs returned HTTP 403 to all three.
- **Stress lanes.** Confirmed both bugs. Lane 2: the duplicate search payload reached the model on
  Codex only. Lane 3: keep the EVIDENCE CHECKPOINT detail sentence and the corroboration guard,
  change the log, error and exact-row caps, add a leading truncation notice, set the execute
  timeout to 55 s, defer structural truncation to a paired QA.
- **`367ac237` (hardening).** Wraps submitted code so every throw fails
  (`wrapExecuteCodeForThrowSafety`, `src/executor/run.ts`); counts artifact hits apart from
  attempts; drops `structuredContent` from `search`; makes `outputSchema` opt-in on
  `codemode.describe`; adds `cardCaveat` to `codemode.search`; caps exact-row notices at five per
  execute; lowers the log and error budgets (`src/policy/truncate.ts`); adds the leading truncation
  line; sets `EXECUTE_TIMEOUT_MS` to 55 s; fixes the Playground prompt and search limit.
- **Reviews.** Astra on `367ac237`: REQUEST CHANGES, 3 blockers, 9 non-blocking, 3 nits
  (`review-astra.md`). `a6a9d6f0`: REQUEST CHANGES, 7 of 15 resolved (`re-review-a6a9d6f0.md`).
  `3001c332` also bumps the evidence pack to `p11`: REQUEST CHANGES, 7 of 9 pass
  (`re-review-3001c332.md`). `a6a9d6f0` and `3001c332` changed `SERVER_INSTRUCTIONS` and
  `EXECUTE_DESCRIPTION`. `ac1b791c` anchors the notice escape to line end, counts the whole
  exact-row page and caps footer markers at five; no report re-reviews it. Merged five minutes
  later as `2197092f`, deployed as `307ce178` (tracked audit, line 3).
- **QA.** The folder holds baseline and candidate run files (`qa-*`). This lane did not open them.
  No Markdown report states a verdict.
- **`51095065` (OAuth).** `@cloudflare/workers-oauth-provider` `^1.2.4` to `^1.4.1`. Root cause
  from the Fable evaluation: 1.2.4 revoked existing grants on every completed authorization. A
  CIMD client shares one published `client_id`, so a user who connected a second claude.ai account
  or device revoked the first grant, which then failed refresh with `grant_not_found`. 1.4.1
  defaults `revokeExistingGrants` to false for CIMD clients; Raven passes no override
  (`src/auth/workos.ts`). The new coexistence test fails on 1.2.4. Deployed as `0dd58d9d` before
  the required checks finished; they passed afterwards. Findings: M1 production coexistence not
  shown, M2 release sequencing, M3 a false sampling claim in the skill diff, N1–N8. The evaluation
  also noted that its brief cited an earlier Astra review of `51095065` that it could not find.
- **`750ab74d`, `4803bd0f` (docs).** Add the `cf o11y` workflow to the observability skill, the
  tracked cold-boot audit and its TODO. `4803bd0f` corrects M3: ingest sampling is 100%.
- **`d8807ca6` (CIMD callback).** Catches `CimdFetchError` on `/authorize` and `/callback`, maps
  `AuthorizationError` and an invalid redirect URI to client errors, adds a workerd CIMD smoke
  test, and documents operator revocation in `docs/operations.md`. Inference: this answers N3 and
  N5. No report reviews it; the full-session review read `cab4660a`, which does not contain it.
- **`04f6a870`, `55930d86` (cold boot).** `04f6a870` is `cab4660a` rebased: lazy catalog, site and
  spec loads, generated `CATALOG_COUNTS`, `artifact_read.ageMs`, `codemodeHelpers`. The Fable
  review found no code defect but one docs blocker: TODO and audit showed PR 1 as pending and the
  anchors deferral was dropped silently. `55930d86` rewrote both, deferred
  `stellar-docs-anchors.json`, folded the loaders into one and made the lazy test an import-graph
  guard. No report re-reviews `55930d86`.
- **`b6f95c62` (telemetry).** Caps per-call detail log lines at 40 per HTTP invocation
  (`SANDBOX_DETAIL_LOG_CAP`, `src/executor/providers.ts:70`) and logs `execute_detail_logs_capped`,
  so a Tail Worker trace is not truncated before the final `execute` event. No report covers it.
- **Also unledgered.** `#647` (`97d8fdad`): ADR-0005 records the Arm A retirement and
  `.agents/TODO.md` ("Lumenloop NG post-launch follow-ups") the Lumenloop follow-ups; its dual-audit script fixes have no ledger.
  `#658` (`1ff1fe58`, `/llms.txt`, `/.well-known/mcp.json`, favicon): an Opus 5.5 review approved
  it (session extract); no tracked file mentions it.

## Outcome
- All twelve commits are on `main`. Checked on 2026-12-22: the hardening, OAuth and PR 1 changes
  are in place at the cited paths. Cold-boot PR 1 and PR 2 are closed; PR 3 is in `.agents/TODO.md`.
- Reports that disagree with `main` today: Fable R7 calls the truncation deviation undocumented, but
  `.agents/rounds/2026-11-16-next-phase/items/6.1/PLAN.md` ("Deviation" table) gives a reason.
  `.agents/TODO.md` said the execute timeout stays 60 s while the code is 55 s; corrected on
  2026-12-22. Line numbers in the reports are stale.
- Open on 2026-12-22 and queued in `.agents/TODO.md` that day: the production check that two
  claude.ai accounts coexist and refresh; a decision on structural truncation; the public search
  maximum; the tool-description overlap; the 2026-12-08 client-limit re-check; the reused `p11`
  pack name; OAuth nits N2, N4, N6; the artifact-store decision. The deploy-after-checks rule went
  into `docs/operations.md`.
- No record exists of the hardening QA verdict. The retrospective review of `ac1b791c`,
  `d8807ca6`, `55930d86` and `b6f95c62` is in the cleanup ledger.
- Retained evidence: both folders, in `~/backups/raven-next-phase/tmp-archive-2026-12-22/` (owner
  only). `stress-2-report.md` and `stress-3-report.md` there are the only source for the open
  search-cap, client-limit and truncation items; keep them until those are dispositioned.
