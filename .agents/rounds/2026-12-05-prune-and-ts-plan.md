# Option C: Prune & TypeScript-Everywhere Plan — 2026-12-05

## Decision

Owner approved **Option C: Node 24 (`>=24 <25`) + npm + Vitest + strict erasable TypeScript everywhere**, rejecting a Bun runtime/toolchain migration.

### Evidence from the 2026-12-05 live Bun `1.4.5` spike (rejected)

| Check | Observed result | Impact |
|---|---|---|
| Forced-Bun `wrangler dev` (`bun --bun run dev`) | HTTP `503` on Miniflare undici dispatcher (`bun run dev` and `bun scripts/run-eval-server.mjs` returned `200` only by shelling out to Node-hosted Wrangler) | Breaks single-runtime Bun local Worker dev |
| Vitest forced on Bun (`bun --bun run test`) | `19` test failures across `8` files | Breaks existing unit/integration suite |
| Native `bun test` | Failures on `cloudflare:workers` and `vi.waitFor` | Incompatible with Cloudflare Workers test harness |
| Install speed | `npm ci` `3.77s` vs `bun install` `3.88s` | No install-time advantage |
| Security audit | `bun audit --json` incompatible with `scripts/summarize-npm-audit.mjs` | Breaks CI dependency-audit reporting |

Node 24 natively strips erasable TypeScript syntax (`erasableSyntaxOnly: true`), so retaining Node 24 + npm + Vitest gives direct `.ts` execution across scripts, evals, and tests without adding a second runtime, build step, or bundler divergence from Cloudflare Workers.

## Scope & Sequencing

Work is split into two phases around the dated truth-maintenance follow-ups (`post-2.2c` register maintenance lane, retired-finding golden checks, and `q-scf-current-round` `reverifyBy` due 2026-12-11):

- **Phase A (pre-Dec-11, strictly disjoint from `eval/qa/`):** token-only protected-scope citation scanner (`P0`), gated Tier A closed-round prune (`P1`), deadwood/docs cleanup (`P2`), and strict multi-leaf `tsconfig` foundation (`T0`).
- **Phase B (post-Dec-11, after every dated run and follow-up merges):** close the `2026-11-16-next-phase` round, prune Tier B/C (`P3`–`P4`), execute Priority 3 (`eval/qa/compiled/` case-file move), and migrate remaining maintained `.mjs`/`.js` code to strict erasable TypeScript (`T1`–`T8`).

## Phase A Waves (Active — 2026-12-05)

| Wave | Scope | Constraints |
|---|---|---|
| `P0` | Generalize `scripts/find-uncited-golden-round-json.mjs` (`--paths-file`) and run the token-only protected-scope citation scan across all Tier A round candidates | Must complete and pass before `P1` deletes any round file; prints paths and counts only (zero case text) |
| `P1` | Gated Tier A prune of closed rounds with verified zero protected-scope citations (`~187` files, `~30` `.mjs`, `~2.53 MB`) | Delete ONLY candidates cleared by `P0`; disjoint from `eval/qa/` |
| `P2` | Remove unreachable `transpileFallback()` in `eval/run-routing.mjs` and dead `eval/.build/` in `.gitignore`; fix dangling links in `.agents/TODO.md`; document `scripts/sync-usage-site.mjs` and `scripts/usage-report.mjs` in `usage/README.md`; record this roadmap and Phase B TODO | Disjoint from `P0`, `T0`, `eval/qa/`, `eval/lib/`, `scripts/agent-hooks/`, `tsconfig*.json`, `package.json`, and `src/` |
| `T0` | Strict multi-leaf `tsconfig` foundation (`tsconfig.base.json`, `tsconfig.node-base.json`, `tsconfig.worker.json`, `tsconfig.smoke.json`, `tsconfig.vitest.json`), `src/demo/eval-cost.ts:79` Worker timer fix, and root `typecheck` wiring | Zero `.mjs` renames; disjoint from `eval/qa/` and `P0`/`P2` |

## Phase B Waves (Queued — Post-Dec-11)

**Trigger:** start only after **every dated run and follow-up** (including the post-2.2c register maintenance lane and folded four-finding golden check) has merged and `systemctl --user list-timers` on `agentpc` shows no `raven-dated` or `raven-watchdog` unit.

1. **`P3`–`P4` (Tier B/C rounds prune):** close the `2026-11-16-next-phase` round with an Outcome section, delete Tier B (`533` working-folder files + `items/1.4/dated/` + `test/dated-launcher.test.mjs`) and Tier C (`62` files in the two protected golden round folders, with the five companion code edits).
2. **Priority 3 — `eval/qa/compiled/` move (opens the QA comparison epoch):** move `eval/qa/cases.json`, `eval/qa/sample.json`, and `eval/qa/tool-cases.json` into `eval/qa/compiled/` while still `.mjs`, and update `.ignore`, `scripts/agent-hooks/case-search-guard.mjs`, and their tests (see `.agents/TODO.md`, "Move the compiled case files into `eval/qa/compiled/`").
3. **`T1`–`T8` (strict erasable TypeScript everywhere):** migrate remaining maintained `.mjs`/`.js` scripts, eval runners/libraries, and test suites onto Node 24 strict erasable `.ts` in bounded, independently reviewed waves (`T1` `scripts/` hubs → `T2`–`T5` parallel leaves → `T6` fail-open hooks with 4-CLI deny probes → `T7a`–`T7c` QA epoch → `T8` remaining tests & optional `usage/report-site/`):
   - In QA epoch **`T7`**, update `eval/qa/run-qa.mjs`'s `endsWith(".mjs")` `qaImplementationSha256` filter + add a non-empty-set test so renaming to `.ts` cannot silently hash `""`, and delete the 3 test-only `eval/qa/` helpers (`eval/qa/diagnose-stable-evidence.mjs`, `eval/qa/planning-text.mjs`, `eval/qa/cluster-missing-facts.mjs`) with their tests.
   - Keep zero-build execution on Node 24 (`"engines": { "node": ">=24 <25" }`) and preserve all baseline gates (`npm run typecheck`, `npm test`, `npm run build`, `npm run docs:lint`, `npm run secrets:scan -- --tree`, plus `npm run eval:routing -- --gate` and `npm run eval:selftest` for eval waves).

## Guardrails

- Follow `AGENTS.md`: never open protected QA case text outside an authorized maintenance lane; every wave requires independent review (different model/tier from author and lead); no compatibility shims or dual formats (forward-only).
- **Headline eval hold & QA comparison epoch:** the standing QA headline-eval hold remains in effect until the post-2.2c maintenance lane and retired-finding golden checks merge. Once Phase B begins at the Priority 3 file move, treat the span from Priority 3 through `T7c` as one **QA comparison epoch**: do not start a paired or headline QA collection that straddles a wave merge, and do not pair new results against pre-epoch `qaImplementationSha256` artifacts.
