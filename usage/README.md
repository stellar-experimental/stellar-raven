# Usage Collection & Reporting

`src/usage/collector.ts`, `usage/wrangler.jsonc`, `usage/migrations/`, and `usage/report-site/` own
Tail Worker ingestion, D1 schemas, aggregate queries, and the report API.

## Privacy & interpretation
- Count identifiable logged responses and distinct pseudonymous accounts only for operational trends; never infer organizations or publish user queries/answers/raw account IDs.
- Keep OAuth and API-key counts separate, qualify collection gaps or hash rotations, and use synthetic fixtures for public development. Keep production figures and private exports in owner-controlled storage outside the repository.
- Publish matching disclosures before enabling collection and honor retention after detaching the Tail consumer.

## Operator scripts
- **Monthly D1 report (`scripts/usage-report.mjs`):** run `node scripts/usage-report.mjs --from YYYY-MM --to YYYY-MM [--local]` (`--to` is an exclusive UTC month bound). Queries D1 `stellar-raven-usage` using `usage/wrangler.jsonc` (`--remote` by default; pass `--local` for the local test DB and set `WRANGLER_PROFILE` for a named profile) and prints JSON with `months` (aggregate counts from `usage/report-site/cloudflare/queries.js`) and `receipts` (receipt timestamps, truncated/interrupted invocations, missing response IDs, failed statements, and canary continuity). Inspect receipt dates and canary continuity before sharing; never commit production output.
- **Sites dashboard sync (`scripts/sync-usage-site.mjs`):** run `node scripts/sync-usage-site.mjs <Sites checkout>` after merging dashboard changes to `main`. Requires a clean Raven checkout on `main` matching `origin/main`, a separate clean Sites git checkout whose `.openai/hosting.json` `project_id` matches `usage/report-site/.openai/hosting.json`, and unmodified previously mirrored files (after bootstrap, the script verifies SHA-256 hashes only for paths listed in the previous `.raven-source.json`—check any newly mirrored paths in the Sites checkout for collisions before syncing, since unrecorded paths are overwritten). Mirrors tracked files under `usage/report-site/`, removes deleted files, and writes updated `.raven-source.json` provenance so the Sites checkout can be reviewed, built, and published directly.

## Archive setup (forks and new deployments)
1. Provision a private D1 database and update `usage/wrangler.jsonc`.
2. Apply migrations in `usage/migrations/` before deploying `stellar-raven-usage`.
3. Attach the `stellar-raven-usage` tail consumer in root `wrangler.jsonc`, deploy, and verify with `scripts/check-usage-deployment.mjs` and `scripts/check-usage-health.mjs`.
4. Deploy `usage/report-site/` with independent `REPORT_TOKEN` credentials and verify owner-only hosting access after publishing.
