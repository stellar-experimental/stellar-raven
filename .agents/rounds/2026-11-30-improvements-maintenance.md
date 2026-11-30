# 2026-11-30 Improvements & Open-Issue Maintenance Round

## Scope

Audit all 81 active `improvements/` findings (96 upstream GitHub refs), pending upstream PRs, and open repo issues (`#579`, `#580`, `#581`) on `agentpc` at `eb71eb66` using `improvements-pipeline`, `truth-maintenance`, and `dimafy`. Retire anything live-verified fixed after independent distinct-model re-derivation; hold silent on untouched or maintainer-gated threads; unblock `main` and PR `#580` in a separate PR.

Spend: USD 0 (subscription CLIs on `agentpc` + free HTTP/GitHub reads; 0 paid evals or API calls).

## Lanes

| Lane | Model / Effort | Role | Output |
|---|---|---|---|
| `maint-improvements` (`agentpc/t2q8`) | Claude Fable (`claude-fable-5-2`, high) | Full 81-finding audit, probes, live lint, live re-checks, `dimafy` briefings | [lane-improvements.md](2026-11-30-improvements-maintenance/lane-improvements.md) |
| `sls116-review-sol` (`agentpc/t2qb`) | Codex workhorse (`gpt-6.2-sol`, high) | Distinct independent re-derivation of `sls-116` retirement | [review-sls116-sol.md](2026-11-30-improvements-maintenance/review-sls116-sol.md) |
| `maint-repo-issues` (`agentpc/t2q9`) | Codex frontier (`gpt-6.2-astra`, high) | Open repo issues `#579`/`#581`, PR `#580`, mass-review blocker, CI/timers | Handled in separate unblock PR (`fix/2026-11-30-mass-review-unblock`) |

## Ledger

### Improvements pipeline & live verification

- `npm run improvements:lint -- --live`: passed (81 findings before retirement; 80 findings after `sls-116` retirement; 0 dangling refs).
- `npm run improvements:probes`: 13 probes run — 11 recurring, 0 fixed-candidate, 2 keyless inconclusive (`ll-003`, `ll-007`; both still reproduce).
- **`sls-116` retired (`RETIRE`):**
  - Upstream ref: `https://github.com/Stellar-Light/stellarlight/issues/1952`; resolving PRs `#1999` (`ba07629f`, merged 2026-11-23T23:12:15Z), `#1992`, `#1962`.
  - Independently re-derived live against Scout `1.9.173` on 2026-11-30T17:00Z–17:18Z by Claude Fable 5.2 and distinct reviewer Codex workhorse `gpt-6.2-sol` (high): `soroban-contract-source-verification-service` carries SCF #44 (USD 73,500 Build, `…-bax`); `GET /api/projects/scf-rounds` serves rounds 1–44 (`893` listed, `887` carried, `0` multi-row, `6` explicitly disclosed `notCarried` with reasons); Peer award attributed to `peer` only (`honey-coin` `scfAwarded: false`); all 729 awarded rows have `scfSourceUrl` and `scfAsOf`; 0 `cap-finding` hits with `sls-116` excluded.
  - Resolution comment posted and read back from GitHub: `https://github.com/Stellar-Light/stellarlight/issues/1952#issuecomment-7286615967`.
  - Retired via `npm run improvements:resolve` (receipt in `improvements/resolved.json`, immutable source commit `392c02765f358d49cf6d27975dace19dce4e73ff`), active file deleted, `improvements/INDEX.md` regenerated, `.agents/TODO.md` `sls-116` bullet deleted.

### Dimafy holds (no GitHub mutations)

- **`stellar/stellar-protocol#2059` (`sd-048`, our PR):** 5/5 green, 0 reviews, no sidebar reviewer requested. Owner decision (2026-11-30): **hold** for now (leave untouched).
- **`stellar/stellar-docs#3170` (`sd-114`):** our 2026-11-27 partial-fix reply stands; Mintlify ranking unchanged. **Hold.**
- **`Stellar-Light/stellarlight#1976` (`sls-123`):** unsolicited 2026-11-29 third-party comment cites nonexistent file; live `/api/partners/match` still returns 503 `unavailable: true`. **Hold.**
- **`stellar/stellar-docs#3146` + PR `#3220` (`sd-108`):** community PR iterating with bot reviews; awaits maintainer placement decision. **Hold.**
- **`stellar/stellar-docs#3149` (`sd-107`) & `#3153` (`sd-110`):** both APPROVED/CLEAN/8-of-8 green, unmerged 6–7 days. **Hold** on public comments.
- **74 remaining active findings:** 66 untouched open issues (stay silent), 7 declined, 1 held `verified` (`cs-006`, no public Paxos repo).

### Watch items (no edit in this PR)

- `Trustless-Work/trustlesswork-skill` HEAD moved to `1aa9d783` on 2026-11-30T14:47Z (expect a `skills-pin: trustless-work` drift issue; `sk-025` and `sk-029` still reproduce at the new HEAD).
- `Usage archive health` is healthy at 2026-11-30T16:29Z after a second 24-hour red window (2026-11-28T17:26Z–2026-11-29T16:26Z); fold into the pending Mac Workers Logs session.

## Outcome

- `sls-116` retired with distinct-model live verification (`gpt-6.2-sol`, high), upstream resolution comment read back (`#issuecomment-7286615967`), `improvements/resolved.json` receipt, `improvements/INDEX.md` regenerated, and `.agents/TODO.md` cleaned.
- No Worker bytes changed; no deploy required.
- Checklist: `improvements:lint -- --live`, `secrets:scan -- --tree`, and full CI gates pass after merging the `main` unblock PR.
