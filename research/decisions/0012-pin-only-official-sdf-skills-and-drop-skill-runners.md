# ADR-0012: Pin only the official SDF skills, and remove skill runners

Status: accepted, 2026-11-30 (owner decision). Independent review of the implementation is
outstanding.

## Decision

1. Raven pins one skill source: [`stellar/stellar-dev-skill`](https://github.com/stellar/stellar-dev-skill),
   the eight official Stellar Development Foundation developer skills. The four other pinned
   sources leave `ecosystem-skills/sources.json` and `MANIFEST.json`: `lumenloop`,
   `openzeppelin-stellar`, `stellar-light`, and `trustless-work`.
2. `codemode.skill.run` and everything behind it are removed. A skill is read-only: no skill
   executes on the host.

The owner made both calls on 2026-11-30. This record states the decision and what it changed; it
does not add reasons the owner did not give.

The live service operations are unaffected. `lumenloop.*` (18), `scout.*` (31), `stellarDocs.*`
(12), and `stellarOrg.*` (2) come from the service inventories and authored specs, not from skill
pins, and all 63 stay exposed.

## Why the runner framework went with the pins

The runner registry held one runner, for `skills.lumenloop.stellar-ecosystem-digest`. That skill
is no longer pinned, so the registry would have had no entry. The repository's forward-only rule
keeps no framework without a user, so the dispatch, the registry, the `runnable` catalog flag, the
spec path, the telemetry counter, and the eval tooling that read them all left together:

- `src/skills/run.ts` and `src/skills/runners/` (deleted), with their two test files and fixtures.
- `skill_run` and the `run` wrapper in the sandbox prelude; `runnable` in the catalog schema, in
  `codemode.catalog()` and `codemode.describe()`, and in search-hit signatures.
- `/skills/run_skill` and `x-runnable-index` in the super spec.
- The `skillRuns` evidence field, the `sandbox.skillRun` span attribute, and the `skill_run` and
  `skill_run_schema_mismatch` events.
- Runner hints in the drift summary and drift issues (`scripts/summarize-live-drift.mjs`,
  `scripts/sync-drift-issues.mjs`). The inventory drift fingerprint no longer includes
  `runnerHits`, so an inventory drift issue that is open when this deploys gets one update.
- `skill.run` expansion and adoption counts in `eval/plan/grade-plan.mjs` and
  `eval/qa/analyze-composition.mjs`. A stored transcript that called `skill.run` no longer counts
  that call as a `skills` touch.

A skill never appears in `execute` as code again without a new decision that brings back
host-side approval of what that code may call.

## What the catalog lost

| | Before | After |
|---|---|---|
| Pinned sources | 5 | 1 |
| Pinned skills (files) | 21 (68) | 8 (24) |
| Exposed whole skills | 20 | 8 |
| Exposed skill sections | 205 | 87 |
| Operations | 63 | 63 |
| Manifest entries | 288 | 158 |
| Runnable skills | 1 | 0 |
| Super-spec paths | 67 | 66 |
| `codemode` helpers | 8 | 7 |

The twelve skills that left: seven Lumenloop ecosystem-analyst playbooks (scout, digest, project
dossier, integration finder, SCF submission radar, content auditor, builder quickstart), three
OpenZeppelin Stellar contract skills (setup, develop-secure, upgrade), the Stellar Light Scout
skill with its API reference, and the Trustless Work escrow skill. `lumenloop-mcp-connect` was
pinned and never emitted; it is now unpinned. Its name and the six partner `lumenloop-api-*` names
stay as scrub and emitted-text guard targets. So does every qualified id under the four unpinned
sources (`skills.lumenloop.*`, `skills.openzeppelin-stellar.*`, `skills.stellar-light.*`,
`skills.trustless-work.*`, with or without a section or file suffix): `RETIRED_SKILL_SOURCES` in
`src/skills/scrub.ts` feeds the one matcher behind the served-body scrub and both build guards.
A publisher's name in prose is not a reference.

`stellar-dev` stays at commit `9098e8ba24de3299cda24b21bb5cb80aa1cb5d2b` with the selection
reviewed on 2026-11-27. Upstream `main` had not moved on 2026-11-30.

Skills from other publishers remain reachable two ways, neither of which serves them as `skills.*`:
the directory snapshot in `ecosystem-skills/catalog.json`, and the live Scout directory operations
`scout.listSkills` and `scout.getSkill`.

## Model-facing text that changed

- The MCP server instructions lose one sentence, "Runnable skills use `codemode.skill.run(...)`;
  calls are in `data.calls`."
- The Playground search hint loses the matching clause.
- `/docs` names seven helpers and describes skills as SDF's official developer skills.
- The super spec's `skills` tag describes SDF skills and three operations.
- Six Stellar Docs title keywords appear on five operations (`multi`, `draft`, `integrate` twice,
  `service`, `right`). The title-keyword rule drops a token that other services' searchable entries
  repeat; the dropped skill descriptions had been doing that. No routing grade moves because of
  them (11 of 502 routing rows change a top-five hit or score).

No answer-quality run measured these changes. The routing gate below is the only measurement.

## Routing gate, before and after

Totals are absolute hits (`eval/gates.json` holds them). "Kept" rows are the cases still in a lane
after the change, graded on both manifests.

| Lane | Before | After | Per-case movement |
|---|---|---|---|
| Legacy, 338 cases: top-1 / top-3 / top-5 | 219 / 293 / 326 | 240 / 303 / 331 | +21/-0, +12/-2, +5/-0 |
| Legacy card@5 (182 cases) | 115 | 121 | +6/-0 |
| Skills: cases, top-1 / top-3 / top-5 | 23: 17 / 23 / 23 | 12: 8 / 12 / 12 | Kept 12: 8 / 12 / 12 both times |
| Holdout: cases, top-1 / top-3 / top-5 | 49: 12 / 26 / 30 | 30: 7 / 15 / 16 | Kept 30: 7 / 15 / 16 both times |
| Holdout forbidden captures, passed | 11, 24 | 9, 12 | Kept 30: 9, 12 both times |
| Extended (diagnostic), 122: top-1 / top-3 / top-5 | 93 / 112 / 118 | 99 / 113 / 118 | +6/-0, +1/-0, 0 |
| Protocol-history v1 (diagnostic): target, control captures | 6 / 7 / 7 of 8, 3 of 4 | 6 / 7 / 7 of 8, 4 of 4 | Fails before and after |

Legacy membership did not change, so its movement is the effect of twelve fewer skills competing
with operations for five slots. The two top-3 losses are one named row
(`q-soroban-current-sdk-cli-version`, where a Docs SDK/CLI operation takes rank 2, the first Scout
hit moves from rank 3 to rank 4, and the expected card joins the page) and one confirmation-only
row that was counted and not read. Accept-either grading loses one legacy top-1 row and one
extended row at each depth, both diagnostic.

The gate floors moved with the denominators, not with performance: the skills floor 17 to 8, the
holdout floors 12 / 26 / 29 to 7 / 15 / 16, the holdout capture ceiling 11 to 9, and the legacy
band to its new totals.

### The holdout set changed, mechanically

`eval/holdout-cases.json` is a frozen, blind-authored set, and the routing run stops when one of
its cards does not resolve to exactly one searchable entry. Nineteen cases expected a card that
left the catalog (13 Lumenloop, 6 OpenZeppelin), and ten kept cases forbade one. The
implementation applied one rule by card resolution, without reading or editing a question: a case
whose expected card no longer resolves moves to `retiredCases` unchanged, and a forbidden card that
no longer resolves moves to `retired_forbidden_cards` on its case. The 19 retired cases had scored
top-1 5, top-3 11, top-5 14, with 2 captures and 12 passes.

The owner accepted this rule on 2026-11-30 ([2026-11-30 ledger](../../.agents/rounds/2026-11-30-observability-and-sdf-followups.md)).
The pin guide (`ecosystem-skills/README.md`, "Frozen holdout rows") limits the rule to a confirmed,
owner-approved exposure removal. A card that matches two or more entries, or none without an
approved removal behind it, keeps the gate failing.

### One search repair shipped with the change

Removing a skill hit exposed a boundary error in `preserveIntentWithinServiceQuota`
(`src/catalog/search.ts`). The rule that swaps a complete-intent operation into a full page ran
only when its service held exactly its page quota. With the skill gone, three Lumenloop hits fill
the gated page for the controlled-vocabulary question, one over the quota, and
`lumenloop.get_categories` stopped appearing (two `test/drift-141-routing.test.ts` rows failed).
The rule now runs at or above the quota. It changes one of 502 routing rows, and it is a no-op on
the previous manifest.

## Follow-ups this decision opened

All five follow-ups closed on 2026-11-30 ([2026-11-30 ledger](../../.agents/rounds/2026-11-30-observability-and-sdf-followups.md)):

- Two QA battery cases naming an unpinned OpenZeppelin skill surface were repaired in PR `#584`
  (`0f009b8c`).
- The holdout retirement rule above was accepted by the owner on 2026-11-30 (retire frozen holdout
  rows and forbidden cards strictly on confirmed, owner-approved exposure removals; keep
  unexpected or ambiguous bindings failing).
- The nine upstream findings on unpinned skill sources (`sk-004`, `sk-005`, `sk-007`, `sk-030`,
  `sk-014`, `sk-015`, `sk-022`, `sk-025`, `sk-029`) stay passively as `reported-upstream` courtesy
  reports with no upstream comments (owner ruling, 2026-11-30).
- The digest QA supplement was updated to `live-digest-supplement-v3` in PR `#586` (`c29ea5b6`).
- The partner-docs diagnostic was live-verified against the SDF-only baseline and updated
  (owner-approved, 2026-11-30) to score each baseline source separately and unclipped with host
  footers stripped.

The partner-docs diagnostic used two OpenZeppelin skills as its current-Raven baseline for five
cases. All five now read `stellarDocs.search_docs`, and the suite, smart-account, and RWA cases
pair it with allowlisted pinned SDF skill reads (`SKILL_READ_IDS`,
`scripts/eval-partner-docs.mjs`), each executed separately and union-scored unclipped because the
SDF skills are a primary source for those topics.

## Reopening

Pinning a source from another publisher reverses decision 1 and needs the owner first; the
admission bar in [`ecosystem-skills/README.md`](../../ecosystem-skills/README.md#adding-a-source)
still applies after that. Running skill code on the host reverses decision 2 and needs a design
study and approval gate, because it sits on the sandbox boundary.

## Amendment (2026-12-07)

The non-runtime directory snapshots (`ecosystem-skills/catalog.json` and `community.json`), their refresh script, and both `skills-directory:*` drift classes were retired by owner decision. Non-SDF ecosystem skills remain reachable live via `scout.listSkills` / `scout.getSkill` and linked from `ecosystem-skills/INDEX.md`.
