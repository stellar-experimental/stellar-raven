# Live drift resolution — 2026-12-19

## Scope

Started at `main` (`b3c59c68`): 0 open PRs and 4 open inventory-drift issues (`#699`–`#702`).
Resolves live inventory drift, runs the drift-triggered Horizon protocol-ceiling monitor, and
updates the `eval/gates.json` manifest fingerprint. No paid QA or model-calling evals; no
protected QA case text opened; standing holds (Dec 19 20:00 UTC startup-CPU check, Dec 22/26/27
manual follow-ups, Phase B `P3`–`P4`/`eval/qa/compiled/`/`T1`–`T8`, and Owner Decisions 1–5)
remained untouched.

## Lanes

| Lane | Model / Effort | Scope | Status |
|---|---|---|---|
| Author / Lead | Gemini Neon (high) | Drift refresh (`#699`–`#702`), Horizon monitor, gate re-baseline, verification | Complete |
| Independent review | Codex Astra (`gpt-6.3-astra`, high; `codex exec --sandbox read-only`) | Independent diff, `diff-inventory.mjs`, SHA-256, routing gate, and Horizon source check | `PASS WITH FINDINGS` (0 Blocking, 1 Should-fix, 0 Low; reconciled here) |

## Ledger

### Live drift (`#699`, `#700`, `#701`, `#702`)

- **Regeneration commands:**
  - `node scripts/refresh-inventory.mjs`: updated `inventory/lumenloop.json`,
    `inventory/stellar-docs.json`, and `inventory/stellar-docs-titles.json`;
    `inventory/stellar-light.json` (`2026-12-18T16:47:43.963Z`) and `inventory/stellar-org.json`
    (`2026-11-14T17:31:23.523Z`) unchanged.
  - `npm run docs:anchors:build`: updated `src/adapters/stellar-docs-anchors.json`
    (`988` pages, `4,445` headings, `77` ambiguous headings, `15` changed/added pages, `1` removed
    page; `2` added `/docs/build/guides/testing/test-environment` and
    `/docs/tools/stellar-scaffold`, `1` removed `/docs/tools/scaffold-stellar`, `13` updated in
    place).
  - `node scripts/check-skills-drift.mjs`: `stellar-dev` stays synced at `5ced167888cc`.
  - `node scripts/build-catalog.mjs`, `npm run family-text:build`, `npm run spec:build`:
    `catalog/manifest.json` stays `148` entries (`53` operations; `searchable-projection`
    `97a0635a12aa`, `operation-records` `95f9d93308ae` unchanged); `specs/super-spec.json` stays
    `56` callable paths. Both files changed only `generatedAt` / `fetchedAt` timestamps.
- **Classification & exposure check (`node scripts/diff-inventory.mjs`):**
  - `inventory/lumenloop.json` (`#699`): `surface`, `text`, and `deep` all exit `0`
    (`paths identical: true`, `components identical: true`). Changelog advanced `799 -> 843`;
    breaking cursor `2026-12-19` (`asks_get: answer field about.contribution.askState admits "draft"`)
    affects only `asks_get`, which stays in `EXCLUDED_LUMENLOOP_OPS` (`scripts/exposure.mjs:52`).
    Zero public tool, schema, routing-text, or policy changes.
  - `inventory/stellar-docs.json` (`#700`) & `inventory/stellar-docs-titles.json` (`#702`):
    `surface`, `text`, and `deep` all exit `0`. Page index moved `989 -> 991`
    (`/_llms/build.txt` `197 -> 199`, `/_llms/tools.txt` split out with `104` pages, `/llms.txt`
    `294 -> 190`). Titles added `/docs/build/guides/conventions/verify-deployed-contract`,
    `/docs/build/guides/testing/test-environment`, and `/docs/tools/stellar-scaffold` and removed
    `/docs/tools/scaffold-stellar`, with zero catalog keyword delta.
  - `src/adapters/stellar-docs-anchors.json` (`#701`): section anchor index refreshed (`987 -> 988`
    pages, `4,445` headings, `77` ambiguous headings).
