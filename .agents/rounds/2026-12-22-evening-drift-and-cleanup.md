# Evening drift, dependency alert and cleanup — 2026-12-22

## Scope
The owner asked the lead to fix the open Dependabot alert, finish every remaining item that is
clear and able, document the rest, and leave the repository clean locally and on GitHub. In scope:
the drift issues a manual `refresh.yml` run opened (`#718`–`#720`), the `hono` alert, the queued
check of `q-ti-scaffold-stellar`, a sweep of earlier sessions for loose ends, and branch, worktree
and temporary-file cleanup. Out of scope: every held, monitored or trigger-gated item in
`.agents/TODO.md`, the owner decisions, and the Dec 26 and Dec 27 follow-ups. No paid or
model-calling runs.

## Lanes

| Lane | Model / Effort | Scope | Status |
|---|---|---|---|
| Author and lead | Claude Fable 5.2 (`claude-fable-5-2`) | Drift absorb, gate re-baseline, `hono` bump, records, cleanup | Complete |
| Independent review | Claude Opus 5.6 (`claude-opus-5-6`, read-only) | Each PR diff with its own checks | See each entry |

## Ledger

### Live drift (`#718`, `#719`, `#720`)

- A manual `refresh.yml` run on `main` (run `51160012126`, 2026-12-22T20:20Z) failed on drift and
  opened the three issues. The scheduled runs of Dec 21 and Dec 22 had failed on the drift that
  `#710` and `#709` absorbed.
- Regeneration: `node scripts/refresh-inventory.mjs` rewrote `inventory/lumenloop.json` and
  `inventory/stellar-docs.json` (`stellar-light`, `stellar-org` and the Docs titles unchanged);
  `npm run docs:anchors:build` reported 990 pages, 4,471 headings, 77 ambiguous headings and 1
  changed page; `node scripts/check-skills-drift.mjs` exits 0 (`stellar-dev` at `19f29c34d61f`);
  `node scripts/build-catalog.mjs`, `npm run family-text:build` and `npm run spec:build` exit 0.
- Classification with `node scripts/diff-inventory.mjs`:
  - `inventory/lumenloop.json` (`#718`): `surface` exits 0; `text` and `deep` exit 1 on one
    operation. `knowledge_search` gains an optional boolean `pinned` input and one description
    clause naming it. Rows of `knowledge_get` and `knowledge_search` gain `happenedOn` (a date or
    null) and `pinned`. No operation, skill or stub is added or removed, and no policy field
    changes. The changelog cursor moves to a 2026-12-22 `documents_import` entry (not exposed).
  - `inventory/stellar-docs.json` (`#719`): all three modes exit 0. One page-index hash changed
    (`/_llms/data.txt`, 305 pages before and after).
  - `src/adapters/stellar-docs-anchors.json` (`#720`): one new heading, `Soroban Verifier`.
- Exposure: unchanged. No guard in `scripts/exposure.mjs` or `src/policy/scout-exposure.ts` was
  edited. The catalog stays at 161 entries.
- Routing: `npm run eval:routing -- --gate` first failed only on the manifest fingerprint.
  Compared with the accepted trace across all 514 rows, without opening holdout or
  confirmation-only rows: every lane is bit-for-bit identical (0 changed rows; legacy 236/293/322,
  card@5 123/179; skills 8/12/12; holdout 7/15/16 with 9 captures; protocol history 6/7/7;
  extended 98/114/117). `eval/gates.json` takes the new manifest SHA-256 (`dc20061faf9d` ->
  `d4cd7ad23575`), `baselinedAt`, `localTrace` and a note; no threshold or accepted total changes.
  The rerun prints `GATE PASS`.

### Horizon protocol-ceiling monitor (PASS)

- `GET https://stellarlight.xyz/api/repos/explain` for `stellar/stellar-horizon` with the monitor
  question returned HTTP 200, `MaxSupportedProtocolVersion = 30`, `generatedAt`
  `2026-12-22T20:24:28.448Z`, `scannedRef` `21c946cd565710f45a1f4bf513df8e25d6e5e3ef`,
  `answerSource` `stellarlight-code-scan`.
- Source at that commit, `internal/ingest/main.go` line 38: `MaxSupportedProtocolVersion uint32 = 30`.
  Same commit and value as the reading `.agents/TODO.md` already records for 2026-12-22.

## Outcome
Open until the PRs of this round merge; each merge and the cleanup are appended here.
