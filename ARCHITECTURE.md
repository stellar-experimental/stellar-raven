# Architecture

Raven exposes two MCP tools (`search` and `execute`) over a generated Stellar catalog. Source modules,
types, tests, and `wrangler.jsonc` are authoritative; this map records system boundaries only.

## Component boundaries
- **Entry & auth:** `src/server.ts`, `src/hosts.ts`, `src/auth/` (per-origin OAuth via WorkOS, API-key bearer auth, loopback dev bypass, redirect allowlist). Treat client names and native redirect schemes as unverified on consent screens.
- **MCP surface & Playground:** `src/mcp/tools.ts`, `src/demo/` (stateless `McpServer` per request; shared `search`/`execute` runner; Playground stays ownerless).
- **Catalog & lexical search:** `src/catalog/` (plain-Node, no `cloudflare:workers`; hit order is authoritative for navigation; open underlying sources before treating hits as answer evidence; ADR-0009).
- **Sandbox & policy:** `src/executor/`, `src/policy/`, `src/artifacts/store.ts` (networkless `LOADER` isolate with `globalOutbound: null`, manifest-driven argument normalization & guard, secret redaction, model-boundary truncation, owner-bound R2 artifacts on truncated results only).
- **Host adapters:** `src/adapters/` (plain-Node, uniform `{ ok: true, data }` / `{ ok: false, error }` envelopes; `soft-empty` vs `error` distinct; neither proves open-world absence).
- **Observability & usage:** `src/observability.ts` (allowlisted no-payload structured logs; Ray IDs join logs/spans per ADR-0004), `src/usage/collector.ts`, `usage/` (separate Tail Worker -> D1 aggregates; report each eval/usage instrument against its own denominator).

## 6. Skill availability posture
Raven pins only the official SDF `stellar-dev` skills at reviewed commits in `ecosystem-skills/MANIFEST.json` and forwards bodies rather than mirroring or bundling them (ADR-0012). Availability is monitored via `skill_read` error events, daily `check-mirrors.mjs --fetch`, and the hourly Worker canary (`GET /health/skills`). Diagnose upstream or egress failures rather than mirroring content.
