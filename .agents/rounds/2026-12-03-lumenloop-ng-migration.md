# 2026-12-03 LumenLoop NG Migration Round

## Scope

Forward-only migration of `stellar-raven-codemode` from LumenLoop V1 (18 operations) to LumenLoop NG (8 admitted native operations on authenticated `POST /v1/tools/{name}`, fail-closed build-time allowlist, general catalog hardening, and row-level grounding), documented in [ADR-0013](../../research/decisions/0013-lumenloop-ng-surface-and-grounding.md).

- **PR #603** (merged at `a74bf669`): pre-migration preparation.
- **PR #604** (`feat/lumenloop-ng-migration`): NG adapter, catalog, exposure allowlist, pack `p10`, isolated golden surface refresh, Rung 1 live parity, Rung 2 paired V1-vs-NG evaluation, multi-model reviews, surgical cleanup pass, and `.dev`-first production launch wiring. **Deploying live against `https://api.lumenloop.dev` ahead of `api.lumenloop.com` DNS cutover** (alongside owner acceptance of the `eval/gates.json` re-baseline); `api.lumenloop.com` stays on V1 until Raven is stable on `.dev`, so explicit rollback (`wrangler rollback e20098b0-7598-4455-8abd-ea22cd92abe6`, the `2026-12-03T21:39Z` V1 production version) is genuinely two-way safe until `.com` flips.
- **Spend:** USD `11.06` total (`$10.79` Rung 2 paired eval + `$0.28` `p10` judge self-test) vs `$35.00` cap; all code, review, audit, and Rung 1 verification lanes ran on subscription CLIs ($0 API spend).

## Rung 2 Paired V1-vs-NG Evaluation

**Decision reason:** Measure answer quality and cost per answer across matched V1 (`api.lumenloop.com`) vs NG (`api.lumenloop.dev`) arms on non-held-out instruments before cutover (ADR-0013), keeping `scoutEq=true`, `docsEq=true`, and `comparable=true` on every instrument.

- **Models & setup:** Answering model `claude-sonnet-5-5`, judge model `claude-sonnet-5-5` (rubric `v2.11`, evidence pack `p10`, single-judge `--max-panel-cases 0`).
- **Paid `p10` judge self-test:** 7/7 PASS (`$0.2771`, `$0.28`; `claude-sonnet-5-5`).
- **Matched runs:** 34 non-held-out cases × 2 arms = 68 runs across 4 strictly separate instruments:

| Instrument | Contract / Set | Cases | V1 (C/P/W/E) | V1 Cost ($/ans) | NG (C/P/W/E) | NG Cost ($/ans) | Parity (`scoutEq`/`docsEq`) |
|---|---|---:|---|---:|---|---:|---|
| `instA-live15` | `live-data-canonical-v3` | 15 | `11 / 4 / 0 / 0` | `$2.2351` (`$0.149`) | `11 / 3 / 1 / 0` | `$2.3496` (`$0.157`) | `true` / `true` |
| `instB-digest2` | `live-digest-supplement-v3` | 2 | `2 / 0 / 0 / 0` | `$0.4526` (`$0.226`) | `2 / 0 / 0 / 0` | `$0.3632` (`$0.182`) | `true` / `true` |
| `instC-tuning15` | `headline-tuning-15` (`sets.tuning`) | 15 | `5 / 9 / 1 / 0` | `$2.3075` (`$0.154`) | `7 / 5 / 1 / 2` | `$2.4352` (`$0.162`) | `true` / `true` |
| `instD-tool2` | `tool-lane-2` | 2 | `0 / 2 / 0 / 0` | `$0.2667` (`$0.133`) | `0 / 2 / 0 / 0` | `$0.3778` (`$0.189`) | `true` / `true` |
| **Total (eval)** | **4 instruments (68 runs)** | **34** | **`18 / 15 / 1 / 0`** | **`$5.2618` (`$0.155`)** | **`20 / 10 / 2 / 2`** | **`$5.5258` (`$0.163`, `+5.0%`)** | **All `true`** |

