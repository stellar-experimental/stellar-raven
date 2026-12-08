# Cold-boot startup, bundle weight, and runtime-leanness audit

Date: 2026-12-08. Repo `main` baseline at `2197092f` (production deploy `307ce178`: `3,676.71 KiB` raw / `933.21 KiB` gzip, Wrangler deploy startup `82 ms`); PR 1 deferrals and telemetry subsequently landed on `main`. Synthesized from three independent read-only investigations (**Fable** `claude-fable-5-2`, **Astra** `gpt-6.2-astra`, **Neon** `gemini-4-neon`) using Wrangler metafiles, VLQ source-map attribution, `acorn` AST call-graph tracing, Node 24 (`--expose-gc`) V8 heap/CPU harnesses, offline `workerd` `1.20261201.1` probes, and read-only Cloudflare GraphQL (`workersInvocationsAdaptive` quantiles) + Workers Logs (`cf o11y telemetry query`). No protected QA case text was opened; no production request counts, usage rates, quantiles, or Ray IDs appear here (exact production figures stay in owner-controlled private storage per [`usage/README.md`](../../usage/README.md)).

## 1. Executive Conclusions (3-Way Consensus)

1. **Cold-start CPU parsing — not isolate memory — is the real operational cost.**
   - **Memory is healthy:** Production isolate memory stays well below Cloudflare's **128 MiB** limit with substantial headroom after PR `#644`, aside from occasional per-request spikes (exact production quantiles are kept in owner-controlled private storage). Local module-scope retained heap is **~8.5–9.7 MiB** (the manifest literal itself is **~2.0–3.8 MiB**, not 5.3 MiB). Trailing sampled Workers Logs showed no repeat memory-limit or unhandled-exception outcomes.
   - **Cold-start CPU is high:** Production `startupCpuTimeUs` reaches high-tail latencies hundreds of milliseconds above Wrangler's warm-machine `82 ms` deploy readout, consuming a substantial fraction of the 1,000 ms platform startup cap across a material share of invocations rather than only rare tail events (exact production quantiles and cold-start rates are kept in owner-controlled private storage).
   - **Parsing dominates startup:** In Node V8 CPU profiles, parsing/compiling the single `3.76 MB` JS entrypoint accounts for ~60 of 72 ms (`compileSourceTextModule` ~44 ms + lazy body scan ~15 ms); Zod schema initialization takes ~15 ms; manifest evaluation ~3 ms.
2. **Two avoidable eager leaks dominated cold boot at `2197092f` (`~82%` of eager wrapper bytes):**
   - `catalog/manifest.json` (`920 KB` raw / `212 KB` gzip) was statically imported at `src/catalog/load.ts` via eager paths from `src/server.ts`, `src/mcp/tools.ts`, and `src/site.ts`, so every cold `/health`, `/`, OAuth, 401 reject, and `/mcp initialize` paid to evaluate it — and `GET /` / `GET /docs` ran full Zod validation solely to print three counts (`53` operations, `8` skills, `87` sections). *(Resolved in PR 1 below.)*
   - `zod/v4/locales/*` (**64 unused human-language locale files, `269 KB` raw / `40 KB` gzip**) is pulled into the **eager** cold-boot graph because lazy Playground packages (`@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`) use `import { z } from "zod/v4"` on the shared `zod` module, defeating tree-shaking (whereas `import * as z from "zod"` used by Raven and the MCP SDK bundles only `en.js`, `2.6 KB`).
3. **One proven high-ROI startup change:** Moving the large JSON data blobs (`catalog/manifest.json`, `specs/super-spec.json`, `src/adapters/stellar-docs-anchors.json`) out of the JS bundle via Wrangler `Text` modules (compact JSON + lazy `JSON.parse`) — validated in a Wrangler `4.171.0` dry-run spike — paired with removing the unused Zod locales cut harness startup from **71.9 ms → 50.6 ms (-30%)** and boot retained heap from **9.65 MiB → 7.79 MiB**.
4. **Instrument before changing `codemode.spec()` or artifact TTL:**
   - `specs/super-spec.json` (`203 KB` raw / `49 KB` gzip) is already lazy at cold boot (`0 ms` startup) and governed by ADR-0001/0003/0013. Before PR 1, `codemode.spec()`, `codemode.catalog()`, and `codemode.describe()` emitted **zero telemetry**, so historical oversized `no-operations` Playground truncations could not be cleanly attributed. Instrument dispatch (`codemodeHelpers`) + move `super-spec.json` to a lazy `Text` module first; revisit retirement only after 14–30 days of data.
   - Add `ageMs` (`Date.now() - Date.parse(meta.createdAt)`) to `artifact_read` hits (`kind: "read" | "info"`). Production ingest uses 100% head sampling (`head_sampling_rate: 1`), but Workers Logs clips at 7 days and wide multi-day scans can downsample at read time (`abr_level > 1`, where independent 1-in-N downsampling co-samples write→read pairs at only ~1/N²); logging `ageMs` directly makes every `artifact_read` hit self-contained without cross-request joins for bounding how many current hits a shorter TTL would drop.
