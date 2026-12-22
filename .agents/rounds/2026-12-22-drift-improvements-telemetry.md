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
| Lane A | Author | Rex Claude Opus (`claude-opus-5-6`, high) | Worktree `wt-raven-drift-20261222` (`#704`–`#708` + Horizon) | Complete; stopped at routing gate on `#704` (absorbed after the handoff, see below) |
| Lane B | Author | Rex Claude Opus (`claude-opus-5-6`, high) | Worktree `wt-raven-impr-20261222` (`improvements/`, commit `95d5b4f6`) | Complete |
| Lane C | Author | Lead Gemini Neon (`gemini-4-neon`, high; replaced stalled Rex Neon pane) | Private `~/backups/raven-startup-20261218/`, `~/backups/raven-pr1-windows/`, sanitized `tmp/dec22-reports/lane-c.md` | Complete |
| Review A/B | Adjudicator | Rex Gemini Neon (`gemini-4-neon`, high) | Read-only review of Lanes A & B + independent live repros for `cs-013`, `sd-074`, `#708` | Complete (`PIN-REVIEW` **APPROVE**; `#704` **HOLD FOR OWNER** Option B; Lane B **PASS WITH FINDINGS**; `cs-013` & `sd-074` **CONFIRMED FIXED LIVE**) |
| Review C | Adjudicator | Rex Claude Opus (`claude-opus-5-6`, high) | Read-only audit of private snapshots + sanitized report | Complete (**PASS WITH FINDINGS**; S1–S6 & L1–L5 reconciled; raw transcript deleted) |
| Handoff lead | Lead and executor | Rex Claude Fable (`claude-fable-5-2`, high) | `#704` absorb, gate re-baseline, PR 2 CPU read, ledger and TODO updates | Complete; merge and deploy follow owner sign-off |
| Handoff review | Adjudicator | Rex Claude Opus (`claude-opus-5-6`, high) | Read-only review of every open decision, own five-tree routing rerun, PR `#709` audit, final diff review | Decisions adjudicated; final review blocked `972da6d1` on record wording (4 findings, all fixed) |

## Ledger

### Lane A — Live drift (`#704`–`#708`) & Horizon monitor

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
- **Lumenloop `#704`, absorbed after the handoff (Option A):**
  - Upstream added `"program narrows to one of scf, enterprise_fund, sdf_grant, sdf_treasury."` to
    `lumenloop.funding_search` (`breaking: false`, zero schema type/enum changes). Opus and Neon
    both isolated `"of"`: it counts toward the 60% coverage gate on the unfiltered query and
    reverse-prefix-matches `"offer"`. It costs 3 routing hits: `legacy` top1 `237 -> 236`, `card@5`
    `124 -> 123`, `extended` top1 `100 -> 99`. `holdout`, `skills` and `protocolHistory` are
    unchanged and every numeric floor passes inside the 1% band.
  - Neon recommended holding `#704`. The handoff lead (Fable) and adjudicator (Opus) both chose to
    absorb it, for three reasons. `refresh-inventory.mjs` takes the whole live inventory, so a hold
    cannot outlast the next Lumenloop drift. The held text misdescribed live `pinned` and `sort`
    behavior. Opus tried the simplest stopword repair (an entry must also pass the coverage gate
    with stopwords removed) and it failed five gate checks.
  - The lead copied the reviewed snapshot from `wt-raven-drift-20261222` and rebuilt. The manifest
    hash (`39a27da755f5`) and all six lane hashes equal Lane A's, Neon's and Opus's runs.
    `eval/gates.json` moves `legacy.top1` and the accepted legacy `top1` to 236 and the accepted
    legacy `cardHit5` to 123. `.agents/TODO.md` records the mechanism and the anchor series on the
    held scorer item. No scorer change shipped.
- **New upstream move, handled in PR `#709`:**
  - `stellar/stellar-dev-skill` merged PR `#212` (`a7a2c6b7774a`, adding `skills/post-quantum`) and
    PR `#215` (`19f29c34d61f`, merged `619c764dd587`, plugin `2.0.0`, renaming all 9 skill folders
    to `skills/stellar-*`). PR `#709` re-pins Raven to it with literal `skills.stellar-dev.stellar-*`
    IDs and exposes `stellar-post-quantum`. It is reviewed and merged separately, after this round.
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
- **Review findings (`S1`, `L3`):** `L3` stands: the optional `cs-014` draft should quote the exact
  catch expression at `packages/codemode/src/executor.ts:538`. `S1` was withdrawn in the handoff
  adjudication. Neon asked to credit `#3330` beside `#2708`, but the `#2708` patch itself removed
  `environments.toml` from the Hello World tutorial and added `scaffold.yml`; `#3330` only reworded
  that sentence. The comment credits `#2708` alone, which is also the resolving ref.