- **Total spend:** `$10.7876` (`$10.79`) eval + `$0.2771` (`$0.28`) `p10` self-test = **`$11.0647` (`$11.06`)** vs `$35.00` cap.
- **Caveats & audit summary:**
  - Same model family/version (`claude-sonnet-5-5`) answered and judged; `0` boundary panels (`--max-panel-cases 0`).
  - Two NG rows on `instC-tuning15` ended in judge-consistency `error` verdicts after valid `partial` answers (kept as official `error` rows in the totals).
  - Independent transcript audits (Claude Fable 5.2 on A/B/D; Codex Astra on C) found **no regression attributed to NG in the audited verdict changes**, 3/3 trap compliance, and working `documents_get` and `terms_list` card-caveat handoffs.
  - **TODO Trigger 1 check (`knowledge_search` / `projects_get` stopping behavior):** Instrument C recorded 1 `knowledge_search` call (returning `no-rows` on SCF applications) and zero observed cases of models stopping at `projects_get` and missing standalone `knowledge_search` notes. Prompt/recovery-edge tuning stays deferred until upstream `project.knowledge`/`parts` backfill or a targeted hold-window A/B.

## Independent Review & Audit Trail

| Stage | Tier | Resolved Model ID | Effort | Verdict / Outcome |
|---|---|---|---|---|
| Build review — Lanes A/B & ADR-0013 | Claude Opus | `claude-opus-5-5` | high | `REQUEST CHANGES` → all findings reconciled (`mine`/`candidates` stripping, row-level caveat hardening) |
| Build review — Lanes C/D/E | Codex frontier | `gpt-6.2-astra` | high | `REQUEST CHANGES` → all findings reconciled (`p10` media `publishedAt` suppression, describe schema fit) |
| Build review — Cross-cutting assumption attack | Grok | `grok-4.7` | high | `REQUEST CHANGES` → all findings reconciled (cutover hold, staging origin guard, discovery/trust checks) |
| Part 2 harness & Rung 2 eval plan review | Claude Opus | `claude-opus-5-5` | high | Harness `APPROVE`; Rung 2 plan `REQUEST CHANGES` → per-arm base pin enforced before run |
| Isolated golden maintenance (Maintenance Exception) | Gemini Neon (author) / Claude Fable (reviewer) | `gemini-4-neon` / `claude-fable-5-2` | high | `APPROVE` — cleared 61 `[surface]` lint errors across 31 cases; closed only the 19 newly-reopened surface register entries |
| Rung 2 transcript audit — Instruments A/B/D | Claude Fable | `claude-fable-5-2` | high | No NG-caused regression; flagged C2 `occurredAt` vs `publishedAt` wording gap |
| Rung 2 transcript audit — Instrument C | Codex frontier | `gpt-6.2-astra` | high | No isolated NG service regression; documented 2 judge-consistency errors & latency drop (`22.4s -> 19.0s`) |
| Fittedness & bloat audit + dual critics | Claude Fable + Codex frontier; dual Gemini Neon critics | `claude-fable-5-2`, `gpt-6.2-astra`, `gemini-4-neon` | high | Scoped surgical cleanup shortlist; rejected premature alias/prompt churn |
| Surgical cleanup pass | Gemini Neon (author) / Claude Opus (reviewer) | `gemini-4-neon` / `claude-opus-5-5` | high | `REQUEST CHANGES` → all findings reconciled (recursive `mine` stripping, fail-closed section `.next`, explicit `Cite occurredAt, not date` caveat & reference note, record accuracy) |
| Whole-system simplification study & Playground NG parity fix | Claude Fable + Codex frontier; dual Gemini Neon critics + 3 pass-2 Gemini Neon verifications; Gemini Neon (author) / Codex frontier (reviewer) | `claude-fable-5-2`, `gpt-6.2-astra`, `gemini-4-neon` | high | `REQUEST CHANGES` → all findings reconciled (`r.data.<outputKey>` multi-service examples, accurate `scrub.ts` caller wording, PR attribution); landed Playground `/playground` NG parity (`compactCardDescription`, `serviceFilterExcludedSkills` compaction, `prepareCatalogSearch`), removed zero-caller leftovers, and recorded post-cutover TODO hygiene items |
| 2026-12-04 `.dev` contract sync | Gemini Neon (author) / Claude Fable + Codex frontier (live-grounded audits) + Gemini Neon (critic) | `gemini-4-neon`, `claude-fable-5-2`, `gpt-6.2-astra` | high | `REQUEST CHANGES` → all Raven-side findings reconciled: refreshed `inventory/lumenloop.json` from live 2026-12-04 `api.lumenloop.dev`, migrated `metered` → `spend` across list/detail/OpenAPI `x-spend` (`LUMENLOOP_ALLOWANCE_READ_OPS`), rendered `maxItems: 0` empty arrays as `[]` with `maxItems: 0` taking precedence over `prefixItems`, deleted obsolete `scrubNonExposedLumenloop*`, updated `documents_search` date guidance to `Cite date, not publishedAt.` + added unscored `documents_get` `occurredAt` reference notes, and recorded exact routing/p10 caveats |
| `.dev`-first production launch prep | Gemini Neon (author) / Claude Opus (reviewer) | `gemini-4-neon` / `claude-opus-5-5` | high | `APPROVE` — verified runtime/deploy bindings, daily drift CI, live keyless capture parity, zero-flag local Worker live execute/spec-search suites, and rollback safety; reconciled explicit V1 rollback version ID (`e20098b0-7598-4455-8abd-ea22cd92abe6`), explicit `DEFAULT_LUMENLOOP_PROBE_BASE`, dead `REMOTE_IDENTITY_SOURCES.lumenloop*` deletion, complete `.com` flip list, Trigger 2 probe auth-host note, and canonical `UPSTREAM_DOC_LINKS` (`.com`) acceptance during the `.dev` window |

