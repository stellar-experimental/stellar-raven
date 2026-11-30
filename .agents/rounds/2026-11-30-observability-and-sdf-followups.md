# Observability, SDF follow-ups, and docs closeout — 2026-11-30

## Scope

- **Decisions covered.**
  1. Archive and clean up the finished dated-run `2.2a` worktree (`np-2.2a` / `agentpc/t2px`)
     after PR `#580` merged.
  2. Run Priority 2 observability checks (`npm run mcp-key` on `wrangler 4.164.0`, `Usage archive
     health` for Nov 23 and Nov 28–29, and Workers Logs queries for `EXECUTE_TIMEOUT_MS`,
     `auth_reject`/`oauth_error`, and `skill_read` shape distribution).
  3. Verify `eval/qa/corpus/live/live-digest-supplement-cases.json` against the ADR-0012 surface
     without `codemode.skill.run` or retired skills, and sync live documentation references.
  4. Run the paired live `eval:partner-docs` diagnostic against the ADR-0012 SDF-only baseline at
     `6c93a3ad` and measure baseline clipping and host-footer impact.
- **Explicitly held / not started.**
  - `workers-ai-provider` demo migration: blocked on `cs-010` (`cloudflare/agents#2809`, string
    catalog models drop `providerOptions.anthropic` on the binding `/run` path; also needs a
    reviewed stream-resume decision).
  - Canonical Docs search misroutes and `scout.getChangelog` ranking trap fixes: held on zero
    holdout headroom in `eval/gates.json` (`holdout`: `top1` 7, `top3` 15, `top5` 16,
    `forbiddenCaptures` 9 all sit at their boundaries) and the held general routing repair
    (per-query and operation-specific exceptions remain banned).
  - OpenAI plugin `0.1.2` submission: portal-gated (owner must check the OpenAI portal and
    correspondence first).
- **Smallest run, spend, and stop rule.** USD 0 and 0 model-calling eval runs across all lanes:
  read-only Cloudflare KV/D1/observability checks, offline QA/self-test verification on the
  maintenance-exception lane, and read-only live HTTP + local `wrangler dev` `execute` probes for
  `eval:partner-docs`. Stopped Workers Logs queries immediately on HTTP `403` rather than bypassing
  or probing alternate scopes.
- **Privacy boundary.** This ledger holds zero production counts, zero Ray IDs, zero account
  hashes, and zero API key names. Raw private observability figures are stored outside the repo at
  `~/Desktop/stellar-raven-aux-priv-evidence/2026-11-30-workers-logs-private.md` on the Mac (copied from `agentpc:/home/tyler/backups/2026-11-30-workers-logs-private.md`).

## Lanes

