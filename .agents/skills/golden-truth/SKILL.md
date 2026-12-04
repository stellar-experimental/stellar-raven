---
name: golden-truth
description: Update the golden Q->A corpus with verified, provenance-bearing truth edits across independent source classes.
---
# Golden Truth

`eval/qa/lint-corpus.mjs` and `eval/qa/lifecycle.mjs` enforce schemas, corroboration fields, and propose-then-activate rules.

## Judgment rules
1. **Classify truth domain:** separate stable protocol facts, scheduled/mutable facts, behavioral live contracts, and disputed/unverifiable claims.
2. **Triangulate across source classes:** require independent primary sources (code/XDR/CAP/SEP/docs/live network) rather than a single blog or summary. Record disputed/unverifiable claims honestly; never invent precision.
3. **Avoid clauses & key facts:** keep key facts concise (2–4 single-predicate facts) and write avoid items as `Do NOT ...` concrete falsehoods (never style/length preferences). Mirror `contradicted` corroboration rows in `golden.avoid`.
4. **Independence & anti-laundering:** a desired score increase is never a valid root cause. Require an independent reviewer (distinct from author). Flipping verdicts only toward `correct` without neutral source triggers is laundering.
5. **Recompile & verify:** run `npm run eval:qa:compile`, `npm run eval:qa:lint -- --stale --enforce-floors`, and `npm run eval:qa:register -- --check`.
