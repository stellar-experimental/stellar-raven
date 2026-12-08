---
name: cloudflare-observability-review
description: Investigate live Cloudflare Workers observability for stellar-raven-codemode: production MCP logs, Playground telemetry, traces, Ray IDs, and AI Gateway diagnostics.
---
# Cloudflare Observability Review

- Read-only telemetry investigation only; stop immediately on 403/scope errors. Never log or quote user secrets or raw request payloads.
- **Preferred query path (`cf` CLI):** use `cf o11y telemetry query --body '<json>'` (installed `/usr/local/bin/cf`, authenticated as `ecosystem@stellar.org` with `workers_observability:read/write` and `aig:read/write` scopes; omit `--account-id`, `cf` uses the active account). Do not rely on `bf` `cloudflare-execute` for Workers Logs when its OAuth token lacks `workers-observability.write` (`403`, code `10104`).
- **Query API syntax traps (`cf o11y telemetry query`):**
  - Percentile operators are `median` (not `p50`), `p90`, `p99`, `avg`, `max`, `count`.
  - `groupBys` on nullable fields (`skipped`, `reason`) silently drop rows where the field is absent — query `count` grouped by non-null fields (`ok`, `hit`, `kind`) first.
  - Event JSON fields live under `events.events[i].source`; top-level Worker outcome/message live under `$workers.outcome` and `$metadata.message`.
  - When auditing real Worker errors/OOMs, filter `$workers.outcome != "ok"` AND `$workers.outcome != "canceled"` (client-aborted `/mcp` POSTs dominate `canceled`).
- **Join semantics (ADR-0004):** use Cloudflare `cf-ray` (normalized Ray ID) to join Worker logs, traces, and spans; there is no app-level `correlationId`.
- **Platform measurement traps:** account for Workers Logs index lag, 7-day log retention clip, `head_sampling_rate: 0.1` / `abr_level: 10` sampling (cross-request pairs such as `artifact_write` → `artifact_read` only co-sample ~1% of pairs), group-limit saturation, and AI Gateway cache behavior (`cf-aig-skip-cache`).
- **Known code traps:** `artifact_write` `skipped: "unavailable"` in `src/executor/run.ts` is expected for ownerless Playground (`src/demo/tools.ts`) and API-key calls (`resolveArtifactOwner` in `src/server.ts`), not an R2 outage. `subjectHash: null` indicates API-key/unattributed access, not necessarily anonymous traffic.
- **OAuth provider errors:** `@cloudflare/workers-oauth-provider` emits internal reason codes (e.g. `grant_audience_unbound`) via `oauth_error`; correlate with `auth_reject` and `mcp_request`.
- **Skill availability:** correlate `skill_read` `from` provenance (`memo`/`cache`/`upstream`/`none`) and `skill_canary` verdicts before diagnosing upstream vs Worker-egress issues.
