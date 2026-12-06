# Independent Assurance & Correctness Evaluation — Fable + Astra Audits

- **Evaluator model (resolved ID):** `gemini-4-neon` (Gemini 4 Neon, high effort)
- **Audited tree:** `main` at `0b10b53fc4560588b65a2c5e1316a054d1ac3dbb` (covering PRs `#634` and `#635`, live `api.lumenloop.dev`, `api.lumenloop.com`, and `https://raven.stellar.org`)
- **Evaluated reports:** `tmp/audit-fable.md` (`claude-fable-5-2`: 4 Should-fix, 9 Low) and `tmp/audit-astra.md` (`gpt-6.2-astra`: 8 Should-fix, 7 Low) — **28 raw findings deduplicated into 27 unified items**
- **Verification window:** 2026-12-06T02:44Z–02:55Z (read-only on tracked files; `eval/qa/corpus/**` never opened; zero secret values printed)

## Executive Verdict

Both adversarial audits were unusually high quality: **every one of the 28 raw observations reproduced against the codebase, git history, Ajv, or live endpoints** (0 wholly fabricated findings). However, **three proposed fixes require correction or rejection** on architectural/soundness grounds:

1. **Astra S3 (`documents_get` `inputSchema` `oneOf`):** Factual bug confirmed (all 6 invalid combos return HTTP 400), **but local `oneOf` patching is rejected** — `src/policy/validate.ts` ignores `oneOf`/`not`, so moving `properties` inside `oneOf` would silently disable existing host-side validation (`collection` enum, `document` lengths, `additionalProperties: false`), and would reintroduce the V1 `lumenloopInputSchema` override pattern ADR-0013 intentionally deleted. Report upstream to `#5627`.
2. **Astra S7 (`UPSTREAM_DOC_LINKS` → `.dev`):** Factual observation confirmed (`.com/v1/docs` still serves V1), **but flipping to `.dev` is rejected** — keeping canonical `https://api.lumenloop.com/v1/docs` during the pre-cutover window was an explicit reviewed decision in PR #604 (`.agents/rounds/2026-12-03-lumenloop-ng-migration.md:49,72`), pinned by `test/mcp-instructions.test.ts:63`, and tracked under Trigger 3 (`.agents/TODO.md:356-357`).
3. **Fable S4 optional changelog auto-diff:** Adding `documents_placeholders_preview` to `EXCLUDED_LUMENLOOP_OPS` stands (`FIX NOW`), **but auto-diffing `/v1/changelog` `tools` arrays is rejected** — live `/v1/changelog` contains **564 distinct tool names** (479 historical/internal/admin/renamed names not in either list).