- **Retirement order:** this round sets both findings to `fixed-upstream`. After the merge, the
  resolver dry run on `main` gives the source permalink, the owner approves each comment, the lead
  posts it, and `npm run improvements:resolve` runs in a follow-up commit. The resolver pins a
  commit that must be on `main`, so it cannot run on this branch.

### Lane C — Dec 19 & Dec 22 telemetry follow-ups

- Collected private snapshots under `~/backups/` (`chmod 600`):
  - `~/backups/raven-startup-20261218/2026-12-19-comparison.json` (SHA-256 `9d4a05f9…efa082d`)
  - `~/backups/raven-pr1-windows/2026-12-18_2026-12-22.json` (SHA-256 `6bce6dc0…07f3154`; all 16
    measures `abr_level = 1`, contiguous with Dec 12–17, interior additivity verified).
- Independent Claude Opus 5.6 adjudication (`PASS WITH FINDINGS`, 0 Blocking, 6 Should-fix, 5 Low):
  all findings reconciled — adopted Opus's exact replacement prose in
  `.agents/rounds/2026-12-18-startup-and-qa.md`, removed the exact P90 wording from `lane-c.md`,
  deleted the raw `tmp/dec22-reports/review-c.jsonl` transcript (`S6`), kept the parent PR 2 item
  open in `.agents/TODO.md` (first-use cost unmeasured at that point), removed the Dec 19 & Dec 22 manual
  follow-ups from `.agents/TODO.md`, and completed both Todoist tasks.

### Handoff adjudication (Fable lead, Opus adjudicator)

The owner handed the open decisions to Claude Fable 5.2 (lead) and Claude Opus 5.6 (independent
adjudicator). Opus also wrote Lanes A and B, so Neon's review remains the independent one for
those lanes. Opus reran routing on five trees and agreed with the lead on every outcome below.

- **`#704`:** absorbed (Option A), as recorded under Lane A.
- **`cs-013` and `sd-074`:** post both verification comments and retire both, with the `S1`
  correction and the retirement order above. Filing `cs-014` and bumping `@cloudflare/codemode`
  to `0.5.11` are separate follow-ups. `cs-006` stays held.
- **PR 2 first-use gap:** closed on a decision rule, with first-use cost still unmeasured in
  production. A free read of per-invocation CPU time for `POST /mcp` was inconclusive: against
  `261247a0`, `7d87f532` was lower at every threshold and `8cb30f52` was modestly higher at 25 ms
  and 50 ms, with the gap changing direction between days. The rule Opus proposed without sight of
  the result reopens PR 2 only on CPU-limit errors or invocations near the CPU limit. Neither
  appeared: no outcome other than `ok` or `canceled`, and no invocation above 10 s of CPU. The
  owner approved merging the round but was not asked about PR 2 by name. The [Dec 18 ledger](2026-12-18-startup-and-qa.md)
  holds the method and limits. Opus's final review blocked the lead's first wording, which
  overstated the result.
- **PR `#709`:** both reviewers found no blocker. Opus confirmed 0 grade changes in the legacy,
  skills and holdout lanes, one confirmation-only extended top-1 loss, ID-only edits in the
  protected files, and nothing unsafe in the three post-quantum files. The owner decided to adopt
  it on model reviews, accepted the scripted edits to protected files with their 10 mechanical
  register stamps, and had the lead integrate it onto the new `main`. Its own ledger records the
  rest.
- **Follow-ups queued in `.agents/TODO.md`:** the `check-skills-drift.mjs` date comparison and the
  keyless Docs search endpoint.

## Verification

All bare verification commands rerun on `chore/dec22-round-sync` after the `#704` absorb:

