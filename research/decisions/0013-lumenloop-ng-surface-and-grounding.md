# ADR-0013: LumenLoop NG exposure allowlist, general catalog hardening, and row-level grounding

- **Status:** Accepted (deploying against `api.lumenloop.dev` ahead of `api.lumenloop.com` DNS cutover)
- **Date:** 2026-12-03
- **Applies to:** `scripts/exposure.mjs`, `scripts/refresh-inventory.mjs`, `scripts/build-catalog.mjs`, `src/adapters/lumenloop.ts`, `src/executor/providers.ts`, `src/policy/source-basis.ts`, `src/policy/evidence-checkpoint.ts`

## Context

LumenLoop NG replaces LumenLoop V1's 18 exposed operations and `/v1/me` surface with a capability-plane REST API (`POST /v1/tools/{name}`) where:

1. Keyless `GET /v1/tools` lists 9 public read-only guest capabilities, while authenticated `GET /v1/tools` adds credential-scoped account/project-management tools (a credential that can see those tools projects them as non-public name-only stubs; since 2026-12-04 the checked-in snapshot comes from the dedicated read-only `service:raven` credential, which sees the 9 public reads and, since 2026-12-05 (#623), projects the sign-in-only `projects_analytics_get` as a name-only stub (excluded; `projects_tokens_history_get` was projected beside it in #623, removed from the public API by `lumenloop/lumenloop-ng#5767` on 2026-12-05, and stays in `EXCLUDED_LUMENLOOP_OPS` as a retired-name emitted-text guard target); assistant and research workflows were paused off public/OpenAPI/MCP listings on 2026-12-04).
2. Public search capabilities (`projects_search`, `documents_search`, `funding_search`, `knowledge_search`) advertise `spend: "allowance"` because meaning search draws from a daily embedding allowance (falling back to lexical results with `notice.code: "words_only"`), exact-lookup/vocabulary reads (`documents_get`, `knowledge_get`, `projects_get`, `terms_list`) advertise `spend: "none"`, and provider-cost-bounded workflows advertise `spend: "budget"` (tracked against a provider-cost ceiling with no caller charge).
3. Upstream descriptions run up to ~4.8k characters, input schemas include 249-value ISO country enums, output schemas use root `anyOf` unions, and search responses report retrieval mode per row (`match.via: "words" | "meaning" | "like"`), structured empty objects (`empty`, `total: 0`), and third-party text paths (`meta.untrusted`).

## Decisions

### 1. Fail-closed build-time allowlist and keyless public inventory (ADR-0003)

- Public tool metadata, descriptions, schemas, OpenAPI, changelog, and public skill metadata in `inventory/lumenloop.json` are captured **keylessly** (`GET /v1/tools`, `GET /v1/tools/{name}`, `GET /v1/openapi.json`, `GET /v1/changelog`, `GET /v1/skills`). Authenticated discovery runs only to project non-public tools and partner skills as **name-only stubs** (`partner_stub: true`), never persisting authenticated descriptions, schemas, exclusions, workflows, or account limits.
- Lumenloop exposure switches from a regex/`metered` denylist to an **explicit build-time allowlist** (`ADMITTED_LUMENLOOP_OPS` in `scripts/exposure.mjs`): 1:1 native NG names (`projects_search`, `projects_get`, `documents_search`, `documents_get`, `funding_search`, `knowledge_search`, `knowledge_get`, `terms_list`), deferring `projects_readings_list` (which as of 2026-12-06 `#5796`/`#5806` also dropped `assets` from `activity.areas`/`stellarActivity.areas` and no longer claims anonymous/signed-in parity).
- Every admitted tool must be in keyless discovery (`listed_in_public_catalog: true`), carry `annotations.readOnlyHint === true`, have no `async_flow`, and match an explicit reviewed spend classification (`LUMENLOOP_ALLOWANCE_READ_OPS`: `spend === "allowance"` iff in the set, `spend === "none"` otherwise; `"budget"`, `undefined`, or any unknown `spend` value fails the build loudly across `/v1/tools` list, tool detail, and OpenAPI `post["x-spend"]`). Any unknown keyless public tool or policy flip fails the build loudly.
- The emitted-text guard covers every non-admitted wire name in the inventory (including private name-only stubs), the paused assistant/research tools, retired NG names (`projects_tokens_history_get`), and the three retired V1 paid-research names (`list_my_research`, `request_research`, `research_result`); `assertNoNonExposedRefs` also rejects any qualified `lumenloop.<unexposed>` reference by allowlist. It checks Raven prose and upstream text that reaches the catalog.

The four reads in `LUMENLOOP_ALLOWANCE_READ_OPS` (`spend: "allowance"`) draw from a free daily embedding allowance (Lumen Loop charges no caller fees). When the allowance runs out, NG degrades cleanly to lexical results with a `words_only` notice that Raven records in the source-basis footer and operation telemetry. These reads therefore fall outside the paid-operation rule in `AGENTS.md` and require neither per-call dollar approval nor a runtime dollar budget gate. The catalog build stops on any change to an admitted tool’s `spend` or OpenAPI `x-spend` classification (including any `"budget"`, missing, or unknown value) or the appearance of an unclassified public tool. Any future upstream billing change that preserves the `spend` label requires a separate pricing review before continued exposure.

### 2. General lexical-catalog hardening and operation-level `searchable: false` (ADR-0005, ADR-0009, ADR-0011)

- **Operation-level `searchable: false`:** Extends ADR-0005 to exact-ID lookup and filter-vocabulary operations (`documents_get`, `knowledge_get`, `terms_list`). They stay callable in `execute`, `codemode.describe`, and `codemode.spec()`, without displacing primary search operations in lexical `search` pages.
- **Bounded keyword harvest:** General builder rules skip oversized closed enum arrays (>30 values) and avoid deep nested output-schema keyword harvesting so 249-country-code enums and deep nested fields cannot crowd out domain keywords or cause cross-family captures.
- **Short scored description vs. full reference prose:** When an upstream operation description exceeds a general length threshold, `description` (scored by lexical search and shown on public cards) is built from the opening sentence, `when_to_use`, and any curated Raven note, while full upstream prose remains available via `codemode.describe(id)`.
- **Signature and describe compaction:** Large closed enums render compactly in card signatures via JSDoc (`/** One of N values (...); codemode.describe lists them in the schema. */`), oversized output schemas compact in `codemode.describe`, and `outputKeys` extraction handles root-level `anyOf` unions.

### 3. Row-level grounding, structured empty detection, and untrusted-source provenance (ADR-0007)

- Empty document searches carry `caveat: "no-rows"` even when NG returns podcast context, pagination, counts, a notice, or recovery suggestions.
- Rows marked `meaning` or `like` carry `caveat: "unverified-match"`. Document and knowledge searches also carry that caveat if any row lacks its match mode. A project detail lookup with only similar projects or ambiguous handles carries the same caveat.
- The adapter strips account-scoped `mine` fields recursively and removes moderation `candidates` from `projects_search`, and `lumenloopOutputSchema` strips the same fields from emitted output schemas; `projects_get` keeps public disambiguation `candidates`. The executor filters `empty.next` arrays and nulls any disallowed or malformed dossier section `.next` pointer against the exposed Lumenloop manifest.
- The adapter collapses `meta.untrusted` to a host-only boolean `untrustedData`: an omitted field or empty array means NG declared no untrusted paths, while any non-empty array or non-array value sets `untrustedData: true`. `evidence-checkpoint.ts` holds the fixed warning text and `source-basis.ts` renders it when a call sets `untrustedData: true`. Unexpected HTTP 202 and redirect responses return errors.

## Consequences

- Raven drops all V1 Lumenloop shape workarounds (`search_content_semantic` flattener, hardcoded `list_documents` sort enum, unverified output-schema null list, `meta.format: "text"` soft-empty branch, and `/v1/me` count union).
- 1:1 NG names keep host-filtered `empty.next` and dossier `.next` suggestions legible as untrusted leads, while Raven instructs models not to run `empty.next` as given.
- Routing gates require one explicit re-baseline via a closed V1→NG card alias table in `eval/lib/grade.mjs`, with zero new forbidden captures on non-Lumenloop rows.
- Rung 1 free live parity checks against `api.lumenloop.dev` and Rung 2 paired V1-vs-NG answer-quality and cost-per-answer evaluation on non-held-out instruments are complete (`.agents/rounds/2026-12-03-lumenloop-ng-migration.md`). PR #604 switches live production traffic to `https://api.lumenloop.dev` ahead of the `api.lumenloop.com` DNS cutover (alongside owner acceptance of the routing re-baseline); upstream will flip `api.lumenloop.com` to NG after Raven is live and stable on `.dev`, followed by a small default-origin flip PR back to `https://api.lumenloop.com`.
