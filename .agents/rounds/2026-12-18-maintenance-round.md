# Maintenance round — 2026-12-18

## Scope

Started at `main` (`12250df1`): 0 open PRs, 6 open issues (`#684`–`#689`), and 49 active
`improvements/` records. Lead: Gemini 4 Neon (`gemini-4-neon`, high). Execution lanes:
Rex Codex Astra (`gpt-6.3-astra`, high). Independent review: Claude Fable (`claude-fable-5-2`,
high), plus Claude Opus (`claude-opus-5-5`, high) pre-check on Lane A. No paid QA/eval runs;
no protected QA case text opened; standing holds (post-2.2c isolated maintenance lane, Phase B
`P3`–`P4`/`eval/qa/compiled/`/`T1`–`T8`, and Owner Decisions 1–5) remained untouched.

This PR (`chore/drift-684-688-refresh`) carries Lane A (live drift `#684`–`#688`, Horizon
monitor, and `eval/gates.json` manifest fingerprint update) plus the deleted-branch archive index
for the two squash-merged local branches retired on 2026-12-18. Companion PRs in the same round
carry Lane B (`#689` root lockfile fix) and Lanes C/D (improvements updates and codebase/TODO
hygiene).

## Lane A — Live drift (`#684`, `#685`, `#686`, `#687`, `#688`) and Horizon monitor

- **Inventories & generated surfaces:** Refreshed `inventory/lumenloop.json` (27 OpenAPI ops,
  11 public / 2 stubs; `documents_search` stream sort prose, `funding_search` and
  `projects_search` removing `sdf_assets_liquidity` from funding-program enums and `maxItems`
  5 → 4, deferred `projects_readings_list` ranking/trend expansion), `inventory/stellar-light.json`
  (1.9.182 → 1.9.186, 44 ops; `scout.searchProjects` / `Project.category` adding `Community` and
  `Content` and reordering `Partner Integration`), `inventory/stellar-docs.json` &
  `inventory/stellar-docs-titles.json` (988 → 989 pages: 12 added, 11 removed, 6 retitled in
  place), and `src/adapters/stellar-docs-anchors.json` (985 → 987 pages, 4,192 → 4,416 rendered
  IDs, 4,164 labels, 77 ambiguous headings). `stellar-dev` skill pin remained synced at
  `5ced167888cc`. One sitemap page (`/docs/build/guides/conventions/verify-deployed-contract`)
  appeared in the anchor map while remaining absent from both `llms.txt`-derived title snapshots
  (tracked as a residual Docs index observation; no runtime error).
- **Exposure & consumer checks:** `catalog/manifest.json` stays 148 entries (53 exposed ops);
  `specs/super-spec.json` stays 56 callable paths. `projects_analytics_get` remains a name-only
  stub; Scout `GET /api/quality` and `GET /api/verify` were deeply equal and remain excluded.
  Nine paired input-validation probes and 4,164/4,164 Docs heading checks passed; zero runtime,
  adapter, or eval consumer edits warranted.
- **Routing proof & re-baseline decision:** Against `12250df1` (`da2d0d10261f`), full serialized
  array comparisons across all 514 rows (without opening holdout or confirmation-only rows) showed:
  - `skills` (12: 8/12/12; `8e0a1be7ad4e`) and `protocol-history` v1 (12: 6/7/7, 3/4 controls;
    `f3e55d58ad36`): bit-for-bit identical.
  - `legacy` (338: 237/293/322, `card@5` 124/179; 23 changed rows: 20 score-only, 3 top-five
    membership), `holdout` (30: 7/15/16, `card@5` 16/30, 9 forbidden captures, 12 passed; 6
    changed rows: 2 score-only, 4 top-five membership, counts only), and `extended` (122:
    100/114/117; 29 changed rows: 25 score-only, 1 reorder, 3 top-five membership): zero grade
    flips and identical totals across every lane.
  - Causal single-service substitution reproduced all 58 diffs as the disjoint union of Lumenloop
    funding prose (3 legacy), Scout category enum keywords (3 legacy), and Docs title vocabulary
    (`token` crossing the 30% DF cutoff from 3/12 to 4/12 Docs ops; 17 legacy, 6 holdout, 29
    extended).
  - **Decision:** Lane A (`gpt-6.3-astra`) and its pre-check reviewer (`claude-opus-5-5`) held the
    evidence refresh under the lane brief's strict zero-rank-diff stop rule because 58 rows moved
    (11 ranked top-five list changes). The lead (`gemini-4-neon`) accepted the `eval/gates.json`
    manifest fingerprint update (`da2d0d10261f` → `f9f2141daf16`) with all thresholds and
    `acceptedTotals` unchanged, because zero grades, top-1/3/5 counts, exact-card hits, holdout
    passes, or forbidden captures changed and every diff was causally traced to three disjoint
    upstream vocabulary/text updates. Independent reviewer `claude-fable-5-2` independently
    reproduced every lane SHA-256 hash and the 3-way disjoint causal split and concurred with the
    fingerprint update (`PASS WITH FINDINGS`; all 3 Should-fix and Low ledger items reconciled
    before commit).
  - Free diagnostic `npm run eval:protocol-history` reported `source-expired` on both pinned v2
    contracts (zero scored; pins untouched).
