# inventory/ — service inventory snapshots

Generated snapshots of the four upstream services for catalog assembly and drift detection.

`scripts/build-catalog.mjs` reads `lumenloop.json`, `stellar-light.json`, and `stellar-docs-titles.json` alongside authored `specs/stellar-docs.json`, `specs/stellar-org.json`, the skills manifest, and pinned skill files (via the hash-verified cache) ([scripts guide](../scripts/README.md)). `stellar-docs.json` and `stellar-org.json` are drift evidence only.

## Refresh

```bash
node scripts/refresh-inventory.mjs
```

Requires Node 24 (`.nvmrc`), no dependencies, and `LUMENLOOP_API_KEY` + `MINTLIFY_ASSISTANT_API_KEY` in `.env` or the environment.

- **Idempotent & deterministic:** rewrites a file only when content (ignoring `fetchedAt`) changes, sorting keys and tool/skill arrays so diffs reflect real contract changes.
- **Secret guard:** refuses to write outputs containing configured secret values (≥6 chars) from `.env` or the two auth environment variables (`LUMENLOOP_API_KEY`, `MINTLIFY_ASSISTANT_API_KEY`). `LUMENLOOP_API_BASE` is public configuration.

### Daily refresh in CI

`refresh.yml` runs the same refresh daily and reconciles one `drift`-labeled issue per `<class>:<source>` key via `scripts/sync-drift-issues.mjs` (opening, updating only when a key's report changes, and closing on clear). Missing `LUMENLOOP_API_KEY` or `MINTLIFY_ASSISTANT_API_KEY` secrets fail in `stellar-experimental/stellar-raven` and skip with a notice on forks.

On a fork, set two repository variables:

- `RAVEN_SERVICE_URL`: deployed Raven base URL for `/health/skills` (without it, refresh skips on a fork).
- `REFRESH_ISSUE_ASSIGNEE`: drift-issue assignee ([operations guide](../docs/operations.md#scheduled-workflows) owns the default).

## Files

| File | Contents | Drift signal |
| --- | --- | --- |
| `lumenloop.json` | Keyless NG tool metadata, public skill metadata and paths, and guest OpenAPI. Keyed discovery adds non-public stubs and caller tier/lane. | Public tools, schemas, annotations, `spend` classification and async flows, non-public stub changes, `changelogCursor` (including `breaking`), `openapiVersion` |
| `stellar-light.json` | Keyless `GET /api/openapi.json` plus `GET /api/status` with volatile fields (`generatedAt`, `usage`) stripped. | `changelogLatest`, `openapiVersion` |
| `stellar-docs.json` | Mintlify backend identity, search/page probe shapes, and keyless `llms.txt` page-index fingerprint. | `source`, `contract`, `pageIndex` |
| `stellar-docs-titles.json` | Deduplicated titles and paths from `llms.txt` and nested `/_llms/*.txt`, used by the catalog builder for routing keywords. | Title/path additions, removals, rewords |
| `stellar-org.json` | Origin, search path, keyless site-search row keys, and page probe status/content-type/`<main>` check. | `source`, `contract` |

### `lumenloop.json` details

The refresh reads public tools, tool detail, OpenAPI, changelog, public skills, and their file paths without an Authorization header. Keyed discovery reads tier and lane from `/v1` and adds names from the caller's tool list that were absent from keyless discovery. Those tools carry only `name`, `listed_in_public_catalog: false`, and `partner_stub: true`. Non-public skills carry only `name`, `set`, `tier`, and `partner_stub: true`. Skill file contents, keyed descriptions and schemas, caller exclusions and workflows, and account limits stay out of the snapshot.

Discovery currently defaults to `https://api.lumenloop.dev` (NG) while `api.lumenloop.com` still serves V1. Set `LUMENLOOP_API_BASE=https://api.lumenloop.com` once `api.lumenloop.com` cuts over. Requests refuse redirects, and URLs in either capture use the canonical `https://api.lumenloop.com` production origin in the snapshot.

Run `node scripts/refresh-inventory.mjs --service lumenloop --keyless` to verify public discovery without a key. This writes a public-only snapshot with `access: null` and zero tool stubs. Use a keyed refresh to produce the complete CI snapshot. Drift reports flag public tool changes and stub additions or removals independently within the Lumenloop inventory issue.

## Generated — never hand-edited

Rebuild files here with `scripts/refresh-inventory.mjs` ([`AGENTS.md`](../AGENTS.md#commands-and-verification)). Stellar Docs and stellar.org operation definitions live in `specs/stellar-docs.json` and `specs/stellar-org.json`. Lumenloop's Raven exposure policy lives in `scripts/exposure.mjs`.
