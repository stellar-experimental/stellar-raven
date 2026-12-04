# Upstream Improvements

Records reproducible defects in upstream services. `scripts/improvements-lint.mjs`,
`scripts/improvements-file-issue.mjs`, and `scripts/improvements-resolve.mjs` enforce schema,
unique required sections, ID uniqueness, intake mapping, and resolution receipts.

- Prove every defect live; separate missing upstream facts from failed Raven discovery before filing.
- Route Raven-owned fixes to `.agents/TODO.md`, not here.
- File through `npm run improvements:file` (never hand-file or open upstream PRs without owner approval).
- Keep defects open until an independent reviewer verifies resolution live and records a receipt via `npm run improvements:resolve`.
