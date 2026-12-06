# Independent Review — Lumenloop NG `.dev` 387 → 471 Live-Drift Refresh

- **Reviewer model:** Claude Opus 5.5 (`claude-opus-5-5`)
- **Branch:** `chore/lumenloop-drift-refresh-2026-12-06` (uncommitted working tree on `HEAD` = `origin/main` = `507a5786`)
- **Author/lead:** Gemini Neon (a different model family from this reviewer)
- **Verdict:** **APPROVE.** There are no blocking or should-fix findings, only four low-severity documentation notes.

## Findings

### Blocking
None.

### Should-fix
None.

### Low

**L1 — The drift record leaves out the `projects_readings_list` delta.**
The live drift also changed the deferred `projects_readings_list` (`inventory/lumenloop.json:66293`). The brief, the `eval/gates.json:53` note, ADR-0013 and the TODO do not mention it:
- **Description.** "an anonymous caller gets the same answer as a signed-in one" became "an anonymous caller reads every field this tool publishes" (upstream `lumenloop/lumenloop-ng#5806`, "projects_readings_list no longer says every caller gets the same answer").
- **Schema.** `activity.areas` and `stellarActivity.areas` changed from an open map keyed by `propertyNames` enum `[content,x,youtube,github,assets,tvl,claims]` to explicit `properties` `{claims,content,github,tvl,x,youtube}` with `additionalProperties:false`. The `assets` area is now kept for the site only (`#5796`, "The public readings keep their token payments area for the site").
- **Why it matters.** The tool is deferred, so the manifest and spec are unaffected. The "5 admitted reads" wording is literally accurate. However, the end of anonymous/signed-in parity bears directly on any future decision to admit this tool.
- **Fix.** Add one clause to the gates note, or a line in ADR-0013 next to the deferral (`research/decisions/0013-lumenloop-ng-surface-and-grounding.md:20`). Non-blocking.

**L2 — Upstream `projects_search` prose now contradicts itself about `like`.**
At `specs/super-spec.json:1411` and `catalog/manifest.json:11080`, the same description says both:
- that `like` returns "the nearest in meaning, weighing ahead the tags they share with it (a rarer tag counts for more)";
- that "`like` weighs the topics each shares with the one you name and the articles and media that name both" (`#5792`).

This is passthrough upstream text, so nothing changes on the Raven side, and the Raven catalog note ("find similar or related projects (like)") stays correct. It is a candidate `ll-*` intake note for `lumenloop/lumenloop-ng#5627` if the owner wants it.

**L3 — Two places still describe the guard list as holding paid or V1 names only.**
`projects_tokens_history_get` is now a retired, unpaid NG name. It stays in `EXCLUDED_LUMENLOOP_OPS` but no longer appears in the inventory. Two descriptions do not cover that case:
- `scripts/exposure.mjs:28` says "Retired *paid* names remain guard targets…".
- ADR-0013 `:22` lists the guard's coverage as the inventory's non-admitted names, the paused assistant/research tools, and "the three retired V1 paid-research names".

ADR item 1 (`:11`) does now explain the retention, so this is wording only. A possible fix is "Retired names remain guard targets" plus a short mention in `:22`.

Keeping the name, rather than following the old TODO's "drop its stub in `EXCLUDED_LUMENLOOP_OPS`", is the safer call and matches existing practice: the V1 names `list_my_research`, `request_research` and `research_result` are already kept the same way.

**L4 — Two small wording changes in the TODO and ADR.**
- **TODO (`.agents/TODO.md:1145`).** The trigger was generalized from "retain StellarExpert source credit … distinct daily-series coverage" to "retain upstream source credit … distinct coverage". This is reasonable now that StellarExpert-indexed fields are first-party site data (`#5774`). However, dropping "daily-series" removes a concrete admission criterion for `projects_analytics_get`, and no reason is given. Keep it unless it no longer applies.
- **ADR-0013 (`:11`).** The rewrite dropped "since 2026-12-05 (#623)", which dated when the `service:raven` snapshot began projecting `projects_analytics_get` as a stub. That small piece of history is gone. Optional.

## Verification

1. **Working tree and diff hygiene.** Only the six expected files are modified, and there are no untracked files. `lumenloop.dev` appears 0 times in the inventory, manifest and spec; the inventory `source.*` URLs are all `api.lumenloop.com/v1`. `access` is unchanged (`{tier:"guest", lane:"external"}`). All "partner" strings are public upstream schema (`partner_of` relation, OpenAPI `set` enum, 403 descriptions) and were already present at `HEAD`; the only one that disappears is the dropped stub's `partner_stub`. `npm run secrets:scan -- --tree` reports clean (gitleaks: no leaks).
2. **Drift classification.**
   - `node scripts/diff-inventory.mjs surface HEAD:… inventory/lumenloop.json` shows no differences; the OpenAPI surface is unchanged at 23 ops.
   - `text` mode shows only `projects_readings_list` and `projects_search` descriptions changing.
   - `deep` mode reports `paths identical: false`, `components identical: true`.
   - A per-tool structural diff keyed by name (my own script, not the index-based array diff) found:
     - the `projects_tokens_history_get` stub removed;
     - `totalPaidUsd` added and required on `funding_search` items and prefixItems and on `projects_get.fundingRecords.items[]`;
     - `job.location` replaced by `job.locations` (array, untrusted_source_data), with `required` updated, on `documents_get`, `documents_search`, and `projects_get` `coverage` and `jobs`;
     - `placeholder` added and required on `documents_get`, `documents_search` and `projects_get.coverage`;
     - removed: `contracts.items[].tags`, `tokens.items[].{assetCreatedAt,priceUsd,trustlines,volume7dUsd}` with `refreshedAt` text updated, and `proposal.asset.{rating,trustlines}`;
     - the `jobLocation` input description reworded;
     - the `projects_readings_list` changes described in L1.
   - Counts: `toolCount` 11 → 10, `stubToolCount` 2 → 1, `publicToolCount` 9, `skillCount` 7, `openapiOperationCount` 23, changelog 387 → 471, and the cursor is 2026-12-06 "asks_get: …".
   - `scripts/exposure.mjs`, `scripts/emitted-text-guard.mjs` and `scripts/build-catalog.mjs` are not in the diff, so no guard was loosened. The inventory has no unguarded names: `build-catalog.mjs:484-495` passes, and the only stub left, `projects_analytics_get`, is in `EXCLUDED_LUMENLOOP_OPS`.