- **Routing comparison & re-baseline decision:**
  - Compared refreshed `catalog/manifest.json` (`a14020cfdd65`) against `b3c59c68` (`f9f2141daf16`)
    across all `514` routing rows by full serialized lane array hashes without opening holdout or
    confirmation-only rows: `legacy` (`a527b34100b9`), `extended` (`21948255bdd5`), `skills`
    (`8e0a1be7ad4e`), `holdout` (`624820e6b894`), `protocol-history` v1 (`f3e55d58ad36`), and
    `overlay` (`a3ef089da6a1`) are bit-for-bit identical.
  - Decision: updated `eval/gates.json` manifest SHA-256 (`f9f2141daf16` -> `a14020cfdd65`),
    `baselinedAt`, `localTrace`, and `evidence.notes`, leaving all thresholds and `acceptedTotals`
    unchanged.
  - Free diagnostic `npm run eval:protocol-history` exited `1` (`source-expired` on both v2
    contracts; zero scored; pins untouched).

### Horizon protocol-ceiling monitor (`2026-12-19`, PASS)

- Direct `GET https://stellarlight.xyz/api/repos/explain?repo=stellar/stellar-horizon&q=Which+Horizon+ingestion+constant+pins+the+highest+supported+protocol+version%2C+and+what+is+its+value%3F`
  returned HTTP `200`, `MaxSupportedProtocolVersion = 30`, `generatedAt`
  `2026-12-19T13:05:19.248Z`, `scannedRef` `21c946cd565710f45a1f4bf513df8e25d6e5e3ef` (`21c946c`),
  `answerSource` `stellarlight-code-scan`.
- Verified against GitHub `stellar/stellar-horizon` `internal/ingest/main.go#L38` at commit
  `21c946cd565710f45a1f4bf513df8e25d6e5e3ef`: `MaxSupportedProtocolVersion uint32 = 30`.
- Recorded passing reading in `.agents/TODO.md`.

### Independent review

- Codex Astra (`gpt-6.3-astra`, high effort, read-only) reviewed the 8-file diff against `b3c59c68`:
  **PASS WITH FINDINGS** (0 Blocking, 1 Should-fix, 0 Low).
- Confirmed all 6 `diff-inventory.mjs` checks, `asks_get` exclusion, timestamp-only diffs on
  `catalog/manifest.json` and `specs/super-spec.json`, exact byte-reproducible manifest build,
  bit-for-bit equality across all 514 routing rows and overlay, passing routing gate, and pinned
  Horizon source value `30`.
- **Reconciled Should-fix:** added this round ledger (`.agents/rounds/2026-12-19-live-drift.md`)
  capturing the re-baseline decision, Horizon probe receipt, and verification table, and linked it
  from `eval/gates.json`.

## Verification

| Command | Exit | Result |
|---|---:|---|
| `npm run typecheck` | 0 | All 4 tsconfig projects passed |
| `npm test` | 0 | 4,208 tests in 173 files passed |
| `npm run test:smoke` | 0 | 185 tests in 10 files passed |
| `npm run build` | 0 | Wrangler dry-run passed (`3774.27 KiB` / `942.57 KiB` gzip) |
| `npm run eval:routing -- --gate` | 0 | `GATE PASS`, committed evidence verified (`a14020cfdd65`) |
| `npm run eval:selftest` | 0 | All self-test assertions passed |
| `npm run eval:qa:lint -- --stale --enforce-floors` | 0 | 0 errors, 100 warnings |
| `npm run docs:lint` | 0 | `docs lint ok` |
| `npm run secrets:scan -- --tree` | 0 | `secret-scan: clean (+ gitleaks)` |

## Outcome

- Branch `chore/drift-2026-12-19` is ready for owner review, merge, authorized deploy, and
  post-deploy verification before closing `#699`, `#700`, `#701`, and `#702` (`Refs #699, #700, #701, #702`).
- Retained evidence: this ledger is cited by `eval/gates.json` (`evidence.notes`) for the
  `2026-12-19` manifest fingerprint re-baseline (`f9f2141daf16` -> `a14020cfdd65`) and Horizon
  monitor receipt.