5. **Keep `recoveryHint.mode=conditional-alternatives` out of this track:** It fires on a large share of successful MCP executes by design (ADR-0007) with negligible host cost; any change is model-facing and belongs under its existing `.agents/TODO.md` item with measured QA evidence.

---

## 2. Bundle & Eager-Evaluation Baseline (`dist/server.js` @ `2197092f`)

Single-file minified bundle: **3,764,954–3,768,108 B** raw (`~3,677 KiB`) / **955,612–956,462 B** gzip (`~933 KiB`). Only two dynamic `import()` seams exist today (`src/executor/runner.ts:42` → `./run.ts`, `src/server.ts:205` → `./demo/chat`), both still inlined into the single JS file by esbuild so V8 scans/preparses all 3.76 MB at cold boot.

| Rank | Module / Package | Raw Bytes | Solo Gzip | Eval Timing | Notes |
|---:|---|---:|---:|---|---|
| 1 | `catalog/manifest.json` | 920,101 | ~207–212 KiB | **EAGER** | `src/catalog/load.ts:2`; 72.3% (`~697 KB`) is `outputSchema` (`~329 KB` dropped by `fitEntryOutputSchema` at runtime). |
| 2 | `zod` (total; of which `zod/v4/locales/*` 64 files) | 478,899 (`268,734` locales) | ~100 KiB (`~40 KiB` locales) | **EAGER** | Locales poisoned into eager chunk by lazy `@ai-sdk/*` named `z` import. |
| 3 | `src/adapters/stellar-docs-anchors.json` | 259,206 | ~63–65 KiB | Lazy (`execute`) | Loaded on every `execute`, including non-Docs scripts (`src/adapters/stellar-docs.ts:9`). |
| 4 | `@ai-sdk/openai` | 236,879 | ~55 KiB | Lazy (`chat`) | Playground only (`src/demo/chat.ts:18`). |
| 5 | `@modelcontextprotocol/server` + `core`/`agents` | 215,340–216,022 | ~54 KiB | **EAGER** | Core MCP server (`src/server.ts:11-12`). |
| 6 | `specs/super-spec.json` | 202,797 | ~48–50 KiB | Lazy (`execute`) | Loaded on every `execute` (`src/executor/run.ts:21`); `resolveSpecRefs()` runs on first `codemode.spec()`. |
| 7 | `ai` | 179,105–179,334 | ~46 KiB | Lazy (`chat`) | Playground only. |
| 8 | `@ai-sdk/google` | 176,158–176,177 | ~47 KiB | Lazy (`chat`) | Unused in production `DEMO_MODELS` (only `DEMO_MODEL_OVERRIDE` gauntlets). |
| 9 | `@ai-sdk/anthropic` | 154,763–155,471 | ~34 KiB | Lazy (`chat`) | Playground only (`haiku` fallback). |
| 10 | `@ai-sdk/provider(-utils)` + `@ai-sdk/gateway` + `@vercel/oidc` | ~230,000 | ~61 KiB | Lazy (`chat`) | Playground only. |
| 11 | `@cloudflare/workers-oauth-provider` | 122,438–125,555 | ~33 KiB | **EAGER** | Core OAuth (`src/server.ts:10`). |
| 12 | `acorn` | 123,989–123,997 | ~35 KiB | Lazy (`execute`/`chat`) | Shared by `@cloudflare/codemode` and `src/demo/tools.ts:9`. |
| 13 | `src/site.ts` + `src/demo/page.ts` | ~127,500 | ~42 KiB | **EAGER** | HTML/CSS templates constructed on `/mcp` and `/health` cold boots. |
| 14 | `workers-ai-provider` | 43,314 | ~13 KiB | Lazy (`chat`) | Playground only (pending `cs-010`). |
| 15 | `@cloudflare/codemode` | ~7,800 | ~3 KiB | Lazy (`execute`) | Core sandbox wrapper. |

