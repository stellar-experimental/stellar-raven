# Drift, improvements, and December telemetry round — 2026-12-22

## Scope

Base `main` (`6299c845`). Covers everything currently triggered and actionable on 2026-12-22:
- **Lane A (Live drift `#704`–`#708` + Horizon monitor):** Refresh Stellar Docs inventory/titles/anchors
  (`#705`–`#707`), `stellar-dev` skill pin (`#708`: `5ced167888cc` → `514f18d04a01`), evaluate
  Lumenloop `#704`, and run the drift-triggered Horizon protocol-ceiling monitor.
- **Lane B (Improvements pipeline):** Run `npm run improvements:probes`, inspect upstream status
  across active `reported-upstream` / `verified` findings, verify candidate fixes live, record
  recurrences, and draft (unposted) upstream verification comments for owner approval.
- **Lane C (Todoist / `.agents/TODO.md` Dec 19 & Dec 22 telemetry follow-ups):** Collect private
  Cloudflare startup CPU comparison (`Dec 17 19:20:26Z`–`Dec 19 19:20:26Z` + extended through Dec 21)
  and Dec 18–21 UTC private aggregates under `~/backups/` (`chmod 600`), keeping raw production
  figures strictly outside the repository.

Deliberately out of scope: Dec 26 & Dec 27 manual follow-ups, Phase B (`P3`–`P4`,
`eval/qa/compiled/`, `T1`–`T8`, held until after the Dec 28 SCF follow-up), paid model-calling evals,
unapproved external GitHub posts/PRs, and protected QA case files under `eval/qa/corpus/`.

## Lanes

| Lane | Role | Agent (resolved model, effort) | Write set | Status |
|---|---|---|---|---|
| Lane A | Author | Rex Claude Opus (`claude-opus-5-6`, high) | Worktree `wt-raven-drift-20261222` (`#704`–`#708` + Horizon) | Complete; stopped at routing gate on `#704` |
| Lane B | Author | Rex Claude Opus (`claude-opus-5-6`, high) | Worktree `wt-raven-impr-20261222` (`improvements/`, commit `95d5b4f6`) | Complete |
| Lane C | Author | Lead Gemini Neon (`gemini-4-neon`, high; replaced stalled Rex Neon pane) | Private `~/backups/raven-startup-20261218/`, `~/backups/raven-pr1-windows/`, sanitized `tmp/dec22-reports/lane-c.md` | Complete |
| Review A/B | Adjudicator | Rex Gemini Neon (`gemini-4-neon`, high) | Read-only review of Lanes A & B + independent live repros for `cs-013`, `sd-074`, `#708` | Complete (`PIN-REVIEW` **APPROVE**; `#704` **HOLD FOR OWNER** Option B; Lane B **PASS WITH FINDINGS**; `cs-013` & `sd-074` **CONFIRMED FIXED LIVE**) |
| Review C | Adjudicator | Rex Claude Opus (`claude-opus-5-6`, high) | Read-only audit of private snapshots + sanitized report | Complete (**PASS WITH FINDINGS**; S1–S6 & L1–L5 reconciled; raw transcript deleted) |

## Ledger

### Lane A — Live drift (`#705`, `#706`, `#707`, `#708`) & Horizon monitor; `#704` held

