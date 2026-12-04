---
name: cloudflare-observability-review
description: Investigate live Cloudflare Workers observability for stellar-raven-codemode: production MCP logs, Playground telemetry, traces, Ray IDs, and AI Gateway diagnostics.
---
# Cloudflare Observability Review

- Read-only telemetry investigation only; stop immediately on 403/scope errors. Never log or quote user secrets or raw request payloads.
- **Join semantics (ADR-0004):** use Cloudflare `cf-ray` (normalized Ray ID) to join Worker logs, traces, and spans; there is no app-level `correlationId`.
- **Platform measurement traps:** account for Workers Logs index lag, 7-day log retention clip, ABR sampling, group-limit saturation, and AI Gateway cache behavior (`cf-aig-skip-cache`).
- **Known code traps:** `artifact_write` `skipped: "unavailable"` in `src/executor/run.ts` is expected for ownerless Playground (`src/demo/tools.ts`) and API-key calls (`resolveArtifactOwner` in `src/server.ts`), not an R2 outage. `subjectHash: null` indicates API-key/unattributed access, not necessarily anonymous traffic.
- **OAuth provider errors:** `@cloudflare/workers-oauth-provider` emits internal reason codes (e.g. `grant_audience_unbound`) via `oauth_error`; correlate with `auth_reject` and `mcp_request`.
- **Skill availability:** correlate `skill_read` `from` provenance (`memo`/`cache`/`upstream`/`none`) and `skill_canary` verdicts before diagnosing upstream vs Worker-egress issues.