## Routing Re-Baseline Summary (Pending Owner Acceptance)

- Legacy (`338`): `top1 238` (`237 -> 238` on the 2026-12-04 `.dev` contract sync via one new upstream `documents_search` `when_to_use` sentence lifting `q-defi-lumenloop-document-record`; same sentence shifts non-Lumenloop rank-1 captures `8 -> 9` legacy and `5 -> 7` extended, holdout `0` unchanged), `top3 293` (`295 -> 293` after dropping the stale `candidates` phrase from `projects_search`; net 0 on 2026-12-04 sync with `+1 q-defi-lumenloop-document-record`, `-1 q-edge-deep-comprehensive-sep-audit`), `top5 322`, `card@5 125/179` (`69.8%` vs V1 `66.5%`), accept-either `top5 337/338` (`99.7%`).
- Extended (`122`, diagnostic): `top1 100` (`-2` confirmation-only `stellarDocs` rows from that upstream sentence), `top3 115` (`-1` from the shortened Raven date note), `top5 117` (`-1` from the shortened Raven date note), `card@5 17/28`.
- Skills (`12`): `8/12/12`, unchanged. Holdout (`30`): `7/15/16`, `9` forbidden captures, `12` passed, all unchanged.

## Deferred Drift & Cutover Triggers

Track each Raven-side follow-up against live inventory/changelog drift and production cutover without premature churn:

- [x] **Metering-field schema drift on `/v1/tools`:** Resolved on 2026-12-04 `.dev` sync — `scripts/refresh-inventory.mjs`, `scripts/exposure.mjs` (`LUMENLOOP_ALLOWANCE_READ_OPS`), `scripts/build-catalog.mjs`, and `scripts/summarize-live-drift.mjs` now enforce upstream `spend: "none" | "allowance"` (failing closed on `"budget"`, `undefined`, or unknown values).
- [x] **Keyless write-tool prose cleanup:** Resolved on 2026-12-04 `.dev` sync — upstream removed all excluded write-tool mentions from keyless discovery; deleted `scrubNonExposedLumenloopText` / `scrubNonExposedLumenloopSchemaRefs` from `scripts/description-notes.mjs` with zero build-guard leaks.
- [x] **Empty `prefixItems: []` schema removal:** Resolved on 2026-12-04 `.dev` sync — upstream replaced `prefixItems: []` with Draft 2020-12 `{ type: "array", items: false, maxItems: 0 }` on `funding_search`, `knowledge_search`, `projects_search`, and `terms_list`; `src/catalog/output-compaction.ts` (`forTypeRenderer`) renders `maxItems: 0` empty-array schemas as `[]` without mutating manifest schemas.
- [x] **Breaking `date` changelog entry (Raven guidance updated; `p11` trigger queued):** Updated `documents_search` `cardCaveat`/note to `Cite date, not publishedAt.` (upstream chain: event start → proposal date → `occurredAt` → stream start → `publishedAt`; 4,783/4,783 live rows match `occurredAt` today) and added unscored `occurredAt` reference notes for `documents_get` (which has no `date` field live). `eval/qa/evidence-pack.mjs` (`p10`) stays untouched to keep Rung 2 `p10` `tupleGuard` comparability while `.com` serves V1 — note `p10` preserves NG media `date` only when `occurredAt` is also present, and Rung 2 predates this caveat change.
- [ ] **Bump evidence pack `p10` → `p11` before any future A/V QA run on NG:** Update `eval/qa/evidence-pack.mjs` (`:499-505` stale `ll-019` comments + preserve NG media `date` when `occurredAt` is absent from a projected row or matches `media.stream.startAt`) and rerun the paid judge self-test (~`$0.28`) before running any A/V-bearing QA eval against the `Cite date` caveat.
- [ ] **Upstream `documents_search` kinds prose (fired 2026-12-04 — trimming deferred):** Upstream `when_to_use` now names its kinds (and its added how-to-call sentence drove the `237 -> 238` / `8 -> 9` capture shift); trimming Raven's `documents_search` catalog note or adopting a general `when_to_use` rule stays deferred to a dedicated post-cutover routing pass.
- [ ] **`.dev`-first production launch (PR #604):**
  - Merge PR #604 and deploy Raven live against `https://api.lumenloop.dev` while `api.lumenloop.com` still serves V1 (explicit `wrangler rollback e20098b0-7598-4455-8abd-ea22cd92abe6` restores the `2026-12-03T21:39Z` V1 Worker hitting V1 `api.lumenloop.com` in seconds and remains two-way safe until `.com` flips).
  - Verify `GET /`, `GET /health`, `POST /mcp` 401, and one authenticated `lumenloop.projects_search` / `documents_search` call on `raven.stellar.org` confirming production's `LUMENLOOP_API_KEY` authenticates cleanly against `api.lumenloop.dev` (pre-deploy production key tier on `.dev` is verified live immediately after deploy; if the next 06:17 UTC drift CI run reports Lumenloop partner-stub drift, check CI secret key tier on `.dev` first).
  - Note: `UPSTREAM_DOC_LINKS` (`src/mcp/tools.ts`) intentionally stays at canonical `https://api.lumenloop.com/v1/docs` during the brief `.dev` window to avoid model-facing prompt churn; confirm it serves NG docs at `.com` cutover.
- [ ] **Post-`api.lumenloop.com` DNS cutover flip (once Lumenloop cuts `.com` over to NG after Raven is live on `.dev`):**
  - Land a small config PR flipping default origins from `https://api.lumenloop.dev` back to `https://api.lumenloop.com` across `wrangler.jsonc` (`vars.LUMENLOOP_API_BASE` + comment), `src/adapters/lumenloop.ts` (`DEFAULT_LUMENLOOP_BASE`), `scripts/refresh-inventory.mjs` (`LUMENLOOP_ACTIVE_ORIGIN`), `.github/workflows/refresh.yml` (`LUMENLOOP_API_BASE` + comment), `eval/qa/remote-identity-guard.mjs` (`DEFAULT_LUMENLOOP_PROBE_BASE`), docs (`inventory/README.md`, `eval/qa/README.md`), and the 5 test files with `.dev` default assertions (`test/adapters.test.ts`, `test/smoke/executor.test.ts`, `test/refresh-inventory.test.mjs`, `test/code-scanning-regressions.test.mjs`, `test/qa-remote-identity-probe.test.mjs`) — zero catalog/manifest churn because committed inventory stays canonicalized to `api.lumenloop.com`.
  - Retire `api.lumenloop.dev` from origin allowlists and URL canonicalization once `.dev` is decommissioned (keep V1 A/V detection inside `p10` so stored V1 transcripts, including Rung 2's V1 arm, stay deterministically re-judgable under `re-judge.mjs` `tupleGuard`; retire V1 A/V detection only opportunistically on a future `p11` pack bump once stored V1 re-judging is no longer needed).
  - Repoint `improvements/intake.json` to `lumenloop/lumenloop-ng` (keeping `#5627` as the active thread).
  - Run an `improvements-pipeline` sweep to live-verify and retire the 16 fixed `ll-*` findings (`ll-003`..`007`, `013`, `018`, `019`, `028`, `029`, `031`, `032`, `034`..`037`), re-check the 4 partial (`ll-008`, `011`, `012`, `014`) and 4 obsolete (`ll-001`, `009`, `010`, `015`) items, and keep the 14 still-applicable findings (`ll-002`, `ll-016`, `ll-017`, `ll-020`, `ll-022`–`ll-027`, `ll-030`, `ll-033`, `ll-038`, `ll-039`, plus `ll-008`'s MoneyGram remainder) active until verified fixed.
- [ ] **Production API key rotation:** Rotate `LUMENLOOP_API_KEY` when a dedicated read-only production credential is provisioned.
- [ ] **`projects_readings_list` graduation:** Review for admission if its public contract exits preview and passes read-only exposure verification.