- **Integrated zero-regression drift (`#705`–`#708`):**
  - `inventory/stellar-docs.json` & `inventory/stellar-docs-titles.json` (`#705`, `#707`): `991 -> 993`
    pages (`/llms.txt` `190 -> 192`; added `/meetings/2026/12/17` and `/meetings/2026/12/17/varial`,
    zero catalog keyword changes).
  - `src/adapters/stellar-docs-anchors.json` (`#706`): `988 -> 990` pages, `4,470` headings, `77`
    ambiguous headings.
  - `ecosystem-skills` (`#708`): pinned `stellar-dev` `5ced167888cc` → `514f18d04a01`
    (`sel:604323e776c0`), changing only `skills/standards/ecosystem.md` (+9 lines, TroqPay listing).
    `node scripts/check-pin-review.mjs --base main` and `node scripts/check-mirrors.mjs --fetch`
    exited `0`. Independently approved by Gemini Neon in `ecosystem-skills/PIN-REVIEW.md`.
  - **Routing proof & re-baseline decision:** Rebuilt `catalog/manifest.json` (`65c6b82e7f78`) and
    `specs/super-spec.json` (`56` paths; `searchable-projection` `97a0635a12aa` and
    `operation-records` `95f9d93308ae` unchanged). Compared against `6299c845` (`a14020cfdd65`)
    across all `514` rows by serialized lane hashes without opening holdout or confirmation-only
    rows: `legacy` (`a527b34100b9`), `extended` (`21948255bdd5`), `skills` (`8e0a1be7ad4e`),
    `holdout` (`624820e6b894`), `protocolHistory` (`f3e55d58ad36`), and `overlay` (`a3ef089da6a1`)
    are bit-for-bit identical. Updated `eval/gates.json` fingerprint (`a14020cfdd65` → `65c6b82e7f78`)
    with thresholds and `acceptedTotals` unchanged.
- **Held pending owner decision (`#704` Lumenloop):**
  - Upstream added `"program narrows to one of scf, enterprise_fund, sdf_grant, sdf_treasury."` to
    `lumenloop.funding_search` (`breaking: false`, zero schema type/enum changes). Both Opus and
    Neon isolated `"of"` (entering the 60% unfiltered coverage gate and reverse-prefix matching
    `"offer"`) as causing 3 routing losses (`legacy` top1 `237 -> 236`, `card@5` `124 -> 123`,
    `extended` top1 `100 -> 99`; `holdout`/`skills`/`protocolHistory` unchanged; all numeric gate
    floors still pass). Held `#704` per Option (B) adjudication; `wt-raven-drift-20261222` retains
    the full `#704` diff if the owner prefers Option (A).
- **New upstream move noted (separate owner decision):**
  - `stellar/stellar-dev-skill` merged PR `#212` (`a7a2c6b7774a`, adding `skills/post-quantum`) and
    PR `#215` (`19f29c34d61f`, merged `619c764dd587`, plugin `2.0.0`, renaming all 9 skill folders
    to `skills/stellar-*`). Requires owner decisions on Raven catalog ID strategy and
    `stellar-post-quantum` exposure before re-pinning past `514f18d04a01`.
- **Horizon protocol-ceiling monitor (PASS, 2026-12-22):**
  - Direct `scout.explainRepo` on `stellar/stellar-horizon` returned `MaxSupportedProtocolVersion = 30`,
    `generatedAt` `2026-12-22T14:56:26.598Z`, `scannedRef` `21c946cd565710f45a1f4bf513df8e25d6e5e3ef`,
    `answerSource` `stellarlight-code-scan`; independently confirmed against
    `internal/ingest/main.go#L38` at `21c946cd`. Recorded in `.agents/TODO.md`.

### Lane B — Improvements pipeline (`95d5b4f6`)

- `npm run improvements:probes`: 9 recurring (`cs-004`, `cs-005`, `cs-006`, `cs-007`, `sk-005`,
  `sk-007`, `sk-014`, `sk-015`, `sk-022`), 0 fixed-candidate, 0 inconclusive, 0 errors.
- Recorded 2026-12-22 live check recurrences on `cs-001` (`@cloudflare/codemode@0.5.11`), `cs-010`
  (`agents@0.38.0`), `cs-013` (`0.5.11` fix observed), `sd-074` (`#2708` + `#3330` deployed), and
  `sd-081` (`@stellar/stellar-sdk@17.5.0`), and regenerated `improvements/INDEX.md`.