| lane | agent (model, effort) | terminal | write set | status |
|---|---|---|---|---|
| `np-2.2a` / `agentpc/t2px` cleanup | Orchestrator (Gemini 4 Neon, high, `kalepail-c3614nvxph-mbp/t477`) | `t477` | local backup bundle on `agentpc`; no tracked repo edits | complete |
| Priority 2 observability & remote KV/D1 pass | Gemini 4 Neon (`gemini-4-neon`, high) — default implementation/research tier (`AGENTS.md` routing table), detached at `6c93a3ad` | `agentpc/t2r1` (`obs-2026-11-30`) | read-only (`lane-obs.md` + private external evidence file) | complete (Workers Logs blocked on HTTP `403`) |
| `live-digest-supplement-v3` maintenance exception | Gemini 4 Neon (`gemini-4-neon`, high) — default implementation tier, under `eval/qa/README.md` Maintenance Exception | `agentpc/t2r2` (`digest-supp`) | `eval/qa/corpus/live/live-digest-supplement-cases.json`, `eval/self-test.mjs` (branch `eval/2026-11-30-digest-supplement-check`, commit `a8e0efe1`, merged as `#586` `c29ea5b6`) | complete |
| `live-digest-supplement-v3` independent review | Claude Fable (`claude-fable-5-2`, high) — documentation/API review tier, distinct from Gemini Neon author and orchestrator | `agentpc/t2r4` | read-only independent review | complete |
| Live paired `eval:partner-docs` diagnostic | Gemini 4 Neon (`gemini-4-neon`, high) — default execution/measurement tier | `agentpc/t2r3` (`partner-docs-2026-11-30`) | read-only (zero tracked edits; local ephemeral `wrangler dev` at `6c93a3ad`) | complete |
| Closeout docs, TODO, and round ledger | Gemini 4 Neon (`gemini-4-neon`, high) — default multi-file docs and records tier | `agentpc/t2r6` (`closeout-2026-11-30`) | `eval/qa/README.md`, `eval/EVALS.md`, `eval/qa/corpus/README.md`, `.agents/TODO.md`, this ledger | complete |
| Closeout independent review | Claude Fable (`claude-fable-5-2`, high) — next best docs/records tier since Gemini Neon was the author; findings fact-checked by orchestrator | `agentpc/t2r7` | read-only independent review (`R1`, `R3`, `S1` adopted; `R2` clarified with both Mac and `agentpc` paths) | complete |
| Unclipped `eval:partner-docs` & SDF owner rulings (A2, A3) | Gemini 4 Neon (`gemini-4-neon`, high) — default multi-file implementation/records tier | `partner-fix` (`eval/partner-docs-unclipped-and-sdf-rulings`) | `scripts/eval-partner-docs.mjs`, `test/partner-docs-eval.test.mjs`, `eval/partner-docs/README.md`, `eval/partner-docs/cases.schema.json`, `ecosystem-skills/README.md`, `research/decisions/0012-pin-only-official-sdf-skills-and-drop-skill-runners.md`, `.agents/TODO.md`, this ledger | complete |

## Ledger

### 2026-11-30 — `np-2.2a` / `agentpc/t2px` cleanup receipt

- Verified `np-2.2a` tip `9f314acb == PR #580 headRefOid` before cleanup.
- Created backup bundle at `agentpc:~/backups/raven-2026-11-30-np-2.2a.bundle` with SHA-256
  `7512d03687dce23ea85e57e71c9584fa40ba8fd4da3a9fe91d82443d58a8bfe7`.
- Preserved `agentpc` systemd timers (`raven-dated` / `raven-watchdog`) and
  `~/.local/state/raven-dated/` intact for upcoming runs `2.2b` (2026-12-01) and `2.2c` (2026-12-04).
- **Verdict:** Archived and cleaned up cleanly.

### 2026-11-30 — Priority 2 observability, D1 usage health, and remote `mcp-key` pass

- **Window checked:** `2026-11-23` through `2026-11-30T19:31Z` (detached at `6c93a3ad`). Raw
  private outputs stored outside the repo at
  `~/Desktop/stellar-raven-aux-priv-evidence/2026-11-30-workers-logs-private.md` on the Mac (copied from `agentpc:/home/tyler/backups/2026-11-30-workers-logs-private.md`).
- **`npm run mcp-key` on `wrangler 4.164.0`:** Verified installed CLI version `wrangler 4.164.0`.
  Ran read-only `npx wrangler kv key list --binding OAUTH_KV --remote --prefix raven:api-key:v1:`;
  stdout returned clean JSON (no banner noise) with shape
  `{ isArray: true, firstKeys: [ 'name' ], sampleTypes: { name: 'string' } }`, matching
  `scripts/mcp-key.mjs:75-79` (`JSON.parse`, `Array.isArray(listed)`, `entry?.name === key`).
  - **Verdict:** **PASS.** Remote `npm run mcp-key` is unblocked; closed in `.agents/TODO.md`.
