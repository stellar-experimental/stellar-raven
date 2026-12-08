---
name: improvements-pipeline
description: "Maintain the improvements/ upstream-findings pipeline: file verified defects, resolve intake targets, run probes, regenerate INDEX.md, and verify upstream fixes live."
---
# Improvements Pipeline

See [improvements/README.md](../../../improvements/README.md) for charter; `scripts/improvements-lint.mjs` enforces frontmatter, unique required body sections, ID uniqueness, and intake mapping.

## Filing & follow-up judgment
1. **Allocate ID:** check BOTH `improvements/<collection>/` AND `improvements/resolved.json` and take `max + 1` for that service prefix.
2. **Verify live:** reproduce directly against the upstream surface (never rely on cached answers or third-party claims); calibrate version/scope and check adjacent prose.
3. **Regenerate index:** always run `npm run improvements:index` and `npm run improvements:lint` (never hand-edit `improvements/INDEX.md`).
4. **File upstream:** run `npm run improvements:file -- --file <path> --dry-run` first and review as a maintainer using [references/upstream-writing-style.md](references/upstream-writing-style.md). Never open upstream PRs; obtain owner approval for outward posts.
5. **Close only on live proof:** GitHub issue closure is not truth. Verify fixes live with an independent reviewer, then record the receipt via `npm run improvements:resolve`. If residual defects remain, open a self-contained successor; declined does not mean false.