- **Confirmed fixed live by BOTH Claude Opus 5.6 and Gemini Neon:**
  - `cs-013` (`cloudflare/agents#4089` / PR `#4092`, shipped in `@cloudflare/codemode@0.5.11`):
    paired workerd/Miniflare 4 repro confirms `throw ""` and `throw new Error("")` return errors
    while preserving logs, and `return undefined` remains error-free. Unstringifiable throws
    (`Object.create(null)`, throwing `toString`/`message` getters) still reject `execute()`, so
    Raven keeps `wrapExecuteCodeForThrowSafety`.
  - `sd-074` (`stellar/stellar-docs` PR `#2708` + `#3330`): `/docs/tools/scaffold-stellar` returns
    308 → `/docs/tools/stellar-scaffold`; both deployed `.md` pages have zero `environments.toml`
    occurrences and `hello-world-frontend.md` references `scaffold.yml`.
- **Reconciled review findings (`S1`, `L3`):** updated the `sd-074` comment draft to credit `#3330`
  alongside `#2708`, and noted the exact catch expression (`packages/codemode/src/executor.ts:538`)
  for optional `cs-014`. Both findings remain `reported-upstream` pending owner approval to post
  verification comments and run `npm run improvements:resolve`.

### Lane C — Dec 19 & Dec 22 telemetry follow-ups

- Collected private snapshots under `~/backups/` (`chmod 600`):
  - `~/backups/raven-startup-20261218/2026-12-19-comparison.json` (SHA-256 `9d4a05f9…efa082d`)
  - `~/backups/raven-pr1-windows/2026-12-18_2026-12-22.json` (SHA-256 `6bce6dc0…07f3154`; all 16
    measures `abr_level = 1`, contiguous with Dec 12–17, interior additivity verified).
- Independent Claude Opus 5.6 adjudication (`PASS WITH FINDINGS`, 0 Blocking, 6 Should-fix, 5 Low):
  all findings reconciled — adopted Opus's exact replacement prose in
  `.agents/rounds/2026-12-18-startup-and-qa.md`, removed the exact P90 wording from `lane-c.md`,
  deleted the raw `tmp/dec22-reports/review-c.jsonl` transcript (`S6`), kept the parent PR 2 item
  open in `.agents/TODO.md` (first-use cost unmeasured), removed the Dec 19 & Dec 22 manual
  follow-ups from `.agents/TODO.md`, and completed both Todoist tasks.

## Verification

All bare verification commands run on `chore/dec22-round-sync`:

| Command | Exit | Result |
|---|---:|---|
| `npm run typecheck` | 0 | All 4 tsconfig projects passed |
| `npm test` | 0 | 4,208 tests in 173 files passed |
| `npm run test:smoke` | 0 | 185 tests in 10 files passed |
| `npm run build` | 0 | Wrangler dry-run passed (`3775.51 KiB` / `943.05 KiB` gzip) |
| `npm run eval:routing -- --gate` | 0 | `GATE PASS`, committed evidence verified (`65c6b82e7f78`) |
| `npm run eval:selftest` | 0 | All self-test assertions passed |
| `npm run eval:qa:lint -- --stale --enforce-floors` | 0 | 0 errors, 100 warnings |
| `npm run improvements:lint` | 0 | `improvements lint ok (48 findings)` |
| `npm run docs:lint` | 0 | `docs lint ok` |
| `npm run secrets:scan -- --tree` | 0 | `secret-scan: clean (+ gitleaks)` |

## Outcome

- Branch `chore/dec22-round-sync` holds all cross-model-adjudicated zero-regression work:
  `#705`–`#708` drift absorb, Horizon monitor, `improvements/` 2026-12-22 checks, and Dec 19 &
  Dec 22 telemetry ledger/TODO updates. Ready for owner review, push/merge, and deploy.
- Retained evidence: this ledger is cited by `eval/gates.json` (`evidence.notes`) and
  `.agents/rounds/2026-12-18-startup-and-qa.md`.
- Open human-review decisions: `#704` Lumenloop (Option B hold vs Option A accept), upstream
  `stellar-dev-skill` 2.0.0 rename + `stellar-post-quantum` exposure, approval to post `cs-013` and
  `sd-074` upstream verification comments (plus optional `cs-014` filing / `cs-006` Paxos email),
  and PR 2 first-use gap acceptance.
