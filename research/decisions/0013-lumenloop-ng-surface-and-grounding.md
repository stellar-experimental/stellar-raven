# ADR-0013: LumenLoop NG exposure allowlist, general catalog hardening, and row-level grounding

- **Status:** Proposed (implementation in `feat/lumenloop-ng-migration`)
- **Date:** 2026-12-03
- **Applies to:** `scripts/exposure.mjs`, `scripts/refresh-inventory.mjs`, `scripts/build-catalog.mjs`, `src/adapters/lumenloop.ts`, `src/executor/providers.ts`, `src/policy/source-basis.ts`, `src/policy/evidence-checkpoint.ts`

## Context

LumenLoop NG replaces LumenLoop V1's 18 exposed operations and `/v1/me` surface with a capability-plane REST API (`POST /v1/tools/{name}`) where:

1. Keyless `GET /v1/tools` lists 9 public read-only guest capabilities, while authenticated `GET /v1/tools` projects ~65+ tools including project-owner reads, account/session tools, write/proposal/vote mutations, and wallet-spending assistant/research workflows.
2. Public search capabilities (`projects_search`, `documents_search`, `funding_search`, `knowledge_search`) advertise `metered: true` because meaning search draws from a daily embedding allowance (falling back to lexical results with `notice.code: "words_only"`), while other spend-reserving workflows may advertise `metered: false`.
3. Upstream descriptions run up to ~4.8k characters, input schemas include 249-value ISO country enums, output schemas use root `anyOf` unions, and search responses report retrieval mode per row (`match.via: "words" | "meaning" | "like"`), structured empty objects (`empty`, `total: 0`), and third-party text paths (`meta.untrusted`).

## Decisions

### 1. Fail-closed build-time allowlist and keyless public inventory (ADR-0003)

- Public tool metadata, descriptions, schemas, OpenAPI, changelog, and public skill metadata in `inventory/lumenloop.json` are captured **keylessly** (`GET /v1/tools`, `GET /v1/tools/{name}`, `GET /v1/openapi.json`, `GET /v1/changelog`, `GET /v1/skills`). Authenticated discovery runs only to project non-public tools and partner skills as **name-only stubs** (`partner_stub: true`), never persisting authenticated descriptions, schemas, exclusions, workflows, or account limits.
- Lumenloop exposure switches from a regex/`metered` denylist to an **explicit build-time allowlist** (`ADMITTED_LUMENLOOP_OPS` in `scripts/exposure.mjs`): 1:1 native NG names (`projects_search`, `projects_get`, `documents_search`, `documents_get`, `funding_search`, `knowledge_search`, `knowledge_get`, `terms_list`), deferring `projects_readings_list`.
- Every admitted tool must be in keyless discovery (`listed_in_public_catalog: true`), carry `annotations.readOnlyHint === true`, have no `async_flow`, and match an explicit reviewed metering set (`LUMENLOOP_METERED_READ_OPS`). Any unknown keyless public tool or policy flip fails the build loudly.
- The emitted-text guard covers every non-admitted wire name in the inventory, including private name-only stubs, and retired V1 aliases. It checks Raven prose and upstream text that reaches the catalog.

The four reads in `LUMENLOOP_METERED_READ_OPS` draw from a shared daily embedding allowance. With USD rerank overage disabled, each read costs $0. When the allowance runs out, NG returns lexical results with a `words_only` notice that Raven records in the source-basis footer and operation telemetry. These reads therefore fall outside the paid-operation rule in `AGENTS.md` and require neither per-call dollar approval nor a runtime dollar budget gate. The catalog build stops on a change to an admitted tool’s metering flag or the appearance of an unclassified public tool. A dollar price change that preserves the upstream `metered` flag requires a separate pricing review before continued exposure.

### 2. General lexical-catalog hardening and operation-level `searchable: false` (ADR-0005, ADR-0009, ADR-0011)

- **Operation-level `searchable: false`:** Extends ADR-0005 to exact-ID lookup and filter-vocabulary operations (`documents_get`, `knowledge_get`, `terms_list`). They stay callable in `execute`, `codemode.describe`, and `codemode.spec()`, without displacing primary search operations in lexical `search` pages.
- **Bounded keyword harvest:** General builder rules skip oversized closed enum arrays (>30 values) and avoid deep nested output-schema keyword harvesting so 249-country-code enums and deep nested fields cannot crowd out domain keywords or cause cross-family captures.
- **Short scored description vs. full reference prose:** When an upstream operation description exceeds a general length threshold, `description` (scored by lexical search and shown on public cards) is built from the opening sentence, `when_to_use`, and any curated Raven note, while full upstream prose remains available via `codemode.describe(id)`.
- **Signature and describe compaction:** Large closed enums render compactly in card signatures (`string /* N values */`), oversized output schemas compact in `codemode.describe`, and `outputKeys` extraction handles root-level `anyOf` unions.

### 3. Row-level grounding, structured empty detection, and untrusted-source provenance (ADR-0007)

- Empty document searches carry `caveat: "no-rows"` even when NG returns podcast context, pagination, counts, a notice, or recovery suggestions.
- Rows marked `meaning` or `like` carry `caveat: "unverified-match"`. Document and knowledge searches also carry that caveat if any row lacks its match mode. A project detail lookup with only similar projects or ambiguous handles carries the same caveat.
- The adapter removes account-scoped `mine` fields and moderation candidates from project search. Project detail keeps public disambiguation candidates. The executor filters `empty.next` to operations in the exposed Lumenloop manifest.
- The adapter validates `meta.untrusted` paths. An omitted or empty list means NG declared no untrusted paths. A malformed list marks the whole payload. `evidence-checkpoint.ts` holds the fixed warning text and `source-basis.ts` renders it when a call has non-empty or malformed labels. Only the boolean warning signal reaches the footer. Unexpected HTTP 202 and redirect responses return errors.

## Consequences

- Raven drops all V1 Lumenloop shape workarounds (`search_content_semantic` flattener, hardcoded `list_documents` sort enum, unverified output-schema null list, `meta.format: "text"` soft-empty branch, and `/v1/me` count union).
- 1:1 NG names allow scripts to execute NG's structured `empty.next` recovery suggestions directly.
- Routing gates require one explicit re-baseline via a closed V1→NG card alias table in `eval/lib/grade.mjs`, with zero new forbidden captures on non-Lumenloop rows.
- Rung 1 uses free live parity checks against `api.lumenloop.dev`. PR 2 stays on hold until the upstream NG cutover at `api.lumenloop.com` and the Rung 2 paired V1-vs-NG evaluation of answer quality and cost per answer.