- **`Usage archive health` (Nov 23 & Nov 28–29) via read-only remote D1 (`stellar-raven-usage`
  `usage_receipts`):**
  - Collector and D1 healthy: zero collector write-failure receipts (`collection_write_failure` /
    `failed_statements`), zero log-truncation receipts, zero missing-request-ID receipts, and zero
    resource-limit or internal-error outcomes (`exceededCpu`, `exceededMemory`, `exceededWallTime`,
    `internalError`, `aborted`).
  - Hourly producer canaries arrived continuously from `2026-11-28T00:07Z` through
    `2026-11-30T19:07Z` with no gaps.
  - Nov 23 alert (`2026-11-23T10:41:23Z`): confirmed as an isolated pre-deploy producer `exception`
    without recorded tool responses; no failed invocations followed deploy until Nov 28, confirming
    `Usage archive health` returned green after `2026-11-24T11:26Z` (now past 7-day Workers Logs
    retention).
  - Nov 28–29 alert (`2026-11-28T17:26Z`–`2026-11-29T16:26Z`): explained by an isolated producer
    (`stellar-raven-codemode`) `exception` receipt at `2026-11-28T17:02:11Z` without recorded tool
    responses, which held the rolling 24-hour `usage-health` check red through `2026-11-29T16:26Z`
    and cleared on its own before `2026-11-29T17:26Z`, with no failed invocations since.
  - **Verdict:** **Collector/D1 PASS (green).** Nov 23 recovery check closed; Nov 28 `17:02:11Z`
    producer stack-trace lookup waits on Workers Logs access before `2026-12-05T17:02Z`.
- **Workers Logs queries (`EXECUTE_TIMEOUT_MS`, `auth_reject`/`oauth_error`, `skill_read` shape,
  Nov 28 `17:02:11Z` exception stack trace):**
  - Both the Cloudflare MCP session (`cloudflare`) and the local Wrangler OAuth profile returned
    HTTP `403` / Unauthorized on `/workers/observability/telemetry/query` (and read-only
    observability endpoints) because neither carries `workers-observability.write` (or
    `workers-observability.read`).
  - **Verdict:** **BLOCKED.** Keep `EXECUTE_TIMEOUT_MS = 60s` and keep all three Workers Logs TODO
    items open until Cloudflare MCP is re-authorized with `workers-observability.write` or run with
    a scoped `CLOUDFLARE_API_TOKEN`.

### 2026-11-30 — `live-digest-supplement-v3` maintenance-exception verification and doc sync

- Under `eval/qa/README.md` Maintenance Exception on companion branch
  `eval/2026-11-30-digest-supplement-check` (commit `a8e0efe1` off `6c93a3ad`, merged as PR `#586` `c29ea5b6`), checked
  `eval/qa/corpus/live/live-digest-supplement-cases.json` against `catalog/manifest.json` after
  ADR-0012 / PR `#585`.
- **Finding:** Both cases (`q-live-digest-rwa-recent`, `q-live-digest-blend-coverage`) listed the
  retired skill ID `skills.lumenloop.stellar-ecosystem-digest` in `surface` (2 `lintSurface`
  errors). Neither case referenced `codemode.skill.run`, `skill_run`, or any retired skill ID in
  `tags`, `truth`, or judge-facing fields (0 ADR-0003 text leaks).
- **Change (`a8e0efe1`):**
  - `q-live-digest-rwa-recent`: `surface` → `["lumenloop.search_content_semantic"]`.
  - `q-live-digest-blend-coverage`: `surface` →
    `["lumenloop.find_content_by_entity", "lumenloop.find_content_about_project"]`.
  - Bumped contract `live-digest-supplement-v2` → `live-digest-supplement-v3` and updated
    `contractProvenance.caseContentDigest` (`a0e8ec59360c27d7acb50ff4ee76240cfc78c87e73204b1ecc458ce865e11900`
    → `5e82c47a00a9a86889871b6207cb8ef9f814d6b4325b351f05cc411b2397dae9`); every non-`surface` case
    field stayed byte-identical (`truth.verified` untouched, matching PR `#584`).
  - Updated `eval/self-test.mjs` contract and digest pin to `live-digest-supplement-v3`.
- **Verification on `a8e0efe1`:** `npm run eval:selftest` PASS; `npm run eval:qa:lint -- --stale
  --enforce-floors` PASS (`0 error(s), 99 warning(s)`); `--live-contract` lint PASS (`0 error(s),
  11 warning(s)`); direct `lintSurface` PASS (`0 errors`); 5 QA vitest files (120 tests) PASS;
  `npm run eval:qa:register -- --check` PASS; `npm run secrets:scan -- --tree` PASS. Independently
  reviewed by Claude Fable (`claude-fable-5-2`, high).
