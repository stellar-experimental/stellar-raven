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
- All non-admitted NG wire names feed `scripts/emitted-text-guard.mjs` so neither Raven prose nor upstream `returns` text can emit references to unexposed write/account tools.

### 2. General lexical-catalog hardening and operation-level `searchable: false` (ADR-0005, ADR-0009, ADR-0011)

- **Operation-level `searchable: false`:** Extends ADR-0005 to exact-ID lookup and filter-vocabulary operations (`documents_get`, `knowledge_get`, `terms_list`). They stay callable in `execute`, `codemode.describe`, and `codemode.spec()`, without displacing primary search operations in lexical `search` pages.
- **Bounded keyword harvest:** General builder rules skip oversized closed enum arrays (>30 values) and avoid deep nested output-schema keyword harvesting so 249-country-code enums and deep nested fields cannot crowd out domain keywords or cause cross-family captures.
- **Short scored description vs. full reference prose:** When an upstream operation description exceeds a general length threshold, `description` (scored by lexical search and shown on public cards) is built from the opening sentence, `when_to_use`, and any curated Raven note, while full upstream prose remains available via `codemode.describe(id)`.
- **Signature and describe compaction:** Large closed enums render compactly in card signatures (`string /* N values */`), oversized output schemas compact in `codemode.describe`, and `outputKeys` extraction handles root-level `anyOf` unions.

### 3. Row-level grounding, structured empty detection, and untrusted-source provenance (ADR-0007)

- **Structured empty detection:** `hasServiceData()` in `src/executor/providers.ts` treats list pagination/status envelopes (`total`, `nextCursor`, `prevCursor`, `empty`, `notice`, `counts`) as metadata so empty NG search responses accurately emit `caveat: "no-rows"`.
- **Row-level candidate caveat:** `resultCaveat()` checks upstream-declared row-level `match.via` (`"meaning"` or `"like"` → `caveat: "unverified-match"`), replacing V1's blunt operation-lane heuristic so words-only/filtered browses stay uncaveated while hybrid/meaning rows always carry candidate-evidence guidance.
- **Host-owned `meta.untrusted` and `words_only` propagation:** `src/adapters/lumenloop.ts` validates upstream `meta.untrusted` paths and `data.notice` (`words_only`), passing them as typed host-only sibling metadata (never mutating `data` or interpolating upstream strings as instructions) into `providers.ts`, `source-basis.ts`, `evidence-checkpoint.ts`, and payload-free telemetry. Unexpected `202` or `3xx` redirect responses fail as errors.

## Consequences

- Raven drops all V1 Lumenloop shape workarounds (`search_content_semantic` flattener, hardcoded `list_documents` sort enum, unverified output-schema null list, `meta.format: "text"` soft-empty branch, and `/v1/me` count union).
- 1:1 NG names allow scripts to execute NG's structured `empty.next` recovery suggestions directly.
- Routing gates require one explicit re-baseline via a closed V1→NG card alias table in `eval/lib/grade.mjs`, with zero new forbidden captures on non-Lumenloop rows.
- Answer quality and cost per answer are validated via free live parity checks against `api.lumenloop.dev` (Rung 1) and a capped paired V1-vs-NG evaluation (Rung 2) before cutover.