**Already shipped (do not repeat):** PR `#644` (`90c6d390`: `minify: true`, `upload_source_maps: true`, fonts + `/og.png` extracted to `public/` assets, lazy `src/executor/runner.ts` and `src/demo/chat.ts`) and PR `#645` (`34a93cdc`: hoisted `catalog.sources`, `-52 KB` manifest, trimmed `super-spec.json`).

---

## 3. Experimental Evidence (Node V8 Harness + Offline `workerd`)

| Variant (Fable 25-run median, Node 24 V8) | JS Bundle Bytes | Startup | Retained Heap |
|---|---:|---:|---:|
| Baseline (`2197092f`) | 3,764,941 | 71.9 ms | 9.65 MiB |
| Manifest as JS string + lazy `JSON.parse` | 3,813,247 | 65.4 ms | 9.55 MiB |
| All 3 JSONs as JS strings + lazy `JSON.parse` | 3,824,057 | 62.9 ms | 9.55 MiB |
| Unused `zod/v4/locales/*` stubbed (`en` only) | 3,498,455 | 65.4 ms | 9.51 MiB |
| Both string-JSON + locales stubbed | 3,557,569 | 58.4 ms | 9.41 MiB |
| **JSON outside JS (Wrangler `Text` modules) + locales stubbed** | **2,117,529** | **50.6 ms (-30%)** | **7.79 MiB** |

- **Astra offline `workerd` `1.20261201.1` probe:** Moving raw manifest construction inside `getCatalog()` kept the manifest unallocated through `/health`, `/health/skills`, `/playground`, OAuth 401 reject, and `/mcp` `initialize` + `tools/list`, while first `search` and sandboxed `codemode.spec()` (all 56 paths) passed cleanly.
- **Wrangler `4.171.0` `Text` module spike (Fable):** Adding `rules: [{ type: "Text", globs: [...] }]` moved `catalog/manifest.json` and `specs/super-spec.json` out of `server.js` (`3,765 KB → 2,642 KB`). Caveat: Wrangler uploads `Text` modules verbatim, so the uploaded text must be compact JSON (not pretty-printed `1.77 MB`), and Vitest (Node + Workers pool) must resolve the same import to a string.

---

## 4. Prioritized Execution Plan & Stop Rules

Tracked in [`.agents/TODO.md`](../../.agents/TODO.md) under `## Observability and retention`. No separate `.agents/` directory is warranted (per [`.agents/README.md`](../../.agents/README.md)); open an ephemeral `.agents/rounds/<date>-cold-boot.md` ledger only when implementation begins.

### PR 1 — Telemetry + Zero-Risk Cold-Boot Deferrals (**Landed on `main`**; Zero Model Impact)
1. **Added `ageMs` to `artifact_read` hits** (`kind: "read" | "info"`): computes `Date.now() - Date.parse(r.artifact.createdAt)` in `src/executor/providers.ts` (omits invalid/negative values and all misses/errors) and allowlists `ageMs` in `src/observability.ts`.
2. **Added `codemodeHelpers` counters** (`{ spec, catalogFull, catalogCompact, describe, search }`) at host dispatch in `src/executor/providers.ts` and attached them to existing `execute` and `demo-execute` events (`ok: true` and `ok: false`, `null` on unexpected runner throw; no script text, raw IDs, or extra log lines).
3. **Generated static `CATALOG_COUNTS`** (`operations`, `skills`, `sections`) from `scripts/build-family-text.mjs` (`prebuild`) so `GET /` and `GET /docs` (`src/site.ts`) never instantiate or validate the catalog.
4. **Deferred non-boot loads:** folded `src/catalog/load.ts` into a single async `loadCatalog()` loader, lazy-loaded `src/site.ts` / `src/demo/page.ts` on HTML routes, lazy-loaded `specs/super-spec.json` on first `codemode.spec()`, and lazy-loaded `src/adapters/stellar-docs-anchors.json` on first Docs search anchor lookup.
- **Verified locally:** all bare gates (`typecheck`, `test`, `test:smoke`, `build`, `docs:lint`, `secrets:scan -- --tree`, `eval:routing -- --gate`, `eval:selftest`), static `esbuild` import-graph regression guard (`test/site-lazy-counts.test.ts`), and isolated offline `workerd` cold-boot smoke test (`test/smoke/cold-boot-lazy.test.ts`) confirming `/health`, `/health/skills`, `/`, `/docs`, `/playground`, OAuth 401, and `/mcp` `initialize`/`tools/list` never allocate the catalog.
- **Post-deploy check:** confirm `artifact_read.ageMs` and `execute` / `demo-execute` `codemodeHelpers` appear in Workers Logs after deploy.

