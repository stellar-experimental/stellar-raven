# 2026-12-05 — Issues (#623, #602, #597–#599) & Lumenloop NG Trigger 2

- **Lead:** Antigravity (Gemini Neon, high)
- **Base `main`:** `ad2751d6466fdc72a9f8c4c65f04662b66d5c79b`
- **Owner authorization (2026-12-05):**
  1. `#623`: carefully assess `projects_analytics_get` and `projects_tokens_history_get`; exclude/defer with a TODO item if appropriate and draft any relevant upstream notes with `dimafy`.
  2. Lumenloop NG Trigger 2: run now against `api.lumenloop.dev` (`.dev` auth-host support, live-verify & retire fixed/obsolete `ll-*` findings, narrow partials, repoint `intake.json`).
  3. Outward Lumenloop NG comments: single consolidated recap in `lumenloop/lumenloop-ng#5627` (retiring `ll-032` on NG while noting legacy `stellar-ecosystem-db#13` YAML stays open, and folding the `dimafy`-vetted `anonymous_mcp: true` catch into `#5627`).
  4. Scope: open issues (`#623`, `#602`, `#597`–`#599`) + moved improvements only (post-2.2c register maintenance stays deferred to its Dec 11 window).
  5. Authority: full end-to-end — merge independently reviewed PRs, post replies & close issues, and deploy to production after gates pass.

## Outcome

Retained as the permanent index for the review records cited by `improvements/resolved.json` receipts (`sd-110`, `sd-107`, `sd-005`, the 18 retired `ll-*` entries, and the 2026-12-06 follow-up retirements `ll-007` and `ll-013`) and `.agents/TODO.md` Trigger 2.

| Lane | Scope | Author | Independent Reviewer | PR / Merge | Issues / Outward Replies |
|---|---|---|---|---|---|
| Lane 1 | `#623` Exclude sign-in-only `projects_analytics_get` & `projects_tokens_history_get`, absorb Lumenloop `.dev` 387 drift, update ADR-0013 + TODO | Codex frontier (`gpt-6.2-astra`) | Claude Opus (`claude-opus-5-5`) — APPROVE (reconciled S1 in ADR-0013) | [#625](https://github.com/stellar-experimental/stellar-raven/pull/625) (`bccc8c61`) | `#623` (closed post-deploy) |
| Lane 2 | `#602` Isolated Maintenance Exception (`M2`): `q-infra-software-versions-current-protocol` + P30 sentinels (`30.0.0`) | Claude Opus (`claude-opus-5-5`) | Codex frontier (`gpt-6.2-astra`) — APPROVE | [#624](https://github.com/stellar-experimental/stellar-raven/pull/624) (`f01d848e`) | `#602` closed (24/24 sentinels hold; non-blocking note on heading rollover sentinel kept here) |
| Lane 5 | Isolated Maintenance Exception (`M3`): lift `sd-110` (`q-soroban-cli-bindings`) & `sd-005` (`q-defi-x402-on-stellar-what`) partial caps; `sd-107` zero corpus refs | Claude Opus (`claude-opus-5-5`) | Codex frontier (`gpt-6.2-astra`) — APPROVE | [#626](https://github.com/stellar-experimental/stellar-raven/pull/626) (`61ac32be`) | Refs `#597`, `#598`, `#599` (3 register clusters newly reopened: `cluster-095`, `cluster-103`, `cluster-125`; open total 26 → 29) |
| Lane 3 | `#597`–`#599` Retire `sd-110`, `sd-107`, `sd-005` to `improvements/resolved.json` | Claude Fable (`claude-fable-5-2`) | Codex workhorse (`gpt-6.2-sol`) — APPROVE / RETIRE (`review-lane3-sol.md`) | [#627](https://github.com/stellar-experimental/stellar-raven/pull/627) (`5ef92f13`) | Closed `#597`, `#598`, `#599`; upstream replies `stellar-docs#3151#issuecomment-7438996757`, `#3145#issuecomment-7438997107`, `#2565#issuecomment-7438997365` |
| Lane 4 | Lumenloop NG Trigger 2: temporary `.dev` auth-host support + tests, live-verify 38 `ll-*` findings, retire 18 (13 fixed, 5 obsolete), narrow 6 partial (`ll-007`, `ll-008`, `ll-011`, `ll-012`, `ll-013`, `ll-014`), repoint `intake.json` to `lumenloop/lumenloop-ng#5627` | Codex workhorse (`gpt-6.2-sol`) | Claude Opus (`claude-opus-5-5`) ×2 (`review-lane4-opus.md`, `review-lane4-final-opus.md`) — reconciled all findings | [#628](https://github.com/stellar-experimental/stellar-raven/pull/628) (`063dede2`) | Consolidated NG recap + `anonymous_mcp: true` note: `lumenloop/lumenloop-ng#5627#issuecomment-7439208399` |
| Follow-up (2026-12-06) | Retire `ll-007` and `ll-013` after `lumenloop/lumenloop-ng#5754` + `#5627#issuecomment-7441667149`; confirm `anonymous_mcp` fix (`#5754`) and `projects_tokens_history_get` removal (`#5767`) | Antigravity (Gemini Neon, high) | Claude Opus (`claude-opus-5-5`, high) — RETIRE / VERIFIED (`review-ll007-ll013-opus.md`); Codex Sol (`gpt-6.2-sol`, high) diff audit | [#634](https://github.com/stellar-experimental/stellar-raven/pull/634) (`507a5786`) | Confirmation posted & read back: `lumenloop/lumenloop-ng#5627#issuecomment-7449028930` |
| Drift refresh (2026-12-06) | Absorb Lumenloop `.dev` 387 → 471 drift (`service:raven` key: 10 tools = 9 public + 1 stub, 7 skills, 23 OpenAPI ops), drop `projects_tokens_history_get` stub from inventory while keeping it in `EXCLUDED_LUMENLOOP_OPS`, verify 17/17 live `callLumenloop` responses against Draft 2020-12 output schemas, update ADR-0013 + TODO + `eval/gates.json` (514/514 routing rows byte-identical) | Antigravity (Gemini Neon, high) | Claude Opus (`claude-opus-5-5`, high) — APPROVE (`review-lumenloop-drift-opus.md`; reconciled L1, L3, L4; L2 upstream passthrough prose noted) | `chore/lumenloop-drift-refresh-2026-12-06` | — (deploying to production after merge) |

## Retained review records in this folder
- `review-lane3-sol.md` — independent live verification for `sd-110`, `sd-107`, `sd-005`
- `review-lane4-opus.md` & `review-lane4-final-opus.md` — independent live verification and handoff audit for the 18 retired and 6 narrowed `ll-*` findings
- `review-ll007-ll013-opus.md` — independent live verification for retiring `ll-007` and `ll-013`, confirming the `#5754` `anonymous_mcp` fix, and confirming `#5767` removed `projects_tokens_history_get`
- `review-lumenloop-drift-opus.md` — independent diff, schema, live-API, and routing-gate review for the 2026-12-06 Lumenloop `.dev` 387 → 471 drift refresh