**Combined interaction check (critical assurance result):** Fixing **U1 (`placeholder` strip)** + **U2 (`oneOf` collapse dedup/widening)** + **U3 (union-array grouping)** together is mutually reinforcing and safe:
- `lumenloop.documents_get`: restores **depth 4 / `docChars` 100** at **9,988 chars** without `placeholder` (Fable's `9,997` used a 9-char-longer `typeName`), and **9,993 chars** (`Array<...>`, +5) or **9,990 chars** (`(...)[]`, +2) after U3 — staying ≤ 10,000.
- `lumenloop.documents_search`: restores **`docChars` 100** at **9,918 chars** without `placeholder`, and shrinks a further **−26 chars** to **9,892 chars** (108 chars headroom) once U2 collapses `Record<string, unknown> | Record<string, unknown>[]` → `Record<string, unknown>[]`.
- `lumenloop.projects_get`: stays depth 2, shrinks **−26 chars** (`9,255 → 9,229`).
- **Zero entries across all 148 manifest entries** cross `COMPACT_OUTPUT_THRESHOLD` (2,000) or `DESCRIBE_OUTPUT_MAX_CHARS` (10,000) unexpectedly, and **zero lexical routing scores/ranks change** (514/514 rows unchanged).

---

## Complete Unified Verdict Table (All 28 Raw Items → 27 Unified Findings)

| Unified ID | Source ID(s) | Finding | Verdict | Key Verification / Decision Basis |
|---|---|---|---|---|
| **U1** | Fable S1 (+ Astra L77) | `placeholder` pushed `documents_get` (depth 4→3) & `documents_search` (prose 100→60) over 10k fit cliff | **`STANDS — FIX NOW`** | Verified (`507a5786` vs `0b10b53f`): `documents_get` 9,955/d4 → 8,769/d3; `documents_search` 9,917/p100 → 8,534/p60. `placeholder` is pure UI fallback framing at only 3 output sites, 0 consumers, not a keyword. Stripping in `lumenloop-shape.ts` restores 9,988/d4 and 9,918/p100. |
| **U2** | Astra S1 | `output-compaction.ts` `confirmedBy.items` `oneOf` collision rejects valid confirmations under Ajv | **`STANDS — FIX NOW`** | Reproduced with Ajv 2020-12 on `describeOutputSchema`: both `documents_search` & `projects_get` emit `{"oneOf":[{"type":"object"},{"type":"object"}]}` and reject both `{"kind":"lumenloop"}` and `{"kind":"project","slug":"lobstr","name":"LOBSTR"}`. Full 148-entry scan confirms these 2 are the only collapsed `oneOf` nodes today. |
| **U3** | Astra S2 | Unparenthesized union arrays (`"a" \| "b"[]`) in `renderSignature` / `renderTypeBlock` | **`STANDS — FIX NOW`** | Reproduced across **33 array-of-union sites in 13 catalog entries** (including `projects_get.include`, `documents_search.kinds`, `documents_get.confirmedBy`, `scout.searchResearch.sources`, `scout.getPartners.rampTypes`). Fix in `output-compaction.ts` (preserving vendored `vendor/json-schema-types.ts` parity). |
| **U4** | Astra S3 | `documents_get` input schema accepts 6 invalid field combinations | **`STANDS — DEFER / SEPARATE`** | Live-reproduced all 6 invalid combos → HTTP 400 `invalid_input` and 2 valid combos → HTTP 200. **Local `oneOf` override rejected:** `src/policy/validate.ts` ignores `oneOf`/`not` and ADR-0013 removed local input-schema shims. Report upstream to `#5627` (owner approval); extend `validateArgs` only if/when upstream ships `oneOf`. |
| **U5** | Astra S4 | `projects_search` `fullDescription` promises stripped `candidates` and `mine` | **`STANDS — FIX NOW`** | Confirmed verbatim at `catalog/manifest.json:11080` & `specs/super-spec.json:1411` (`fullDescription` only — not in scored `description`). Only `projects_search` mentions stripped `candidates`/`mine`. Qualify cleanly via unscored `LUMENLOOP_REFERENCE_NOTES.projects_search` (zero routing risk, no brittle prose regex). |
| **U6** | Fable S4 (+ Astra L68) | `documents_placeholders_preview` absent from `EXCLUDED_LUMENLOOP_OPS` | **`STANDS — FIX NOW`** | Confirmed live in keyless `/v1/changelog` (2026-12-05, 2 entries); absent from `scripts/exposure.mjs`; 0 leaks today. Add directly to `EXCLUDED_LUMENLOOP_OPS`. **Reject optional changelog auto-diff** (564 distinct changelog tools, 479 historical/internal names). |
| **U7** | Astra S5 | Public `review-ll007-ll013-opus.md:138,142` enumerates broader `.env` credential scope | **`STANDS — FIX NOW`** | Confirmed lines 8, 138, 142 enumerated an authenticated tool count and private-lane visibility from a broader local `.env` key, crossing the `AGENTS.md` publication boundary. Redact lines 138 & 142 to pass/fail + public controls. **Owner flag:** upstream `#5627#issuecomment-7449028930` also mentions that authenticated tool count (do not edit without owner approval). |
| **U8** | Astra S6 | 4 active `ll-*` findings (`ll-002`, `ll-027`, `ll-030`, `ll-039`) have changed live state on NG | **`STANDS — DEFER / SEPARATE`** | All 4 live-verified on `api.lumenloop.dev` (`ll-002` av 2207 675/1,071 + note `01a2304f`; `ll-027` note `01a23051` lists all 9 assets; `ll-030` wisdomtree dropped "13 digital funds" prose; `ll-039` note `01a23052` gives NBU correction). None is retiring; group with `ll-014` (U23) in a dedicated `improvements-pipeline` hygiene PR (no deploy needed). |
| **U9** | Astra S7 (+ Fable L88) | `UPSTREAM_DOC_LINKS` (`src/mcp/tools.ts:101`) points to V1 manual on `api.lumenloop.com/v1/docs` | **`STANDS — DEFER / SEPARATE`** | Confirmed `.com/v1/docs` serves V1 (`search_directory`) while `.dev/v1/docs` serves NG (`projects_search`). **Switching to `.dev` rejected:** keeping canonical `.com` during the `.dev` window was explicitly approved in PR #604, pinned by `test/mcp-instructions.test.ts:63`, and belongs to post-`.com`-cutover Trigger 3 (`.agents/TODO.md:356-357`). |
| **U10** | Astra S8 | `eval/lib/gate-evidence.mjs:70` accepts empty `{}` objects in `acceptedTotals` | **`STANDS — FIX NOW`** | Reproduced: `evidence.acceptedTotals.legacy = {}` returns `[]` from `gateEvidenceFailures()`, and `test/gate-evidence.test.mjs:12` uses empty `{}` fixtures. Validate required non-negative integer fields, order invariants, and `n` consistency with `gateConfig`. |
| **U11** | Fable S2 (+ Astra L142) | Post-deploy `/health/skills` `checkedAt` confirmation still outstanding | **`STANDS — DEFER / SEPARATE`** | Confirmed live at `02:46:27Z`: `checkedAt` is still `02:07:44.515Z` (pre-`02:21:43Z` deploy); hourly cron runs at `:07Z` (`wrangler.jsonc:107`). Operational timing check only — verify after `03:07Z` (and again after deploying the follow-up PR). |
| **U12** | Fable S3 + Astra L6 | Live skills-directory drift for Wasit (`stellar-community-catalog` & `stellarlight-catalog`) | **`STANDS — DEFER / SEPARATE`** | Reproduced: `node scripts/check-skills-drift.mjs --json` exits `1` (`wasit-dev/wasit/main/skills/wasit/SKILL.md` → `wasit-dev/wasit-skill/main/SKILL.md`; `stellar-dev` pin `052e1ccbbfbd` is clean). Handle in a separate directory-only `live-drift-resolution` PR (`node scripts/refresh-skill-directories.mjs`), zero catalog/pin impact. |
| **U13** | Fable L1 | `plugins/openai/REVIEW-CASES-2026-10-23.md:56` dead link to deleted `ll-013` file | **`STANDS — FIX NOW`** | Confirmed line 56 links to deleted `../../improvements/lumenloop/ll-013-scf-submission-award-fields.md` and says "remains tracked". Repoint to commit-pinned `063dede2` snapshot URL and note retirement to `improvements/resolved.json`. |
| **U14** | Fable L2 + Astra L3a | `.agents/rounds/2026-12-05-issues-and-improvements.md:24` shows branch & "deploying after merge" | **`STANDS — FIX NOW`** | Confirmed line 24 still shows `chore/lumenloop-drift-refresh-2026-12-06` and pending deploy. Update to `[#635]` (`0b10b53f`) and deployed version `c011e448` (plus the new follow-up PR row once merged). |
| **U15** | Astra L3b | `eval/gates.json:53` & `review-lumenloop-drift-opus.md:79` overstate comparison scope | **`STANDS — FIX NOW`** | Confirmed `eval/gates.json:53` mixes "holdout 30 counts only" with "every row is byte-identical", and `review-lumenloop-drift-opus.md:79` used 484-case `--dump-ranked` (IDs only) + holdout counts. Record exact method in the refreshed `eval/gates.json` note and add a 1-line postscript to the Opus review citing the 514-row per-lane digest proof. |
| **U16** | Fable L3 | Local `.env` held a non-guest key; `scripts/refresh-inventory.mjs` lacks `your_access.tier` guard | **`STANDS — FIX NOW`** | Confirmed `scripts/refresh-inventory.mjs:56,247-251` reads `.env` and accepts any `tier` silently. Guard CLI `refreshLumenloop()` to require `access.tier === "guest"` by default (with explicit opt-out env/flag), keeping `captureLumenloopInventory` testable; advise owner to align local `.env` to `service:raven`. |
| **U17** | Fable L4 | Retiring `ll-013` dropped project-level `totalAwardedUsd` basis caveat; `funding_search` note omits `totalPaidUsd` | **`STANDS — FIX NOW`** | Confirmed `LUMENLOOP_DESCRIPTION_NOTES.funding_search` (scored) omits `totalPaidUsd` and the XLM-era basis distinction. Do **not** touch scored text (holdout has 0 headroom); instead add an **unscored** `LUMENLOOP_REFERENCE_NOTES.funding_search` (zero routing impact). |
| **U18** | Fable L5 | 10/100 live awarded rows in `funding_search` have `totalPaidUsd` exactly 1% above `totalAwardedUsd` | **`STANDS — DEFER / SEPARATE`** | Live-verified (`awarded: true, limit: 100` → 10/100 rows, rounds 44–45 Build awards, e.g. `127800 → 129078`, `66670 → 67336.7`, `95200 → 96152`). Upstream data question for `#5627` — needs owner approval before posting. |
| **U19** | Fable L6 | Unverified non-null branches for `placeholder` and `proposal.asset` on live data | **`STANDS — DEFER / SEPARATE`** | Coverage observation only. `placeholder` becomes moot once stripped per U1; re-check `proposal.asset` when upstream populates a non-null proposal asset. |
| **U20** | Fable L7 | ADR-0013 says upstream descriptions run "up to ~4.8k characters"; `documents_search` is now 5,013 | **`STANDS — FIX NOW`** | Confirmed `documents_search` upstream description is 5,013 chars (`projects_search` 4,668). Update `research/decisions/0013-lumenloop-ng-surface-and-grounding.md:13` to `"up to ~5k characters"` while updating ADR-0013 for U1. |
| **U21** | Fable L8 | `improvements/resolved.json:184,239` `liveRecheck` range syntax & missing `ll-013` ruling comment in `resolvingRefs` | **`STANDS — FIX NOW`** | Confirmed `2026-12-06T01:12:20-21Z` / `2026-12-06T01:12:21-45Z` read like UTC offsets, and `ll-013.resolvingRefs` omits `#issuecomment-7441667149`. Rewrite ranges as two ISO timestamps (`…20Z–01:12:21Z`, `…21Z–01:12:45Z`) and add the ruling comment URL. |
| **U22** | Fable L9 | `.github/ISSUE_TEMPLATE/upstream-improvement-ready.yml:14` uses retired `ll-013` as example id | **`STANDS — FIX NOW`** | Confirmed line 14 cites `ll-013`. Replace with a live active id (`ll-008` or `ll-014`). |
| **U23** | Astra L1 (+ Fable L83) | `projects_search` `like` prose mixes two ranking explanations; `ll-014:38` says "The score describes order" | **`STANDS — DEFER / SEPARATE`** | Live-verified `projects_search({like:"soroswap",limit:10})`: rank 4 `aquarius` (`0.519`) precedes rank 5 `noether` (`0.617`), confirming `score` ≠ final rank. Upstream prose goes to `#5627` (owner approval); `ll-014:38` belongs in the separate `improvements-pipeline` pass with U8. |
| **U24** | Astra L2 | `terms_list` prose omits `job_employment_types` from vocabulary list | **`STANDS — DEFER / SEPARATE`** | Live-verified `terms_list({vocabulary:"job_employment_types"})` returns 6 values (`full_time`..`unknown`) and `inputSchema` enum already advertises it. Upstream prose omission — report to `#5627` after owner approval rather than patching locally. |
| **U25** | Astra L4 | `review-lumenloop-drift-opus.md:67` credits design-site pins `#5771`/`#5778` instead of API PRs `#5761`/`#5782`; line 61 says `exposure.mjs` unchanged | **`STANDS — FIX NOW`** | Verified via `gh api`: `#5761` (`6e149cf4`) is the API migration (`job.locations`), `#5782` is event `placeholder`, while `#5771`/`#5778` are design-site consumer pins; `scripts/exposure.mjs:28` received the post-review L3 comment edit. Add a brief postscript annotation to `review-lumenloop-drift-opus.md` (never rewrite merged `#635` commit history). |
| **U26** | Astra L5 | Dead `inventory/README.md` reference in `.agents/TODO.md:351` and `scripts/summarize-live-drift.mjs:404,514` | **`STANDS — FIX NOW`** | Confirmed `inventory/README.md` deleted in `57435ecb` (#619); stale code-formatted prose remains at `.agents/TODO.md:351`, `scripts/summarize-live-drift.mjs:404,514` (and `research/services/stellar-docs-mintlify.md:161`). Clean up all live refs. |
| **U27** | Astra L7 | `improvements/resolved.json:185,240` & `review-ll007-ll013-opus.md:152` overclaim zero golden consumers | **`STANDS — FIX NOW`** | Confirmed `eval/.ignore` & `eval/qa/.ignore` exclude `/corpus/`, `/cases.json`, `/holdout-cases.json`, etc. from `rg`. Narrow the phrasing to `"zero searchable eval/code/test consumers (protected eval/qa/corpus/** excluded by repo ignore rules)"`. |

**Summary Counts:**
- **`STANDS — FIX NOW`:** **18** unified items (7 Should-fix: U1, U2, U3, U5, U6, U7, U10; 11 Low: U13–U17, U20–U22, U25–U27)
- **`STANDS — DEFER / SEPARATE`:** **9** unified items (5 Should-fix: U4, U8, U9, U11, U12; 4 Low: U18, U19, U23, U24)
- **`REJECT / DOES NOT STAND` (whole finding):** **0** (3 specific proposed fixes rejected/corrected: local `documents_get` `oneOf` override in U4, `.dev` `UPSTREAM_DOC_LINKS` flip in U9, and changelog auto-diff in U6)

---

## Deep Technical Evaluation of High-Impact Items

### 1. U1 — Fable S1 (`placeholder` fit cliff)
- **Exact measurements (`fitEntryOutputSchema`):**
  - `lumenloop.documents_get`: `507a5786` = **9,955 chars, depth 4, `docChars` 100** → `0b10b53f` = **8,769 chars, depth 3** (collapsed `event.calendars`, `event.format`, `event.recordings`, `event.regions`, `media.audio`, `media.stream.startAt`, `proposal.asset` while expanding UI-only `placeholder`) → stripping `placeholder` = **9,988 chars, depth 4, `docChars` 100** (note: Fable's `9,997` came from a 9-char-longer type name; with U3 `Array<...>` on `confirmedBy`, final length is **9,993 chars** — still depth 4).
  - `lumenloop.documents_search`: `507a5786` = **9,917 chars, depth 2, `docChars` 100** → `0b10b53f` = **8,534 chars, depth 2, `docChars` 60** → stripping `placeholder` = **9,918 chars, depth 2, `docChars` 100** (and **9,892 chars** after U2 deduplicates `confirmedBy.items`).
  - `lumenloop.projects_get`: stays depth 2 (**9,255 → 9,229 chars** after U2).
  - `lumenloop.funding_search`: stays whole (**6,726 chars**).
- **Safety:** `placeholder` exists at only 3 output schema locations (`documents_get`, `documents_search`, `projects_get.coverage`), has zero code/test/eval consumers, and is not harvested as a catalog keyword. Stripping it recursively in `src/adapters/lumenloop-shape.ts` (schema + runtime, right beside `mine`) is minimal, forward-only, and zero-routing-risk.

### 2. U2 — Astra S1 (`output-compaction.ts` `oneOf` collision)
- **Exact Ajv reproduction:** On both `lumenloop.documents_search` (`documents.items.properties.confirmedBy.items`) and `lumenloop.projects_get` (`item.anyOf[0].properties.confirmedBy.items`), `renderNode` collapses both `oneOf` object branches at `src/catalog/output-compaction.ts:209` to `{ type: "object" }`, leaving `{"oneOf":[{"type":"object"},{"type":"object"}]}`. Ajv Draft 2020-12 returns `true` on the full schema and `false` (`oneOf: must match exactly one schema in oneOf`) on the fitted schema for both `{"kind":"lumenloop"}` and `{"kind":"project","slug":"lobstr","name":"LOBSTR"}`.
- **Safest general fix (`src/catalog/output-compaction.ts:250-255`):**
  - Because `renderNode` only widens schemas, **any** widened `oneOf` can introduce branch overlap (even when branches aren't identical, e.g. `{type:"object"}` vs `{type:["object","null"]}`).
  - In `renderNode`, whenever `key === "oneOf"` and `next !== value` (a branch changed during compaction): deduplicate with existing `distinctShapes(next)`. If `distinct.length === 1` and the node has no sibling constraint keys besides `oneOf`/`description`, unwrap to that single branch (preserving `description` if present); otherwise replace `oneOf` with `anyOf: distinct` (folding into `anyOf` if already present).
  - Also deduplicate `anyOf` with `distinctShapes(next)` when `next !== value` (and unwrap single-arm plain `anyOf`).
  - This guarantees monotonic soundness (every value valid under the original schema stays valid under the fitted schema) and eliminates `Record<string, unknown> | Record<string, unknown>[]`.

### 3. U3 — Astra S2 (Unparenthesized union arrays)
- **Exact scope:** 33 array-of-union schema sites across 13 entries (`lumenloop.documents_get`, `documents_search`, `knowledge_get`, `knowledge_search`, `projects_get`, `projects_search`, `scout.analyzeEcosystem`, `getChangelog`, `getLeaderboard`, `getPartner`, `getPartners`, `getRepoTrust`, `listContracts`, `searchProjects`, `searchResearch`). Note that `[key: string]: string | number | boolean | string[]` on `funding_search`/`terms_list` is a legitimate `anyOf` containing `string[]`, not a union array.
- **Safest clean fix:** Keep vendored `src/catalog/vendor/json-schema-types.ts` untouched (preserving its explicit zero-behavior-diff contract with `@cloudflare/codemode@0.4.2`). Instead, extend `forTypeRenderer` + `renderTypeBlock` in `src/catalog/output-compaction.ts:289-377` (which already handles tuple rest elements, empty lists, and Draft 2020-12 nullable arrays/objects via `listOf()`):
  - For a non-tuple, non-empty `array` node whose `items` renders via `typeText(items)` to a non-single-term expression (`listOf(rendered) !== `${rendered}[]``), render via `listOf(rendered)` (`Array<T>` — consistent with `output-compaction.ts:271`!) using the same marker substitution pattern as `TUPLE_REST_MARK`, preserving `nullable: true` (`Array<T> | null`) and multi-line indentation (e.g. `confirmedBy: Array<{\n...\n} | {\n...\n}>`).
  - Confirmed `test/search.test.ts:1378` (`scout.searchProjects` input) has zero union arrays, and `renderSignature` is never scored by routing.

### 4. U4 — Astra S3 (`documents_get` input schema) — Why Deferred Upstream
- `src/policy/validate.ts` is a bounded hand-rolled validator that explicitly ignores `oneOf`/`anyOf`/`not`. Putting `oneOf` on `documents_get.inputSchema` in `scripts/description-notes.mjs` would **either** strip host-side validation of `collection`/`document`/`additionalProperties` (if `properties` moved into `oneOf` branches) **or** remain unenforced at runtime (if `properties` stayed top-level beside `oneOf`).
- ADR-0013 deliberately deleted Raven's V1 `lumenloopInputSchema` override shims. Report the OpenAPI omission to `lumenloop/lumenloop-ng#5627` after owner approval; if upstream adds `oneOf`, add `oneOf` support to `src/policy/validate.ts` in a dedicated validator PR.

---

## Actionable Fix Plan (Ready to Execute)

### PR 1 — Follow-up Assurance & Hygiene PR (`STANDS — FIX NOW`, Deploy to Production)

All 18 `STANDS — FIX NOW` items fit cleanly in one focused, independently reviewed PR with **zero routing score/rank movement** and **zero security regressions**:

1. **Runtime, Schema & Compaction (`src/`):**
   - `src/adapters/lumenloop-shape.ts` (**U1**): Strip `placeholder` recursively alongside `mine` in both `stripOutputSchema` and `normalizeLumenloopOutput` (rename `stripMine` → `stripFilteredFields`).
   - `src/catalog/output-compaction.ts` (**U2, U3**):
     - In `renderNode`, when `oneOf` or `anyOf` changes during widening/collapsing, deduplicate via `distinctShapes`, unwrap single-shape plain unions, and convert widened multi-branch `oneOf` → `anyOf`.
     - In `forTypeRenderer` + `renderTypeBlock`, render arrays of multi-term/union items through `listOf()` (`Array<T>`, preserving `| null` and multi-line indenting) without altering `src/catalog/vendor/json-schema-types.ts`.
2. **Catalog Builders, Exposure & Inventory Guard (`scripts/`):**
   - `scripts/exposure.mjs` (**U6**): Add `"documents_placeholders_preview"` to `EXCLUDED_LUMENLOOP_OPS`.
   - `scripts/description-notes.mjs` (**U5, U17**):
     - Append to unscored `LUMENLOOP_REFERENCE_NOTES.projects_search`: `"Raven omits signed-in moderation \`candidates\` and per-row \`mine\` fields from \`projects_search\` responses."`
     - Add unscored `LUMENLOOP_REFERENCE_NOTES.funding_search`: `"Each submission row also carries \`totalPaidUsd\`; project-level \`totalAwardedUsd\` may include paid USD values for legacy XLM-era awards without a published SCF budget."`
   - `scripts/refresh-inventory.mjs` (**U16**): In CLI `refreshLumenloop()`, fail closed if `inventory.access?.tier !== "guest"` unless explicitly overridden (e.g. `ALLOW_NON_GUEST_LUMENLOOP_KEY=1`), keeping `captureLumenloopInventory()` unit-testable.
   - `scripts/summarize-live-drift.mjs:404,514` (**U26**): Remove dead `inventory/README.md` comments.
   - Regenerate `catalog/manifest.json` and `specs/super-spec.json` via `npm run catalog:build` and `npm run spec:build` (never hand-edit).
3. **Gate Evidence Validation & Re-fingerprint (`eval/`):**
   - `eval/lib/gate-evidence.mjs` (**U10**): Validate required non-negative integer fields (`n`, `top1`, `top3`, `top5`, `cardN`, `cardHit5`, plus `forbiddenCaptures`, `passed` on `holdout`), monotonicity (`top1 <= top3 <= top5 <= n`, `cardHit5 <= cardN <= n`), and `n` agreement with `gateConfig.<lane>.n`.
   - `eval/gates.json` (**U1, U5, U15, U17**): Verify 514/514 routing rows are byte-identical vs `0b10b53f` manifest, update manifest SHA-256 fingerprint, and write exact non-contradictory comparison wording.
4. **Tests (`test/`):**
   - `test/lumenloop-shape.test.ts` (**U1**): Add `placeholder` schema + runtime stripping assertions.
   - `test/catalog.test.ts` (**U1, U2, U3, U6**):
     - Assert `lumenloop.documents_get` fits at `maxDepth === 4` (≤ 10,000 chars) and `lumenloop.documents_search` keeps full 100-char field prose.
     - Add Ajv soundness tests on `describeOutputSchema` for `lumenloop.documents_search` and `lumenloop.projects_get` with both `{"kind":"lumenloop"}` and `{"kind":"project","slug":"lobstr","name":"LOBSTR"}`, plus a synthetic mixed-widening `oneOf` (`{type:"object"}` vs `{type:["object","null"]}`).
     - Assert `renderSignature` across all catalog entries emits zero unparenthesized union `[]`, `lumenloop.projects_get` prints `Array<...>`, and `validateArgs` accepts `["coverage","jobs"]` while rejecting scalar `"coverage"`.
     - Assert emitted-text guard rejects `"documents_placeholders_preview"`.
   - `test/gate-evidence.test.mjs` (**U10**): Replace empty `{}` `TOTALS` with valid integers and add negative cases for empty `{}`, missing/non-integer fields, and out-of-range counts.
   - `test/refresh-inventory.test.mjs` (**U16**): Add test for the non-`guest` tier guard.
5. **Docs, Receipts & Public Review Hygiene:**
   - `.agents/rounds/2026-12-05-issues-and-improvements/review-ll007-ll013-opus.md:138,142,152` (**U7, U27**): Redact credential-specific tool-count/private-lane enumeration to pass/fail + public control evidence; narrow line 152 search-scope wording (`eval/qa/corpus/**` excluded by `.ignore`).
   - `.agents/rounds/2026-12-05-issues-and-improvements/review-lumenloop-drift-opus.md` (**U15, U25**): Add concise postscript noting API producer PRs `#5761`/`#5782` vs consumer pins `#5771`/`#5778`, the post-review L3 edit at `scripts/exposure.mjs:28`, and the subsequent 514-row per-lane digest confirmation.
   - `.agents/rounds/2026-12-05-issues-and-improvements.md:24` (**U14**): Update `#635` (`0b10b53f`, version `c011e448`) and add row for this follow-up PR.
   - `research/decisions/0013-lumenloop-ng-surface-and-grounding.md:13,37` (**U1, U20**): Update `~4.8k` → `~5k` and record `placeholder` stripping alongside `mine`.
   - `improvements/resolved.json:184-185,235-240` (**U21, U27**): Fix `liveRecheck` timestamp range syntax, add `#issuecomment-7441667149` to `ll-013.resolvingRefs`, and narrow `reviewEvidence` golden-consumer wording.
   - `plugins/openai/REVIEW-CASES-2026-10-23.md:56` (**U13**): Fix dead `ll-013` link to `063dede2` snapshot URL + retirement note.
   - `.github/ISSUE_TEMPLATE/upstream-improvement-ready.yml:14` (**U22**): Replace retired `ll-013` with live `ll-008`.
   - `.agents/TODO.md:351` & `research/services/stellar-docs-mintlify.md:161` (**U26**): Remove dead `inventory/README.md` references.
6. **Verification & Deploy Gates (run bare):**
   - `npm run typecheck`, `npm test`, `npm run test:smoke`, `npm run build`, `npm run docs:lint`, `npm run improvements:lint`, `npm run secrets:scan -- --tree`, `npm run eval:routing -- --gate` (plus 514-row diff vs `0b10b53f` confirming 0 movement).
   - Independent review (different model family) → merge → `npm run deploy` → verify `/health/skills` post-deploy `checkedAt` after the next `:07Z` cron tick (**U11**).

### Separate Follow-Ups & Owner Decisions (`STANDS — DEFER / SEPARATE`)

1. **Separate Skill-Directory Refresh PR (U12):** Run `node scripts/refresh-skill-directories.mjs` to absorb the Wasit URL move (`stellar-community-catalog` & `stellarlight-catalog`), review regenerated `ecosystem-skills/INDEX.md`, no pin changes.
2. **Separate `improvements-pipeline` Hygiene PR (U8, U23b):** Update active bodies/recurrences on `ll-002`, `ll-014` (`score` ≠ order), `ll-027`, `ll-030`, `ll-039`, then run `npm run improvements:index` and `npm run improvements:lint`.
3. **Owner-Approved Upstream Notes for `lumenloop/lumenloop-ng#5627` (U4, U18, U23a, U24, plus U7 comment check):**
   - Ask owner whether to post a small batch of NG contract/data notes: `documents_get` OpenAPI `oneOf` constraint (U4), 10/100 rounds 44–45 Build rows with `totalPaidUsd = 1.01 × totalAwardedUsd` (U18), `projects_search` `like` contradictory prose (U23a), and `terms_list` prose omitting `job_employment_types` (U24).
   - Ask owner whether to trim the authenticated tool-count mention in `lumenloop/lumenloop-ng#5627#issuecomment-7449028930` (U7).
   - Operator local hygiene: align local gitignored `.env` `LUMENLOOP_API_KEY` to `service:raven` (U16).
4. **Post-`.com`-Cutover Trigger 3 (U9, U19):** Confirm `UPSTREAM_DOC_LINKS` (`https://api.lumenloop.com/v1/docs`) serves NG docs once Lumenloop flips `.com` DNS; opportunistically verify non-null `proposal.asset` when populated.
