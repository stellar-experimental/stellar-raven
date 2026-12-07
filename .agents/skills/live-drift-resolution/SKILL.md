---
name: live-drift-resolution
description: Resolve daily live-drift issues when upstream inventories, docs titles/anchors, skill pins, or Worker canary diverge from committed snapshots.
---
# Live Drift Resolution

1. **Regenerate locally** (`node scripts/refresh-inventory.mjs`, `node scripts/build-catalog.mjs`, `npm run family-text:build`, `npm run spec:build`) and inspect `node scripts/diff-inventory.mjs <surface|text|deep> <before> <after>` to classify drift: provenance-only, surface-change, routing-text, or skill-pin.
2. **Exposure discipline:** never loosen exposure guards in `scripts/exposure.mjs` or `src/policy/scout-exposure.ts` to silence a build error; evaluate new or removed upstream ops explicitly.
3. **Deep drift check:** equal text with changed schemas/behavior is model-visible; check downstream consumers in `src/`, `test/`, and `eval/`.
4. **Gate integrity:** never re-baseline a red routing gate (`npm run eval:routing -- --gate`) without independent root-cause analysis. Skill pin updates require body-diff review and `scripts/check-pin-review.mjs`.
5. **Verify & ship:** run baseline tests, `npm run test:smoke`, `npm run eval:routing -- --gate`, and `npm run secrets:scan -- --tree`; require independent review for non-mechanical drift; verify production after authorized deploy before closing the drift issue.
