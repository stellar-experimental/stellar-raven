# Usage Collection & Reporting

`src/usage/collector.ts`, `usage/wrangler.jsonc`, `usage/migrations/`, and `usage/report-site/` own
Tail Worker ingestion, D1 schemas, aggregate queries, and the report API.

## Privacy & interpretation
- Count identifiable logged responses and distinct pseudonymous accounts only for operational trends; never infer organizations or publish user queries/answers/raw account IDs.
- Keep OAuth and API-key counts separate, qualify collection gaps or hash rotations, and use synthetic fixtures for public development. Keep production figures and private exports in owner-controlled storage outside the repository.
- Publish matching disclosures before enabling collection and honor retention after detaching the Tail consumer.

## Archive setup (forks and new deployments)
1. Provision a private D1 database and update `usage/wrangler.jsonc`.
2. Apply migrations in `usage/migrations/` before deploying `stellar-raven-usage`.
3. Attach the `stellar-raven-usage` tail consumer in root `wrangler.jsonc`, deploy, and verify with `scripts/check-usage-deployment.mjs` and `scripts/check-usage-health.mjs`.
4. Deploy `usage/report-site/` with independent `REPORT_TOKEN` credentials and verify owner-only hosting access after publishing.