### PR 2 — Move Large JSON Out of JS (`Text` Modules + Compact Emission)
1. **Emit compact runtime text** (or compact `.json.txt` build outputs) for `catalog/manifest.json`, `specs/super-spec.json`, and `src/adapters/stellar-docs-anchors.json`, configure Wrangler `Text` module `rules` in `wrangler.jsonc`, and `JSON.parse` on first use with clean Vitest (Node + workerd) resolution.
2. **Measure before/after:** Commit a small non-gate `scripts/measure-startup.mjs` harness (25 alternating runs: startup ms + retained heap), compare `npm run build` raw/gzip upload, and verify production `startupCpuTimeUs` P90/P99 by `scriptVersion` 24 hours post-deploy via Cloudflare GraphQL.
3. **Optional paired check:** Evaluate `compatibility_date >= 2026-11-17` (`new_module_registry`) and whether `zod/v4/locales/*` can be cleanly excluded without fragile third-party patching.
- **Stop if:** Harness startup gain is `<10%`, total upload grows `>5%`, Vitest requires more than one small loader shim, or `DynamicWorkerExecutor` / OAuth / `test:smoke` breaks.

### PR 3 — Telemetry-Gated & Owner-Decision Follow-Ups (Wait 14–30 Days Post-PR 1)
- **3a. R2 artifact TTL decision:** Use 14+ days of `artifact_read.ageMs` (across complete 7-day lifetimes) to bound how many current hits a **shorter** TTL (e.g., 1d vs 7d) would lose. Note that `ageMs` is logged only on hits and expired artifacts (`src/artifacts/store.ts`) return the same `ARTIFACT_NOT_FOUND` miss as nonexistent IDs, so hit ages alone cannot establish latent demand **beyond** the current 7-day TTL (a 30-day extension requires separate miss-rate or expired-vs-missing evidence). Any approved TTL change must move `src/auth/retention.ts`, R2 bucket lifecycle, `docs/operations.md`, and `/terms` together.
- **3b. `codemode.spec()` / Playground discovery disposition:** If 14–30 days of `codemodeHelpers` counters on `execute` and `demo-execute` show near-zero organic `spec` use on both surfaces, propose an ADR-0001 amendment to retire `codemode.spec()` + `specs/super-spec.json` (`-203 KB` raw / `-49 KB` gzip). Because `codemodeHelpers.catalogFull` counts all non-`compact: true` `codemode.catalog(...)` dispatch attempts before validation (including `{ service }`/`{ kind }` filtered views and rejected invalid arguments), pair `catalogFull > 0` with `resultOriginalChars` / `resultTruncated` on the same event before adding a Playground steering line to `src/demo/prompt.ts` (gated on the Playground semantic eval per ADR-0008).
- **3c. Playground bundle isolation (owner decision):** Production Playground does not use `@ai-sdk/google` (`176 KB` raw / `47 KB` gzip), and the entire Playground AI stack + `zod/v4/locales` accounts for `~1.36 MiB` (`36.9%`) of the Worker upload. Splitting `/playground/chat` to a Service-Bound Worker trades against `.agents/TODO.md` ("Consider consolidating the auxiliary Workers") and waits on `cs-010` (`workers-ai-provider`); revisit only if PR 2 leaves production `startupCpuTimeUs` above target.

---

## 5. Explicitly Deferred / Rejected

- **Serving `catalog/manifest.json` from KV, R2, or Workers Assets:** Rejected — adds async I/O latency, failure modes, and deploy-skew risk with no advantage over Wrangler `Text` modules.
- **Splitting `outputSchema` into a separate runtime manifest shard (`-329 KB` dead unfitted bytes):** Deferred — only worth revisiting if warm isolate memory or PR 2 startup remains constrained; keep single manifest until then to avoid dual-schema maintenance.
- **Dropping runtime manifest validation (`loadManifest`) or keep-names:** Rejected — validation costs ~5 ms once per isolate and is intentionally fail-closed (`src/catalog/search.ts:298-303`); keep-names costs ~0.7 ms.
- **Modifying `recoveryHint.mode=conditional-alternatives` in this workstream:** Held — model-facing change governed by ADR-0007 and its existing `.agents/TODO.md` item.
- **Replacing `@cloudflare/workers-oauth-provider`, `@modelcontextprotocol/server`, or `acorn`:** Rejected — load-bearing core dependencies.
