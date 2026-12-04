# Stellar Docs Policy

`specs/stellar-docs.json`, `src/adapters/stellar-docs.ts`, and `test/adapters.test.ts` own endpoints,
scopes, retries, and response shapes.

- Read full doc pages before asserting page-level claims; corroborate open-world negatives beyond the scoped candidate window.
- Route Stellar documentation content defects to the docs owner via `improvements/`.
- Keep Mintlify admin credentials maintenance-only (never in runtime code or bindings). Adopt any Raven-side retrieval change only for a general mechanism backed by a measured read-only A/B win, never per-query exceptions.
