---
name: cloudflare-observability-review
description: "Investigate live Cloudflare Workers observability for stellar-raven-codemode: production MCP logs, Playground telemetry, traces, Ray IDs, and AI Gateway diagnostics."
---
# Cloudflare Observability Review

- Read-only telemetry investigation only; stop immediately on 403/scope errors. Never log or quote user secrets or raw request payloads.
- **Preferred query path (`cf` CLI):** use `cf o11y telemetry query --body '<json>'` with `"preview": true` inside the JSON body so query results are not persisted (`--preview` alongside `--body` is dropped by `cf`; verify the active profile/account and `workers-observability.read`/`.write`, `workers-observability-telemetry.write`, and `aig:read` scopes with `cf auth whoami`; omit `--account-id` so `cf` uses the active account). Do not rely on `bf` `cloudflare-execute` for Workers Logs when its OAuth token lacks `workers-observability.write` (`403`, code `10104`).
- **Query API syntax traps (`cf o11y telemetry query`):**
  - Calculation operators: percentiles use `median` (not `p50`), `p90`, `p95`, `p99`, etc.; other aggregations include `count`, `avg`, `min`, `max`.
  - `groupBys` entries must declare the field's real `type` (`string`/`number`/`boolean`, e.g., `ok` is `boolean` — wrong `type` returns zero groups), and grouping on nullable fields (`skipped`, `reason`) silently drops rows where the field is `null` or absent — compare against an ungrouped `count` or group by non-null fields (`ok`, `hit`, `kind`) first.
  - Structured app JSON lives under `events.events[i].source` on `cf-worker` log rows; `$workers.outcome` and request metadata (`asOrganization`, user agent, HTTP status) live on `cf-worker-event` invocation rows, joined to app logs by `$metadata.requestId` (top-level message is `$metadata.message`).
  - When auditing Worker runtime errors/OOMs, filter `$workers.outcome != "ok"` and `!= "canceled"` (client-aborted `/mcp` POSTs commonly appear as `canceled`); handled HTTP/OAuth 4xx responses still complete with `$workers.outcome = "ok"`.
- **Join semantics (ADR-0004):** use Cloudflare `cf-ray` (normalized Ray ID) to join Worker logs, traces, and spans; there is no app-level `correlationId`.
- **Platform measurement traps:** account for Workers Logs index lag, 7-day log retention clip, read-time ABR sampling (production ingest is 100%, `head_sampling_rate: 1` for logs and traces; check `statistics.abr_level` per query, narrow the window or add filters until `abr_level === 1` before trusting counts or cross-request joins, and note that under independent 1-in-N downsampling cross-request pairs such as `artifact_write` → `artifact_read` co-sample at only ~1/N²), group-limit saturation, and AI Gateway cache behavior (`cf-aig-skip-cache`).
- **Known code traps:** `artifact_write` `skipped: "unavailable"` in `src/executor/run.ts` is expected for ownerless Playground (`src/demo/tools.ts`) and API-key calls (`resolveArtifactOwner` in `src/server.ts`), not an R2 outage. `subjectHash: null` indicates API-key/unattributed access, not necessarily anonymous traffic.
- **OAuth provider errors:** `@cloudflare/workers-oauth-provider` emits internal reason codes (e.g. `grant_audience_unbound`) via `oauth_error`; correlate with `auth_reject` and `mcp_request`.
- **Skill availability:** correlate `skill_read` `from` provenance (`memo`/`cache`/`upstream`/`none`) and `skill_canary` verdicts before diagnosing upstream vs Worker-egress issues.