3. **Live spot-check (keyless, read-only).**
   - `GET api.lumenloop.dev/v1/changelog` returns 471 entries, and its first entry matches the committed cursor.
   - `GET /v1/tools` returns exactly the 9 public reads.
   - `GET /v1/tools/projects_tokens_history_get` returns 404.
   - `projects_get` detail contains `totalPaidUsd` and `"locations"`, and contains none of `priceUsd`, `trustlines`, `volume7dUsd` or `assetCreatedAt`.
   - Upstream PRs checked with `gh`: `#5754` (645c5a12, "per-submission paid amounts"), `#5767` (8ca10e5d, tokens_history off the public API) and `#5792` (e496e722, `like` weighs shared coverage) all exist and match the claims. The unattributed deltas trace to `#5771`/`#5778` (`job.locations`), `#5774` (StellarExpert-indexed fields made site-only), and `#5796`/`#5806` (readings).
4. **Downstream consumers.** I ran `rg --hidden -g '!.git'` over `src scripts test docs research improvements` and the non-case `eval` files, never touching `eval/qa/corpus/**`. It found no Raven consumer of `job.location`, `locations`, `placeholder`, `totalPaidUsd`, `priceUsd`, `trustlines`, `volume7dUsd`, `assetCreatedAt`, `rating` or contract `tags`. Every hit was unrelated: HTTP `location` headers, Stellar-docs trustline anchors, and SCF `scfTotalAwardedUSD` fixtures. Neither `src/adapters/lumenloop*.ts` nor `scripts/description-notes.mjs` references a changed field. The `"location"` strings left in the manifest are `event.location`, which is legitimate.
5. **Manifest and spec.** The manifest has 148 entries, and only 8 Lumenloop entries changed:
   - `documents_get`, `funding_search` and `projects_get`: outputSchema and provenance;
   - `documents_search`: inputSchema, outputSchema and provenance;
   - `projects_search`: fullDescription and provenance;
   - `knowledge_get`, `knowledge_search` and `terms_list`: provenance only.

   The super-spec has 56 paths. Regenerating with `node scripts/build-catalog.mjs` and `npm run spec:build` gives byte-identical files (`cmp`).
6. **Routing and gate integrity.**
   - SHA-256 of the `HEAD` manifest is `f46bf601acda…`, and of the working manifest `2adf0c123c12…`, matching the note.
   - Only `baselinedAt`, the manifest `sha256`, `localTrace` and `notes` changed in `eval/gates.json`. No threshold or total moved, and the routing, skills and protocol-history case files are unchanged.
   - `node eval/run-routing.mjs --manifest <HEAD manifest> --dump-ranked …` against the working manifest's `--dump-ranked …` gives byte-identical top-5 ID dumps across 484 cases (legacy 338, extended 122, skills 12, protocol-history 12).
   - Stdout aggregates, including holdout counts, are identical. The only difference is the expected "GATE FAIL — variant manifest cannot pass --gate" on the `HEAD` run.
   - I did not open any holdout rows.
7. **Gates (run bare, each exit 0).**
   - `npm run typecheck`
   - `npm test`: 171 files, 4180 tests passed
   - `npm run build`: dry-run
   - `npm run docs:lint`
   - `npm run secrets:scan -- --tree`
   - `npm run eval:routing -- --gate`: GATE PASS, with committed evidence verified
8. **Accuracy of docs and notes.** Every number, SHA, PR reference and date in `eval/gates.json:53`, ADR-0013 `:11` and `.agents/TODO.md:1141-1147` checks out against the evidence above. The only gaps are L1 and L4.

## Housekeeping

- I removed the three `eval/results/routing-*.json` traces my own runs created. These were gitignored, and the author's `routing-2026-12-06T02-09-28-745Z.json` is untouched. The three `02-13-28-*` traces were written while my `npm test` run was going; I left them in place (gitignored).
- `tmp/review-lumenloop-drift-opus.json` already existed as an empty file (created 21:12, before this review). I left it untouched.
- The round ledger `.agents/rounds/2026-12-05-issues-and-improvements.md` has no row for this lane yet. The lead should add it, together with this review record, when merging.

## Postscript (2026-12-06, post-merge assurance reconciliation)
- **Line 61 (`scripts/exposure.mjs`):** Applied to the reviewed pre-reconciliation working tree; the merged PR #635 (`0b10b53f`) includes the post-review L3 comment update at `scripts/exposure.mjs:28`.
- **Line 67 (upstream PR attribution):** `#5771`/`#5778` were design-site consumer pins; the API producer PRs were `lumenloop/lumenloop-ng#5761` (`6e149cf4`, `job.locations`) and `#5782` (event `placeholder`).
- **Line 79 (routing comparison):** The 484-case `--dump-ranked` + holdout aggregate check above was subsequently corroborated by Codex Astra (`gpt-6.2-astra`) via full serialized per-lane SHA-256 digests across all 514 rows (legacy 338, extended 122, skills 12, holdout 30, protocol-history 12), confirming exact row equality across both revisions.
