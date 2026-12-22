# Operations

Code, `wrangler.jsonc`, `package.json`, and `.github/workflows/` own scripts, bindings, and schedules.
This guide holds operator-only release, retention, and account-deletion procedures.

## Deploy & verify
- Release via `npm run deploy` from the intended Cloudflare account on a clean `origin/main` checkout (reserve `DEPLOY_ALLOW_UNCLEAN=1` for explicit off-main releases).
- Wait for the required checks (`test`, `secrets`) to pass on the exact commit before deploying.
- After deploy, verify canonical `/`, `/health`, `/health/skills` (confirm post-deploy `checkedAt`), and unauthenticated `/mcp` challenge.
- Named API keys (`scripts/mcp-key.mjs`) authorize MCP tool calls and carry no user artifact identity. Allow KV propagation time when planning key rotations or emergency revocations.

## Production KV reads

Use `wrangler kv key list --remote`, `wrangler kv key get --remote` or
`wrangler kv bulk get --remote` with the intended binding. Limit bulk reads to 100 keys
per call. Keep raw values and identifying keys out of reports.

## Data retention
- Application TTLs and logical expiry are owned by `src/auth/retention.ts`, `src/artifacts/store.ts`, `src/demo/budget.ts`, and `usage/`.
- External/physical retention (Cloudflare Workers Logs, AI Gateway metadata, R2 bucket lifecycle, WorkOS records, and provider-managed keys) is configured in provider dashboards and must be verified there—app TTLs do not establish vendor-side physical erasure.
- Resolve any discrepancy between `/terms` (`src/site.ts`) and configured retention before relying on public claims.

## Account-data deletion
There is no self-service or admin deletion endpoint. For a verified requester:
1. Verify requester identity and resolve their WorkOS subject ID.
2. Derive the hashed identifiers used by `src/auth/workos.ts`, `src/artifacts/store.ts`, `src/observability-request.ts`, and `src/demo/budget.ts`.
3. Clear and verify absence across all three Raven stores:
   - **`OAUTH_KV`:** list and delete the user's grants (`grant:<subject>:*`), tokens (`token:<subject>:*`), and Playground rate-limit keys. Re-authorizing a CIMD client leaves earlier grants active, so operator revocation must delete both `grant:<subject>:*` and `token:<subject>:*`. (`cimd:v2:*` entries are shared public client metadata cached by `@cloudflare/workers-oauth-provider` for 24 hours, not user-scoped data.)
   - **`ARTIFACTS` (R2):** list and delete every object under `art/<ownerHash>/`.
   - **Usage D1 (`stellar-raven-usage`):** delete matching pseudonymous rows; repeat this D1 deletion after any database restore covering the period.
4. Delete the WorkOS AuthKit identity only if the requester explicitly asks to remove their sign-in account. Note that signed Playground cookies expire naturally and individual Workers Log lines cannot be purged separately.
