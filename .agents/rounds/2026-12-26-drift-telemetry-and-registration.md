# Drift, 14-day telemetry and registration limits — 2026-12-26

## Scope
The owner asked the lead to finish the work that is due in `.agents/TODO.md` and the task list, and
to handle open pull requests, issues and closed upstream findings on the way. In scope: issues
`#730`–`#732`, the Dec 26 telemetry read, the hourly `usage-health` failures since 2026-12-25, and
an upstream-findings follow-up. No paid or model-calling eval ran. Production counts stay in
owner-controlled private storage and are not in this file.

## Lanes

| Lane | Model / Effort | Scope | Status |
|---|---|---|---|
| Author and lead | Claude Opus 5.6 (`claude-opus-5-6`) | Drift, auth fix, telemetry, records | Complete |
| Improvements | Claude subagent (isolated worktree) | Live rechecks of filed findings | Complete |
| TODO audit | Claude subagent (read-only) | Which triggers fired | Complete; see "Process notes" |
| Independent review | Codex Sol (`gpt-6.2-sol`, high) | Auth, drift and improvements diffs | See each entry |

## Ledger

### Telemetry: Dec 12–25 is 14 complete days (PASS)

- The three private snapshots cover 2026-12-12T00:00Z to 2026-12-26T00:00Z as 6 + 4 + 4 days. Each
  one starts at the millisecond the previous one ends, so there is no gap and no overlap.
- All 16 measures are present in each snapshot at `abr_level` 1 (unsampled). The two later windows
  also add up exactly across a midpoint split. No `codemodeHelpers` counter is missing on any
  `execute` or `demo-execute` event.
- Traffic mix: unusual sign-in traffic on Dec 25 sent no `/mcp` request, so it does not affect the
  `execute`, `search` or artifact figures. The details are in the private record.
- **Artifact lifetime:** no observed artifact hit was a day old, so a one-day lifetime would have lost
  none of them. This cannot show demand for expired artifacts, which look like any other miss.
- **`codemode.spec()`:** near-zero use, and none in the Playground. This meets the "near-zero organic
  use" condition for retiring it.
- **Full-catalog reads:** as rare as `spec()`, and none in the Playground, so the Playground
  preamble needs no steering. Closed with no change.
- **Public `search` maximum:** the share of public `search` calls that ask for more than 20 results is
  under item 3.1's 5% line, in total and on each Worker version. `codemode.search` is over it. The
  per-client clause cannot be read, because `search` log rows carry no client. The decision stays
  open.
- **`/token` `400`s by client:** the server rejects stale credentials correctly; no change. The read
  gives no reliable answer on two claude.ai accounts refreshing side by side.

### `usage-health` failures since 2026-12-25 (diagnosed)

- The failed invocations were all sign-in requests, and none of them was an `/mcp` call. The cause is
  known and recorded privately. `fix/authorize-form-and-register-limit` changes two things: a consent
  form that does not parse gets a 400 instead of an uncaught exception, and client registration has
  a per-address limit.
- The alert reads a trailing 24-hour window. No invocation has failed since 2026-12-26T00:00Z, so it
  clears by itself.

### Live drift (`#730`, `#731`) and the refresh crash (`#732`)

- `inventory/lumenloop.json`: `surface` is clean; `text` and `deep` show three operations.
  `knowledge_search` and `knowledge_get` rows gain `sourcePost` and `sourceGithub`, `date` now means
  the day the note was first made, and `newest` sorts by `happenedOn`, else `date`. `projects_get`
  changes in text only.
- `stellar-dev`: `19f29c34d61f` -> `d6062d6b9c15`, eight files. The review record is in
  [`PIN-REVIEW.md`](../../ecosystem-skills/PIN-REVIEW.md).
- **Event dates.** Because `date` no longer dates the event, the `knowledge_search` card caveat and
  reference note now point to `happenedOn`. Two versions in the scored description were measured and
  rejected: each moved rows and lost one card hit. The caveat and reference note are not scored, and
  every routing lane is identical to the accepted trace (0 changed rows of 514).
- **`#732`:** the refresh job requests every pinned file at once and retried without a delay, so
  all retries met the same GitHub 503. Retries now back off with jitter and also cover 429.

### Upstream findings

- `sd-061` is fixed upstream and live. The owner approved the resolution comment, and the finding is
  retired. `cs-014` is fixed on upstream `main` but not in the published
  package (0.5.11 still fails). Every other filed finding that has a probe still reproduces.
- Not rechecked: `sd-059`, `sd-112` and `sd-114` on the raw Discovery API, and the `ll-*` and
  `wai-001` findings beyond their GitHub or npm state.

### Horizon protocol-ceiling monitor (PASS)

- 2026-12-26: value 30, code scan of `21c946c`, `generatedAt` `2026-12-26T13:24:57.076Z`,
  `answerSource` `stellarlight-code-scan`.

### Deploy

- `#733`, `#735` and `#734` merged as `6708024c`, `48414aa9` and `9811a880`. `test` and `secrets` passed on
  `9811a880`. The owner approved the deploy. Worker version `e0b8005a`, 2026-12-26.
- Live checks after the deploy: `/`, `/docs`, `/health` and `/health/skills` return 200, and `/mcp`
  without a token returns the 401 challenge. The new `knowledge_search` caveat and reference note
  are served.
- The registration limit was tested with invalid registrations, which store nothing. It refused most
  of a sustained burst, on one connection and across many. It counts loosely and takes some seconds to
  take effect, so it reduces a flood and is not an exact cap.
- Not checked live: the 400 for a consent form that does not parse, because reaching that code
  needs a registered client. Unit tests cover it.

### Owner decisions

After the round the owner answered three questions. For the second and third they asked the lead to
act only if confident, not to harm legitimate use, and to consult Fable and Astra if useful. Claude Fable
(read-only agent) and Codex Astra (`gpt-6.2-astra`, high) answered one neutral brief separately. They
disagreed on both.

- **Client registrations from Dec 25:** leave them. They expire by themselves.
- **Artifact lifetime:** keep 7 days. Astra advised keeping it; Fable advised one day. The evidence is one
  holiday fortnight, and it cannot show whether people return to a conversation after a weekend.
  Seven days is also the published figure. The benefit of a shorter lifetime is small, so the lead was
  not confident enough to change it.
- **`codemode.spec()`:** retire it with the next model-facing edit. Fable advised retiring it; Astra
  advised keeping it for upstream route lookups. A live comparison settled it: `codemode.catalog()`
  returns all 53 operations, each with an input schema and an output schema (long ones shortened), and
  no parameter is missing. The spec's three other entries are skill lookups, which
  `codemode.skill.read` and `codemode.search` cover. What is lost is offline lookup of upstream
  routes, which sandboxed code cannot call. Promoting the helper was not chosen. ADR-0001 tested
  spec search only as the top-level tool, where 9 of 60 runs used up the turn limit; nobody has
  measured promoting the helper inside `execute`.

## Process notes

- The TODO audit lane read `eval/qa/cases.json` with a script and printed eight case ids with their
  `reverifyBy` dates. It printed no question or answer text. That breaks the protected-text rule; the
  brief did not name the allowed search form.