- **Closeout doc sync (`docs/2026-11-30-obs-and-sdf-followups`):** Updated live references from
  `live-digest-supplement-v2` to `live-digest-supplement-v3` in `eval/qa/README.md`,
  `eval/EVALS.md`, and `eval/qa/corpus/README.md` (preserving dated audit
  `research/audits/2026-07-11-super-corpus-design.md`), and removed the completed digest-supplement
  and PR `#584` (`0f009b8c`) two-case repair items from `.agents/TODO.md`.
- **Verdict:** **PASS.**

### 2026-11-30 — Live paired `eval:partner-docs` diagnostic at `6c93a3ad` (SDF-only baseline)

- Started an ephemeral local Worker at `6c93a3ad` via `wrangler dev` (cleanly terminated afterward;
  zero remaining `workerd` listeners), and ran both unmodified
  `npm run eval:partner-docs -- --raven-url http://localhost:<port>/mcp --timeout-ms 25000 --json`
  and a read-only same-fetch clipping/per-source probe. Cost: USD 0 (0 model calls).
- **Aggregate scores (12 cases, 96 fact groups; `baselineErrors: 0`, `fetchErrors: 0`,
  `independentCases: 4/4`; candidate `95/96 = 99.0%`, sole miss is documented sibling-page limit
  on `alchemy-stellar-balances`):**

  | scoring mode | all 12 cases (96) | 5 changed OZ cases (40) | all 6 OZ (48) | all 6 Alchemy (48) | delta vs. candidate | W / T / L | Phase 1 gate |
  |---|---:|---:|---:|---:|---:|:---:|:---:|
  | Official combined `execute` (incl. footers) | `29/96` (`30.2%`) | `8/40` (`20.0%`) | `10/48` (`20.8%`) | `19/48` (`39.6%`) | `+68.8 pp` | 12 / 0 / 0 | PASS |
  | Combined 24k-clipped (body only) | `27/96` (`28.1%`) | `8/40` (`20.0%`) | `10/48` (`20.8%`) | `17/48` (`35.4%`) | `+70.8 pp` | 12 / 0 / 0 | PASS |
  | Separate `execute` per source (24k/source, incl. footers) | `34/96` (`35.4%`) | `10/40` (`25.0%`) | `12/48` (`25.0%`) | `22/48` (`45.8%`) | `+63.5 pp` | 11 / 1 / 0 | PASS |
  | Separate `execute` per source (24k/source, body only) | `32/96` (`33.3%`) | `10/40` (`25.0%`) | `12/48` (`25.0%`) | `20/48` (`41.7%`) | `+65.6 pp` | 11 / 1 / 0 | PASS |
  | Unclipped union (body only) | `34/96` (`35.4%`) | `12/40` (`30.0%`) | `14/48` (`29.2%`) | `20/48` (`41.7%`) | `+63.5 pp` | 11 / 1 / 0 | PASS |

- **Per-case highlights on the 5 changed OpenZeppelin cases:**
  - `openzeppelin-stellar-suite`: `2/8` combined → `4/8` separate-24k → `6/8` unclipped
    (`skills.stellar-dev.standards#file:ecosystem.md`, 41,939 chars, was 100% dropped in combined
    mode and cut at 57.2% even solo).
  - `openzeppelin-smart-account`: `4/8` in all modes (`skills.stellar-dev.smart-contracts` was 100%
    dropped in combined mode but added no unique facts).
  - `openzeppelin-stellar-rwa`: `2/8` in all modes.
  - `openzeppelin-fee-abstraction-token-fees`: `0/8` in all modes (single-source Docs, unclipped).
  - `openzeppelin-sponsored-fee-token-scope-conflict`: `0/8` in all modes (second Docs source 100%
    dropped in combined mode, still `0/8` unclipped).
