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

## Phase A Waves (Completed — 2026-12-05)

All four Phase A waves merged to `main` on 2026-12-05 with independent cross-model reviews and green 6/6 CI checks:

| Wave | PR & Commit | Scope & Outcome |
|---|---|---|
| `P2` | `#629` (`7b559725`) | Removed unreachable `transpileFallback()` in `eval/run-routing.mjs` and dead `eval/.build/` in `.gitignore`; fixed dangling links in `.agents/TODO.md`; documented `scripts/sync-usage-site.mjs` and `scripts/usage-report.mjs` in `usage/README.md`; recorded this roadmap and queued Phase B in `.agents/TODO.md`. Reviewed by `gpt-6.2-astra`. |
| `T0` | `#630` (`e9f127c7`) | Added strict multi-leaf `tsconfig` foundation (`tsconfig.base.json`, `tsconfig.node-base.json`, `tsconfig.worker.json`, `tsconfig.smoke.json`, `tsconfig.vitest.json`), fixed `src/demo/eval-cost.ts:79` Worker timer check, and wired all 4 leaves into `npm run typecheck` (0 `@types/node` bleed in worker/smoke). Reviewed by `claude-opus-5-5`. |
| `P0` | `#631` (`dfa7bb35`) | Generalized `scripts/find-uncited-golden-round-json.mjs` with `--paths-file` / `--json-key` token-only scanning across all 13 protected scopes + `improvements/`, same-line sibling citation matching, `realpathSync` symlink-safe entrypoint, strict path/protected-target validation, byte-stable `--json` output, and 19/19 tests. Tier A scan: `187` total → `17` cited, `170` uncited. Reviewed by `claude-fable-5-2`. |
| `P1` | `#632` (`f054dcf7`) | Pruned **168** verified zero-citation Tier A files under `.agents/rounds/` (`28,521` lines / `2.08 MiB` removed, including `29` `.mjs` + `2` `.mts` scripts and 4 emptied round folders); preserved all **19** live-cited Tier A files (`13` direct protected-scope, `4` `improvements/` sibling-cited, `2` live script/gate-cited in `eval/gates.json:55` and `eval/qa/heldout-read.sh:44`); left open Dec 11 (`533` files) and protected golden-round (`62` files) untouched. Reviewed by `claude-fable-5-2`. |

## Phase B Waves (Queued — Post-Dec-11)

**Trigger:** start only after **every dated run and follow-up** (including the post-2.2c register maintenance lane and folded four-finding golden check) has merged and `systemctl --user list-timers` on `agentpc` shows no `raven-dated` or `raven-watchdog` unit. *(Verified on 2026-12-08: `agentpc` has `0` `raven-dated`/`raven-watchdog` units and `agentpc:~/.local/state/raven-dated/2.1-EXPOSURE.txt` is intact and unread; the remaining post-2.2c blockers are the maintenance lane due `2026-12-11` and its separate `eval/corpus/PROVENANCE.md` guide audit or owner acceptance.)*

1. **`P3`–`P4` (Tier B/C rounds prune):** close the `2026-11-16-next-phase` round with an Outcome section, delete Tier B (`533` working-folder files + `items/1.4/dated/` + `test/dated-launcher.test.mjs`) and Tier C (`62` files in the two protected golden round folders, with the five companion code edits).
2. **Priority 3 — `eval/qa/compiled/` move (opens the QA comparison epoch):** move `eval/qa/cases.json`, `eval/qa/sample.json`, and `eval/qa/tool-cases.json` into `eval/qa/compiled/` while still `.mjs`, and update `.ignore`, `scripts/agent-hooks/case-search-guard.mjs`, and their tests (see `.agents/TODO.md`, "Move the compiled case files into `eval/qa/compiled/`").
3. **`T1`–`T8` (strict erasable TypeScript everywhere):** migrate remaining maintained `.mjs`/`.js` scripts, eval runners/libraries, and test suites onto Node 24 strict erasable `.ts` in bounded, independently reviewed waves (`T1` `scripts/` hubs → `T2`–`T5` parallel leaves → `T6` fail-open hooks with 4-CLI deny probes → `T7a`–`T7c` QA epoch → `T8` remaining tests & optional `usage/report-site/`):
   - In QA epoch **`T7`**, update `eval/qa/run-qa.mjs`'s `endsWith(".mjs")` `qaImplementationSha256` filter + add a non-empty-set test so renaming to `.ts` cannot silently hash `""`, and delete the 3 test-only `eval/qa/` helpers (`eval/qa/diagnose-stable-evidence.mjs`, `eval/qa/planning-text.mjs`, `eval/qa/cluster-missing-facts.mjs`) along with `test/qa-stable-evidence.test.mjs`, `test/qa-planning-text.test.mjs`, and the `cluster-missing-facts.mjs` entry in `test/quarantine-reader-rejection.test.ts`.
   - Keep zero-build execution on Node 24 (`"engines": { "node": ">=24 <25" }`) and preserve all baseline gates (`npm run typecheck`, `npm test`, `npm run build`, `npm run docs:lint`, `npm run secrets:scan -- --tree`, plus `npm run eval:routing -- --gate` and `npm run eval:selftest` for eval waves).

## Guardrails

- Follow `AGENTS.md`: never open protected QA case text outside an authorized maintenance lane; every wave requires independent review (different model/tier from author and lead); no compatibility shims or dual formats (forward-only).
- **Headline eval hold & QA comparison epoch:** the standing QA headline-eval hold remains in effect until the post-2.2c maintenance lane and retired-finding golden checks merge. Once Phase B begins at the Priority 3 file move, treat the span from Priority 3 through `T7c` as one **QA comparison epoch**: do not start a paired or headline QA collection that straddles a wave merge, and do not pair new results against pre-epoch `qaImplementationSha256` artifacts.
