# Stellar/Soroban ecosystem skills — pin set

A version-pinned reference to the official Stellar Development Foundation agent skills (`SKILL.md`
playbooks), plus snapshots of two ecosystem directories. Raven pins only SDF's `stellar-dev` skills
([ADR-0012](../research/decisions/0012-pin-only-official-sdf-skills-and-drop-skill-runners.md));
skills from other publishers appear in the directory snapshots and through Scout pass-through, and
are not pinned or served as `skills.*`.

**This directory stores no skill body.** It stores addresses: a commit SHA per source, and a path
and git blob hash per file. Four consumers need the text: the catalog build, the super-spec
build, this directory's index, and the Worker at read time. Each fetches the file from upstream
at the pinned commit and refuses bytes that do not match the pinned hash. An upstream edit
therefore cannot reach a model until someone re-pins. Licenses are in
[`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md).

In the catalog, each skill is a searchable entry, and each `##` section is an exact-ID entry
that `skill.read` can read but search does not return
([ADR-0005](../research/decisions/0005-skills-form-sections-out-of-search.md)). The catalog manifest
(`catalog/manifest.json`) allowlist applies to both.

## Layout

| File | Role |
| --- | --- |
| `MANIFEST.json` | The artifact: each source's pinned commit, and each file's path, size, and blob hash. It is the provenance record and the runtime integrity contract. |
| `sources.json` | The pinned source's selection mode (`all`, `root`, `pick`), pick list, and optional `excludeFiles` (`mode: "root"` only) |
| `PIN-REVIEW.md` | Review ledger: one `sel:` digest per reviewed pin selection (CI-gated) |
| `groups.json` | Theme-to-skill mapping for `INDEX.md`; `unpinnedUpstream` records each skipped sibling with a reason |
| `catalog.json` | Snapshot of the [stellarlight.xyz](https://stellarlight.xyz/api/skills) directory. It also lists SDKs, MCP servers, and CLIs, which Raven does not download or serve. |
| `community.json` | Snapshot of Community names and links from `stellar/stellar-dev-skill` `main` |
| `INDEX.md` | Generated themed directory, linked upstream at the pinned commits. Start here. |
| `build-index.mjs` | Regenerates `INDEX.md` from the files above |
| `update.sh` | Re-pins the source, prints the body diff, rebuilds the index |
| `.cache/` | Ignored cache of fetched bodies, keyed by blob hash. Safe to delete. |

## Sources

| Source id | Origin | What |
| --- | --- | --- |
| `stellar-dev` | [`stellar/stellar-dev-skill`](https://github.com/stellar/stellar-dev-skill) `skills/` | The eight official SDF developer skills |

The source is public, and the re-pin needs no Raven or service credential, only your own `gh`
login. That is a deliberate publish-safety property: no re-pin can add private content. `MANIFEST.json` records the source's upstream
`LICENSE` and `NOTICE` file names (`license_files`) at the pinned commit.

The Lumenloop API lists its own public and partner-set skills. Raven emits none of that metadata.
Partner-tier content must never be in this repository; the partner skills appear only as name-only
stubs in `inventory/lumenloop.json`.

## Re-pin

`update.sh` needs an authenticated `gh` CLI, `jq`, `node`, and `git`, and no API key.

```bash
./ecosystem-skills/update.sh                 # re-pin the source, refresh directories, and rebuild INDEX.md
node scripts/refresh-skill-directories.mjs   # refresh directory snapshots and INDEX.md only (no pin changes)
node ecosystem-skills/build-index.mjs        # rebuild the index only (after editing groups.json)
```

`update.sh` resolves each source's commit, records file paths/sizes/blob hashes, drops deleted skills, refreshes directory snapshots, builds `INDEX.md`, and swaps `MANIFEST.json`, `catalog.json`, `community.json`, and `INDEX.md` into place together (renaming sequentially with rollback on failure). It aborts before swapping on unresolved sources, fetch/truncation errors, missing `SKILL.md`, diff-print failures, or index build errors.

For `mode: "root"` sources, optional `excludeFiles` in `sources.json` omits upstream companion files that document non-exposed or write-only operations so Raven never pins, canaries, or serves them. If an upstream re-pin renames or removes a listed file, selection fails loudly (`excludeFiles matched no selected file`) and aborts `update.sh` before swapping any source until `sources.json` is updated. Document the reason for each `excludeFiles` entry in `PIN-REVIEW.md`.

After a re-pin:

1. **Read the skill diffs.** Skills are prompt input.
2. File each **Uncategorized** skill in `groups.json`. For `pick` sources, record skipped upstream siblings under `unpinnedUpstream` with a reason (`check-skills-drift.mjs` fails otherwise).
3. Record the `sel:` digests in `PIN-REVIEW.md` (`node scripts/check-pin-review.mjs --base origin/main` gates CI).
4. Rebuild generated surfaces and run gates in the order defined by [`live-drift-resolution`](../.agents/skills/live-drift-resolution/SKILL.md).
5. Deploy (`npm run deploy`); pinned URLs are compiled into the Worker.

Validate pins at any time:

```bash
node scripts/check-mirrors.mjs           # offline: pin shape, group coverage, counts
node scripts/check-mirrors.mjs --fetch   # also verify upstream resolution and hashes
```

### Catalog build guards

These guards fail loudly rather than changing exposure silently:

- **Orphaned description notes** (`scripts/description-notes.mjs`): keyed by exact upstream ID, so renames fail affected generators. Overrides change only host discovery text, never pinned bytes.
- **Orphaned build-authority roles** (`assertBuildAuthorityIdsResolve`, `scripts/build-catalog.mjs`): a role keyed to a renamed or removed skill fails the build.
- **Non-exposed skill names** (`RETIRED_ONBOARDING_SKILLS` and `RETIRED_PARTNER_ONBOARDING_SKILLS`, `scripts/exposure.mjs`) **and unpinned sources** (`RETIRED_SKILL_SOURCES`, `src/skills/scrub.ts`): none of these skills is pinned, and no `skills.<source>.<skill>` id under an unpinned source resolves. `src/skills/scrub.ts` strips a reference to one from a served body, and the emitted-text guard fails a build that would emit one. Pinning a source again removes it from `RETIRED_SKILL_SOURCES` in the same change.

**Eval coupling.** When a skill leaves exposure, move its `eval/skills-cases.json` rows to `retiredCases` (with rationale and date), re-baseline the skills floor in `eval/gates.json` in the same commit, and log the decision ([`run-evals`](../.agents/skills/run-evals/SKILL.md)). Then run `npm run eval:qa:lint -- --stale --enforce-floors`; a `[surface]` error on a QA case goes to a `golden-truth` lane.

**Frozen holdout rows.** The routing run stops when a card in the frozen `eval/holdout-cases.json` does not resolve to exactly one searchable entry. That stop is a gate; a failing gate is not by itself a reason to retire a row.

- **Retire only for a confirmed, owner-approved exposure removal.** The card resolved to one entry on the manifest before the removal and resolves to none after it, and the removed entry is one the owner decided to drop. Move those rows and forbidden cards by card resolution alone, without reading or editing a question, under the rule in the file's `retired_note`, and re-baseline the holdout floors on the kept rows in the same commit.
- **Otherwise leave the gate failing and fix the cause.** A card that matches two or more searchable entries is ambiguous. A card that matches none with no approved removal behind it means a generator dropped or renamed an entry. Retiring the row in either case hides a regression.
- **Standing rule (accepted by the owner, 2026-11-30).** See ([ADR-0012](../research/decisions/0012-pin-only-official-sdf-skills-and-drop-skill-runners.md), "The holdout set changed, mechanically"; [2026-11-30 ledger](../.agents/rounds/2026-11-30-observability-and-sdf-followups.md)): retire frozen holdout rows and forbidden cards strictly on confirmed, owner-approved exposure removals, and keep unexpected or ambiguous bindings failing.

## Drift detection

`refresh.yml` runs `node scripts/check-skills-drift.mjs` daily (standalone: add `--json`; exits 1 on drift), checking each GitHub source's latest commit touching its pinned path, live stellarlight against `catalog.json`, and Community cards against `community.json`. The workflow reconciles one `drift`-labeled issue per `<class>:<source>` kind via `scripts/sync-drift-issues.mjs` ([`inventory/README.md`](../inventory/README.md)). CI never runs `update.sh`.

- **Source drift** (pin moved or unclassified sibling): run `./ecosystem-skills/update.sh` and follow "After a re-pin".
- **Directory-only drift** (`stellarlight-catalog` / `stellar-community-catalog`): run `node scripts/refresh-skill-directories.mjs` (updates snapshots and `INDEX.md` only; leaves `MANIFEST.json`, catalog, super-spec, and Worker untouched).

The Community check parses literal titles/links from `ECOSYSTEM_CARDS` in [`site/src/data/skills.ts`](https://github.com/stellar/stellar-dev-skill/blob/main/site/src/data/skills.ts) on `main` without executing upstream code (accepting only a literal array or a `localeCompare` sort of one; anything else fails). Community candidates require their own admission review before pinning as `skills.*`; Scout pass-through (`scout.listSkills`, `scout.getSkill`) already exposes community skills published in Stellar Light.

## Adding a source

Adding a source is an exposure decision, not a re-pin, and it reverses the standing owner decision to pin only official SDF skills ([ADR-0012](../research/decisions/0012-pin-only-official-sdf-skills-and-drop-skill-runners.md)); get that decision first. Prior records: the [Trustless Work acceptance](../.agents/rounds/2026-09-16-trustless-work-acceptance.md) (since unpinned) and the [ADR-0010](../research/decisions/0010-scf-community-fund-skills-stay-unpinned.md) rejection.

**Admission bar** (answer in the round's source review before pinning):

- Public repo with a `LICENSE` or `NOTICE` file.
- Stellar-specific and non-duplicative of an exposed skill (`research/skill-exposure-inventory.json`).
- Reference content for the reader's own environment; serving it gives the sandbox no network access or authority. Record any residual credential/supply-chain prompt as accepted risk in `PIN-REVIEW.md`.
- Every selected body read by a reviewer: no instruction override or literal credential, and no reference that `src/skills/scrub.ts` rejects (an excluded Scout path, or a retired-skill reference that remains after `-`/`*` bullet removal).

**Steps** (pin, catalog, fingerprint, and QA activation land in one PR):

1. Add the source to `sources.json` (`mode: "pick"` for multi-chain/mixed repos; new layouts also need selector/link code) and the Sources table above.
2. Add the repo to `improvements/intake.json` (`services.skills.default.repos`, `sourceRepos`) and its license to `THIRD-PARTY-NOTICES.md`.
3. Run `./ecosystem-skills/update.sh` and complete "After a re-pin" steps 1–3.
4. Add `exposed` rows to `research/skill-exposure-inventory.json` (required by `test/skill-exposure-classification.test.ts`).
5. Rebuild generated artifacts per `live-drift-resolution`.
6. Add a case to `eval/skills-cases.json`. Add a QA battery case only when the skill answers a taxonomy leaf (`truth.leaf`): commit as `proposed` first, activate in the admission PR after independent `golden-truth` review, then run `npm run eval:qa:compile` and `npm run eval:qa:register`.
7. Pass `npm test`, `npm run eval:qa:lint -- --stale --enforce-floors`, and the `live-drift-resolution` routing comparison. Update count contracts (`test/catalog.test.ts`, `test/skills.test.ts`, `test/search.test.ts`, demo trace totals) and the catalog fingerprint in `eval/gates.json` (thresholds stay unchanged without a separate decision; host description overrides or search-admission changes require a separate routing comparison).
8. Complete an independent review (`AGENTS.md`), record it in a round ledger, and deploy under the `AGENTS.md` owner delegation.

Record rejected candidates in `.agents/TODO.md` or a round ledger.