- **Two structural harness findings:**
  1. **Silent 24k clipping:** `10/12` cases (every multi-source case) exceeded the `24,000`-char
     `EXECUTE_MODEL_BOUNDARY_MAX_TOKENS` limit (`36,501`–`122,292` raw chars); `7/10` composed
     baseline cases dropped their final source 100% (`0%` kept), and `13/24` individual baseline
     sources exceed `24,000` chars alone. Meanwhile, the candidate arm fetches up to `256 KiB`/page
     unclipped. Note that `truncateForModel` replaces `--- TRUNCATED ---` with `--- SOURCE BASIS
     ---` (`src/executor/run.ts:618-621`).
  2. **Host-footer false match (`+2` inflation):** `scripts/eval-partner-docs.mjs` runs `matchFacts`
     over host-appended footers. `CORROBORATION_GUARD` (`src/policy/corroboration.ts:3`) contains
     `"its post-mortem"`, which `normalizeText` converts to `"post mortem"` and falsely matches
     `["POST"]` on `alchemy-stellar-transfers` and `alchemy-stellar-balances` whenever
     `scout.searchResearch` runs — even when 100% of Scout's payload was clipped.
- **Recommendation (held for owner decision in `.agents/TODO.md`):** Update
  `scripts/eval-partner-docs.mjs` to score composed baseline sources separately and unclipped
  (keeping `EXECUTE_MODEL_BOUNDARY_MAX_TOKENS = 6000` unchanged via in-sandbox projection/chunking
  or in-sandbox `matchFacts` with clip visibility) and strip host-appended footers
  (`--- SOURCE BASIS ---` / `--- SOURCE METADATA ---` / `CORROBORATION_GUARD`) before `matchFacts`.
- **Verdict:** **Phase 1 retrieval admission gate PASSES (`+63.5 pp` unclipped, `+68.8 pp` combined;
  `shipDecision: "do-not-ship-runtime-adapter"` unchanged).**

### 2026-11-30 — Closeout verification gates

Ran bare on `docs/2026-11-30-obs-and-sdf-followups` (all exited 0):

| command | result |
|---|---|
| `npm run secrets:scan -- --tree` | `Private usage file boundary passed` + `secret-scan: clean — scanned all tracked files.` |
| `npm run eval:qa:lint -- --stale --enforce-floors` | `0 error(s), 99 warning(s)` |
| `npm run improvements:lint` | `improvements lint ok (80 findings)` |
| `git diff --check` | clean (exit 0) |

### 2026-11-30 — Owner rulings (A2, A3) and unclipped/footer-stripped `eval:partner-docs` update

The owner resolved all three remaining items under `## SDF-only skills follow-ups` on 2026-11-30:

- **A2 (Holdout retirement rule accepted):** Accepted the mechanical holdout retirement rule
  strictly for confirmed, owner-approved exposure removals while keeping unexpected or ambiguous
  bindings failing. Updated `ecosystem-skills/README.md` ("Frozen holdout rows") and
  `research/decisions/0012-pin-only-official-sdf-skills-and-drop-skill-runners.md`.
- **A3 (Nine unpinned-skill findings kept passively):** Keep `sk-004`, `sk-005`, `sk-007`, `sk-030`
  (`lumenloop/lumenloop-skills`), `sk-014`, `sk-015`, `sk-022` (`OpenZeppelin/openzeppelin-skills`),
  and `sk-025`, `sk-029` (`Trustless-Work/trustlesswork-skill`) passively as `reported-upstream`
  courtesy reports with no upstream comments (`npm run improvements:lint` stays green).
