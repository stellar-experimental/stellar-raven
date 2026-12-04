# 2026-12-03 LumenLoop NG Migration Round

## Scope

Forward-only migration of `stellar-raven-codemode` from LumenLoop V1 (18 operations) to LumenLoop NG (8 admitted native operations on authenticated `POST /v1/tools/{name}`, fail-closed build-time allowlist, general catalog hardening, and row-level grounding), documented in [ADR-0013](../../research/decisions/0013-lumenloop-ng-surface-and-grounding.md).

- **PR #603** (merged at `a74bf669`): pre-migration preparation.
- **Draft PR #604** (`feat/lumenloop-ng-migration`): NG adapter, catalog, exposure allowlist, pack `p10`, isolated golden surface refresh, Rung 1 live parity, Rung 2 paired V1-vs-NG evaluation, multi-model reviews, and surgical cleanup pass. **Held for upstream NG DNS cutover on `api.lumenloop.com`** and owner acceptance of the `eval/gates.json` re-baseline.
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

## Routing Re-Baseline Summary (Pending Owner Acceptance)

- Legacy (`338`): `top1 237`, `top3 293` (`295 -> 293` after dropping the stale `candidates` phrase from `projects_search`, flipping `q-defi-soroswap-similar` and `q-eco-wallets-similar` via incidental stopwords `are`/`in`), `top5 322`, `card@5 125/179` (`69.8%` vs V1 `66.5%`), accept-either `top5 337/338` (`99.7%`).
- Extended (`122`, diagnostic): `top1 102`, `top3 116` (`+1`), `top5 118` (`+1`), `card@5 17/28`.
- Skills (`12`): `8/12/12`, unchanged. Holdout (`30`): `7/15/16`, `9` forbidden captures, `12` passed, all unchanged.

## Deferred Drift & Cutover Triggers

Track each Raven-side follow-up against live inventory/changelog drift and production cutover without premature churn:

- [ ] **Metering-field schema drift on `/v1/tools`:** Update `scripts/exposure.mjs` and `scripts/build-catalog.mjs` if upstream replaces or renames the `metered` field (current build guard fails loudly on drift).
- [ ] **Keyless write-tool prose cleanup:** Remove `scrubNonExposedLumenloopText` / `scrubNonExposedLumenloopSchemaRefs` once keyless discovery stops naming excluded write tools and build guards pass without them.
- [ ] **Empty `prefixItems: []` schema removal:** If upstream removes empty `prefixItems: []` from empty-array branches, verify `maxItems: 0` rendering on the 4 affected tools (`funding_search`, `knowledge_search`, `projects_search`, `terms_list`) still stays accurate.
- [ ] **Breaking `date` changelog entry:** Revisit `eval/qa/evidence-pack.mjs` (`p10`) date rules and `documents_search` `cardCaveat` / reference note wording once `date` stops aliasing `publishedAt`.
- [ ] **Upstream `documents_search` kinds prose:** Trim Raven's catalog note vocabulary once upstream `documents_search` description spells out its kinds, verified against the routing gate.
- [ ] **Production DNS flip on `api.lumenloop.com`:**
  - Merge PR #604 and deploy in lockstep with upstream cutover (note: `wrangler rollback` is two-way only pre-flip or with coordinated upstream DNS revert).
  - Drop `api.lumenloop.dev` origin allowlist/canonicalization once V1 is retired (keep V1 A/V detection inside `p10` so stored V1 transcripts, including Rung 2's V1 arm, stay deterministically re-judgable under `re-judge.mjs` `tupleGuard`; retire V1 A/V detection only opportunistically on a future `p11` pack bump once stored V1 re-judging is no longer needed).
  - Repoint `improvements/intake.json` to `lumenloop/lumenloop-ng` (keeping `#5627` as the active thread).
  - Run an `improvements-pipeline` sweep to live-verify and close the 16 fixed `ll-*` findings (`ll-003`..`007`, `013`, `018`, `019`, `028`, `029`, `031`, `032`, `034`..`037`), re-check the 4 partial (`ll-008`, `011`, `012`, `014`) and 4 obsolete (`ll-001`, `009`, `010`, `015`) items, and keep the 14 still-applicable findings (`ll-002`, `ll-016`, `ll-017`, `ll-020`, `ll-022`–`ll-027`, `ll-030`, `ll-033`, `ll-038`, `ll-039`, plus `ll-008`'s MoneyGram remainder) active until verified fixed.
- [ ] **Production API key rotation:** Rotate `LUMENLOOP_API_KEY` when a dedicated read-only production credential is provisioned.
- [ ] **`projects_readings_list` graduation:** Review for admission if its public contract exits preview and passes read-only exposure verification.