- **Horizon protocol-ceiling monitor (PASS, 2026-12-18):** Direct `scout.explainRepo` on
  `stellar/stellar-horizon` returned `MaxSupportedProtocolVersion = 30`, `generatedAt`
  `2026-12-18T16:47:55.229Z`, `scannedRef` `21c946cd565710f45a1f4bf513df8e25d6e5e3ef`,
  `answerSource` `stellarlight-code-scan`; verified against `internal/ingest/main.go#L38` at that
  commit.

## Deleted merged branches archive

Two squash-merged local branches with zero upstream or `improvements/resolved.json` SHA pins were
archived outside the repo in bundle `raven-branches-2026-12-18.bundle` (under the owner's
`raven-next-phase` backup directory; verified via `git bundle verify` and bare-clone commit
checks) before local deletion, and their stale `origin/` tracking refs were pruned:

- `refs/heads/fix/docs-linked-headings` → `8f59913304505b3b18690d33cc031b871f019112` (squash-merged in `#682` `a5123b98`)
- `refs/heads/maintenance/dec16-upstream-audit` → `cad637499576ce352ef25e5eed62bd2a69920955` (incl. `d8ed71e4fd78aa0eb10aa586915860b8069091fe`; squash-merged in `#681` `6a42c697`)

## Verification (final PR B tree — 2026-12-18)

All bare commands run after staging this ledger and `.agents/README.md` (stamp `2026-12-18T17:15Z`):

| Command | Exit | Result |
|---|---:|---|
| `npm run typecheck` | 0 | All 4 tsconfig projects passed |
| `npm test` | 0 | 4,196 tests in 172 files passed |
| `npm run build` | 0 | Wrangler dry-run bundle passed |
| `npm run test:smoke` | 0 | 185 tests in 10 files passed |
| `npm run eval:selftest` | 0 | All self-test assertions passed |
| `npm run eval:routing -- --gate` | 0 | `GATE PASS`, committed evidence verified (`f9f2141daf16`) |
| `npm run eval:qa:lint -- --stale --enforce-floors` | 0 | 0 errors, 99 warnings |
| `npm run eval:qa:register -- --check` | 0 | Up to date |
| `npm run improvements:lint` | 0 | 49 findings valid |
| `npm run docs:lint` | 0 | `docs lint ok` |
| `npm run secrets:scan -- --tree` | 0 | Staged tree + gitleaks clean |

## Outcome

- **Lane A verdict:** Approved after independent `claude-fable-5-2` review and full reconciliation.
- **Remaining risks:**
  - Holdout lane sits at zero slack (`7/15/16`, `9` forbidden captures); four holdout rows shifted
    top-five membership this round without flipping grades, so the next Docs vocabulary shift could
    breach the gate until a general routing repair lands.
  - Both pinned v2 protocol-history contracts remain `source-expired` (per standing hold).
  - `/docs/build/guides/conventions/verify-deployed-contract` appears in the sitemap/anchor map
    but not yet in `llms.txt` title snapshots.
  - Companion `plugins/openai/domain-verification` lockfile retains 6 advisories (5 high `ws`
    blocked on exact `ws 8.21.0` pins; 1 critical `vite` separately fixable and deferred to a
    follow-up per the zero-vuln lockfile criterion).
- **Retention:** Retained because `eval/gates.json` cites this ledger for the 2026-12-18 live-drift
  evidence and `.agents/README.md` indexes it for the deleted-branch archive.