- **Unclipped, footer-stripped `eval:partner-docs` (`eval/partner-docs-unclipped-and-sdf-rulings`):**
  - Updated `scripts/eval-partner-docs.mjs` so each baseline source executes in its own `execute`
    call and scores `matchFacts` inside the sandbox over the unclipped source payload (keeping
    `EXECUTE_MODEL_BOUNDARY_MAX_TOKENS` untouched), unions matched facts across sources, strips
    host-appended footers (`--- SOURCE BASIS ---`, `--- SOURCE METADATA ---`,
    `--- CANDIDATE EVIDENCE ---`, `CORROBORATION_GUARD`, etc.) via `stripHostFooters` before
    parsing/scoring, and records per-source `rawChars` and `exceeds24k` in `row.baseline.sources`
    (with `summary.baselineSourcesExceeding24k`). Updated `eval/partner-docs/README.md`,
    `eval/partner-docs/cases.schema.json`, and `test/partner-docs-eval.test.mjs`.
  - **Live paired verification (ephemeral local `wrangler dev`, USD 0 / 0 model calls, 0 remaining
    `workerd` listeners):**
    - `baselineCases: 12`, `baselineErrors: 0`, `fetchErrors: 0`, `independentCases: 4/4`,
      `baselineSourcesExceeding24k: 14` (of 24 individual baseline sources).
    - **Baseline recall:** `34/96` (`35.4%`) — 5 changed OZ cases `12/40` (`30.0%`), all 6 OZ
      `14/48` (`29.2%`), all 6 Alchemy `20/48` (`41.7%`). Zero footer false matches (`["POST"]`
      `matched: false` on both `alchemy-stellar-transfers` and `alchemy-stellar-balances`).
    - **Candidate recall:** `95/96` (`99.0%`); **delta:** `+63.5 pp`; **W / T / L:** `11 / 1 / 0`;
      **Phase 1 retrieval admission gate:** **PASS** (`shipDecision: "do-not-ship-runtime-adapter"`).
- **`.agents/TODO.md`:** Deleted all three closed items and removed the now-empty
  `## SDF-only skills follow-ups` section.

## Outcome

- **`np-2.2a` / `agentpc/t2px`:** Archived (`agentpc:~/backups/raven-2026-11-30-np-2.2a.bundle`,
  SHA-256 `7512d03687dce23ea85e57e71c9584fa40ba8fd4da3a9fe91d82443d58a8bfe7`, `9f314acb == PR #580
  headRefOid`) with `agentpc` dated timers and `~/.local/state/raven-dated/` preserved.
- **Priority 2 observability:** `npm run mcp-key` on `wrangler 4.164.0` PASS (closed in
  `.agents/TODO.md`). Remote D1 `usage_receipts` confirmed healthy for Nov 23 and Nov 28–29 (both
  isolated producer `exception`s, continuous canaries, zero collector write failures). Workers Logs
  queries (`EXECUTE_TIMEOUT_MS`, `auth_reject`/`oauth_error`, `skill_read` shape, and Nov 28
  `17:02:11Z` exception stack trace — recoverable until `2026-12-05T17:02Z`) remain open in
  `.agents/TODO.md` Priority 2 pending `workers-observability.write` authorization. Raw private
  figures stay outside the repo at
  `~/Desktop/stellar-raven-aux-priv-evidence/2026-11-30-workers-logs-private.md` on the Mac (copied from `agentpc:/home/tyler/backups/2026-11-30-workers-logs-private.md`).
- **SDF-only skills follow-ups (all closed; `## SDF-only skills follow-ups` removed from `.agents/TODO.md`):**
  - PR `#584` (`0f009b8c`) two-case repair closed.
  - `live-digest-supplement-v3` (PR `#586`, `c29ea5b6`; pre-merge `a8e0efe1`, Claude Fable reviewed)
    closed, with live doc references synced in `eval/qa/README.md`, `eval/EVALS.md`, and
    `eval/qa/corpus/README.md`.
  - Holdout mechanical retirement rule accepted by owner on 2026-11-30 (A2;
    `ecosystem-skills/README.md` and `ADR-0012` updated).
  - Nine upstream findings on unpinned skill sources (`sk-004`, `sk-005`, `sk-007`, `sk-030`,
    `sk-014`, `sk-015`, `sk-022`, `sk-025`, `sk-029`) kept passively as `reported-upstream`
    courtesy reports with no upstream comments (A3).
  - `scripts/eval-partner-docs.mjs` updated for separate per-source unclipped scoring and
    host-footer stripping, with live paired verification PASS (`34/96` = `35.4%` baseline, 5 changed
    OZ `12/40` = `30.0%`, candidate `95/96` = `99.0%`, `+63.5 pp`, `11/1/0`, `0` baseline errors,
    `0` footer false matches, `14/24` sources `>24k`).
- **Held/blocked items unchanged:** `workers-ai-provider` (blocked on `cs-010`), Docs/`getChangelog`
  routing fixes (held on zero holdout headroom), and OpenAI `0.1.2` (portal-gated).