| Command | Exit | Result |
|---|---:|---|
| `npm run typecheck` | 0 | All 4 tsconfig projects passed |
| `npm test` | 0 | 4,208 tests in 173 files passed |
| `npm run test:smoke` | 0 | 185 tests in 10 files passed |
| `npm run build` | 0 | Wrangler dry-run passed (`3776.76 KiB` / `943.35 KiB` gzip) |
| `npm run eval:routing -- --gate` | 0 | `GATE PASS`, committed evidence verified (`39a27da755f5`) |
| `npm run eval:selftest` | 0 | All self-test assertions passed |
| `npm run eval:qa:lint -- --stale --enforce-floors` | 0 | 0 errors, 100 warnings |
| `npm run improvements:lint` | 0 | `improvements lint ok (48 findings)` |
| `npm run docs:lint` | 0 | `docs lint ok` |
| `npm run secrets:scan -- --tree` | 0 | `secret-scan: clean (+ gitleaks)` |
| `node scripts/check-pin-review.mjs --base main` | 0 | `#708` pin entry recorded |

## Outcome

- Branch `chore/dec22-round-sync` holds the `#704`–`#708` drift absorb with the re-baselined routing
  anchor, the Horizon monitor, the `improvements/` 2026-12-22 checks with `cs-013` and `sd-074` set
  to `fixed-upstream`, the Dec 19 and Dec 22 telemetry records, and the PR 2 closure.
- Retained evidence: this ledger is cited by `eval/gates.json` (`evidence.notes`) and
  `.agents/rounds/2026-12-18-startup-and-qa.md`.
- Owner sign-off, 2026-12-22: absorb `#704`, merge and deploy this round after the adjudicator
  passes it, post both upstream verification comments, adopt PR `#709` on model reviews, and
  prepare the `cs-014` filing for a separate approval. The owner was not asked about PR 2 by name;
  the lead and adjudicator closed it.

## After the merge

- PR `#710` merged as `31debec1` and deployed as Worker version `eb73e5e0`. Live checks passed:
  `/`, `/health` and `/health/skills` return 200, unauthenticated `POST /mcp` returns the 401
  OAuth challenge, and one connector `execute` read the new `funding_search` sentence, the
  `514f18d04a01` skill URL with the TroqPay entry, and a live `funding_search` row.
- Verification comments posted with the source permalink:
  [`cs-013`](https://github.com/cloudflare/agents/pull/4092#issuecomment-7961296778) and
  [`sd-074`](https://github.com/stellar/stellar-docs/pull/2708#issuecomment-7961297556).
- `npm run improvements:resolve` retired both findings on `main` (source commit `31debec1`).
  References reconciled: the `src/executor/run.ts` wrapper comment, the `.agents/TODO.md` codemode
  item, and `improvements/intake.json`. `.agents/TODO.md` queues a golden-maintenance check of
  `q-ti-scaffold-stellar`.
- PR `#711` merged as `282e83f4`. PR `#709` merged as `d141b302` after the adjudicator passed the
  integrated head, and deployed as Worker version `d81424d7`. Live checks passed: the three health
  paths return 200, `POST /mcp` returns the 401 challenge, `skills.stellar-dev.stellar-post-quantum`
  and a renamed skill read from the `19f29c34d61f` pin, an old skill ID returns the "Did you mean"
  suggestion, and the 18:07 UTC canary checked 27 files with `ok: true`. Drift issues `#704`–`#708`
  are closed. The [re-pin ledger](2026-12-22-stellar-dev-v2-repin.md) holds the detail.
- `cs-014` was recorded as `verified`. The owner then approved the rendered issue, and the lead
  filed it as [Cloudflare #4142](https://github.com/cloudflare/agents/issues/4142).
- One standing rule changed with `#709`: `ecosystem-skills/PIN-REVIEW.md` now asks for one complete
  read by an independent reviewer, person or model, and for the owner's acceptance when no person
  reads a diff that adds a skill or a source. The owner chose the option that reworded the old
  "a human read" sentence; the acceptance clause is the adjudicator's addition.
- Cleanup: the three temporary worktrees are removed. Each added line of the deleted branches, or
  its successor, is on `main`; the three merged PR tips have the same trees as their squash
  commits. Deleted local refs, archived in `raven-branches-2026-12-22.bundle` under the owner's
  `raven-next-phase` backup directory (`git bundle verify` passed): `chore/drift-2026-12-22`
  `6299c845` (its uncommitted diff is saved beside the bundle), `chore/improvements-2026-12-22`
  `95d5b4f6`, `chore/dec22-round-sync` `978571aa`, `chore/retire-cs-013-sd-074` `62ef7e4f` and
  `chore/repin-stellar-dev-v2` `437cf474`.
