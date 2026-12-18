---
name: improvements-pipeline
description: "Maintain the improvements/ upstream-findings pipeline: file verified defects, resolve intake targets, run probes, regenerate INDEX.md, and verify upstream fixes live."
---
# Improvements Pipeline

See [improvements/README.md](../../../improvements/README.md) for charter; `scripts/improvements-lint.mjs` enforces frontmatter, unique required body sections, ID uniqueness, and intake mapping.

Route Raven scoping and discovery gaps to [the repo queue](../../TODO.md).

## Filing & follow-up judgment
1. **Allocate ID:** start above the highest ID for that service prefix across `improvements/<collection>/` and `improvements/resolved.json`. For parallel filing, the orchestrator reserves disjoint ranges before assignment.
2. **Verify live:** reproduce directly against the upstream surface (never rely on cached answers or third-party claims); calibrate version/scope and check adjacent prose.
3. **Regenerate index:** always run `npm run improvements:index` and `npm run improvements:lint` (never hand-edit `improvements/INDEX.md`).
4. **File upstream:** run `npm run improvements:file -- --file <path> --dry-run` first and review as a maintainer using [references/upstream-writing-style.md](references/upstream-writing-style.md). Follow [posting authority](../../../AGENTS.md#coordination--release) for filings and resolution comments.
5. **Close only on live proof:** GitHub issue closure is not truth. Verify fixes live with an independent reviewer, then record the receipt via `npm run improvements:resolve`. If residual defects remain, open a self-contained successor; declined does not mean false.
