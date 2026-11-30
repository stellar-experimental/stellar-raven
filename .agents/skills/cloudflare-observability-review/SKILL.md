---
name: cloudflare-observability-review
description: Investigate live Cloudflare Workers observability for stellar-raven-codemode. Use when reviewing production MCP request logs, Playground telemetry, traces, Ray IDs, request headers, telemetry query results, eval observability, agent-run forensics, or whether Cloudflare metadata is enough without app-level correlation IDs.
---

# Cloudflare observability review

Answer "what happened in production?" from Workers Logs, platform invocation events, and OTel
spans. State the question first, then run the narrowest query that can answer it: one Ray ID or a
short window before a wide sweep. Stop when the question is answered. In a round, record the query
inputs, Ray IDs, and verdict in the round ledger or `.agents/TODO.md`.

Cloudflare-native request identity is enough for one invocation. Use the app's privacy-safe
`subjectHash` and `clientHash` only to attribute across requests. Do not add a model-forwarded
correlation ID unless production evidence shows this fails for common investigations
([ADR-0004](../../../research/decisions/0004-correlation-id-continuity.md)).

## Safety

- Never print secrets from `.env`, `.dev.vars`, Wrangler, Cloudflare, or MCP responses.
- Use either sanctioned query surface for historical evidence: the Cloudflare API MCP or the `cf`
  CLI (`cf o11y telemetry query`). Both require the `workers-observability` scope (`wrangler` OAuth
  does not carry it); on HTTP `403`, stop and report the block rather than probing alternate scopes
  or credentials. `wrangler tail` is a convenience stream; a miss there is not evidence that logs
  are absent.
- Platform fields that carry IPs, geo, TLS, or client fingerprints may be queried inside a bounded
  investigation to join or separate requests. Report them only when directly relevant, never copy
  them into app logs, and never infer identity from them outside an abuse review with its own
  privacy decision.

## What joins

One invocation:

- The response `cf-ray` header (with its `-<COLO>` suffix stripped to the 16-hex Ray ID) joins the
  platform row (`$metadata.type = "cf-worker-event"`), app rows (`"cf-worker"`), and the **root**
  span (`"span"`) via `$metadata.rayId`. OTel span queries also match the root span on
  `cloudflare.ray_id`.
- Child spans (including `codemode.execute`) do not reliably carry Ray or request keys; join every
  span for an invocation through `$metadata.traceId`, taken from any row of that invocation.
- `$metadata.requestId` is a separate 32-character invocation ID. Once you hold one from any row, it
  joins the same rows as `$metadata.rayId`; a Ray ID never matches it.

A controlled eval or research run: a narrow time window plus a unique non-secret marker in
`clientInfo.name` or the user-agent, grouped by path, method, status, and Ray ID.

Third-party traffic across requests:

- Group by `subjectHash` or `clientHash` from the `mcp_request` summary. Child events join through
  `$metadata.requestId` and do not repeat the hashes.
- `subjectHash` is the 16-hex `hashPrefix(subject)` that playground and artifact events use.
  `clientHash` is a 16-hex HMAC of the OAuth client ID.
- `clientHash = null` means a grant issued before client attribution, or an unset
  `MCP_SERVER_SECRET`, not an anonymous user. Never fill the gap from user-agent or network fields.
- Rotating `MCP_SERVER_SECRET` changes every `clientHash` at once. It also gives each user a new
  subject, so a new `subjectHash`, at the next sign-in; a grant issued before the rotation keeps
  its old subject until it is replaced. Signed Playground cookies stop verifying.
- A wrong named API key falls through to OAuth and appears as `accessMode = "oauth-rejected"`; a
  valid key is `"api-key"`. Never derive identity from rejected credentials.
- `OPTIONS /mcp` preflights emit no `mcp_request` event.
- Rare same-user concurrent tasks can stay ambiguous. Accept that unless evidence shows it matters.

## Live probe

Generate a known request when you need one. Use a named API key from a mode-`0600` file (an
operator creates it with `npm run mcp-key -- create <name> --out <file>`). Do not echo it and do
not load `.env` into the shell:

```sh
RAVEN_KEY_FILE=<path to the credential file>
MARK="raven-live-telemetry-$(date +%s)"
BODY=$(node -e 'const m=process.argv[1]; console.log(JSON.stringify({
  jsonrpc:"2.0", id:0, method:"initialize",
  params:{protocolVersion:"2025-06-18", capabilities:{},
  clientInfo:{name:m, version:"0.0.0"}}
}))' "$MARK")
curl -i -sS https://raven.stellar.org/mcp \
  -H "Authorization: Bearer $(cat "$RAVEN_KEY_FILE")" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  --data "$BODY" |
  awk 'BEGIN{IGNORECASE=1} /^HTTP\//{print} /^cf-ray:/{print} /^content-type:/{print} /^mcp-session-id:/{print}'
```

Wait 30 to 90 seconds for ingestion before you query.

## Query

Run queries through the Cloudflare API MCP (`/workers/observability/telemetry/query`) or the `cf`
CLI (`cf o11y telemetry query --quiet --body '<json>'`, setting `"ignoreSeries": true` when
time-series buckets are unnecessary).

1. Discover fields when needed: Cloudflare API MCP `/workers/observability/telemetry/keys` or
   `cf o11y telemetry keys`.
2. Events for one request by `cf-ray` (platform row, app rows, and root span):

   ```json
   [
     { "key": "$metadata.service", "operation": "eq", "type": "string", "value": "stellar-raven-codemode" },
     { "key": "$metadata.rayId", "operation": "eq", "type": "string", "value": "<ray-without-colo>" }
   ]
   ```
3. All rows and spans for one invocation (take `$metadata.traceId` from any row in step 2; add
   `$metadata.type = "span"` for spans only — `cloudflare.ray_id` matches only the root span):

   ```json
   [
     { "key": "$metadata.service", "operation": "eq", "type": "string", "value": "stellar-raven-codemode" },
     { "key": "$metadata.traceId", "operation": "eq", "type": "string", "value": "<trace-id>" }
   ]
   ```
4. Broader reviews: group counts by `$metadata.type`, `$workers.event.path` (on `cf-worker-event`
   platform rows; `$workers.event.request.path` is populated on `cf-worker` app rows and returns
   zero groups on `cf-worker-event`), `$workers.event.response.status`,
   `$workers.event.request.headers.user-agent`, or `cloudflare.ray_id`.
5. Cross-request OAuth review: filter `evt = "mcp_request"`, group by `subjectHash` or
   `clientHash`, then join the invocation's app, platform, and root-span rows by
   `$metadata.requestId` or `$metadata.rayId`, and pull all child spans by `$metadata.traceId`.

## Measurement traps

Each of these fails silently: the query succeeds and the number looks plausible.

- **Filter `$metadata.type` before counting requests.** Platform invocation rows use
  `$metadata.type = "cf-worker-event"` (carrying `$workers.wallTimeMs`, `$workers.cpuTimeMs`,
  `$workers.outcome`, and request/response metadata); app log rows (`"cf-worker"`) inherit their
  invocation's status, so unfiltered counts inflate totals with log volume.
- **Filter by `evt`, not `source.evt`**, unless the keys endpoint shows `source.*`.
- **New field values lag filter indexing (~20 min).** If a filter returns zero unexpectedly, query
  by service and filter client-side, or join by `$metadata.rayId` / `$metadata.requestId`.
- **The `keys` endpoint ignores event filters and caps its list** (which flattened arrays fill).
  Before a long run, search the keys by name and confirm each key with a 1-hour group-by.
- **Group queries can silently saturate at the group limit (`parameters.limit` or top-level
  `limit`)** and may not return an `atGroupLimit` flag. Compare the returned group count to that
  limit; if equal, narrow the window or split the filter before trusting totals.
- **Wide `view: "events"` queries return a small, unrepresentative slice.** Slice windows wider
  than ~6 hours and sum; never conclude "never happens" from one multi-day query.
- **7-day retention can clip the oldest slice.** Check the returned event/slice bounds and drop any
  clipped leading slice before summing across slices.
- **ABR sampling shifts with window size and traffic volume** (`abr_level` is usually 1 on
  <=12-hour windows and can jump to 10 on busy 24-hour windows). Use equal, narrow windows for
  ratios and always report the observed `abr_level`.
- **`artifact_write` logs `ok: false, skipped: "unavailable"` by design on ownerless executes**
  (`/playground/chat` via `src/demo/tools.ts:461` and API-key `/mcp` via `src/server.ts:81-83`
  omit `context.artifactOwner`, hitting `src/executor/run.ts:597-604`). Filter out
  `skipped = "unavailable"` before treating `ok: false` as a write failure.
- **`truncated` on `search`/`demo-search` is catalog pagination** (`total > hits.length`). Byte
  truncation is `demo-execute.resultTruncated` and the `--- SOURCE BASIS ---` block.
- **`recoveryAdviceDelivered` is a host delivery latch**, not model compliance.
- **`evidenceState` on `demo-step` is per step**; `"none"` on the final answering step is
  structural.
- **`sources` and `errorName` on `execute`/`demo-execute`:** a `timeout` bucket means a call hit
  the 24-second per-call budget, not a missing result. A script throwing a value with no `.message`
  (such as a string or number) logs `ok: true`. Bucket and `errorName` definitions live in
  [`ARCHITECTURE.md`](../../../ARCHITECTURE.md#9-observability); exact status and `attempts` are on
  each `op` event.
- **`sourceBasis`** is emitted only on a successful (`ok: true`) execute when the result is
  truncated or any operation call has a non-`soft-empty` outcome (`ok` or `error`). `calls.first`
  rows also carry `attempts` and `finalStatus`. `canonicalUrlCount` comes from the full result
  before truncation, so zero cannot prove truncation dropped a URL.
- **AI Gateway can replay completions.** The demo gateway caches completions (dashboard-side TTL),
  invisible from the Worker. `demoModelSettings` sends `cf-aig-skip-cache: true`, so demo repeats
  stay independent; any other measured gateway surface needs that header. Compare repeat latency
  and output length before trusting a p50.

## Skill reads

Skill bodies are fetched from their pinned upstream at read time (`ARCHITECTURE.md` §6).

- **`evt = "skill_read"`**: group `ms` by `from` (`memo`, `cache`, `upstream`, `none`) and never average
  across them. Expect near zero for `memo`, tens of milliseconds for `cache`, and tens to hundreds of milliseconds for `upstream` (GitHub raw fetch latency varies over time). For
  availability, filter `outcome = "error"` and group by `id` and `from`. `shape` (`whole`,
  `sections`, `files`, `mixed`) and `id` show what is read. `retrievals` counts pinned files
  fetched. Events carry no body text and no caller identity.
- **`evt = "skill_canary"`**: the hourly cron (`src/skills/canary.ts`) fetches every pinned file
  with caches bypassed. It is the only detector that works with no user traffic. Silence in
  `skill_read` means nobody asked, not that reads work.
  - `ok=false` while `check-mirrors --fetch` is green in CI: the content is fine and our access
    from Cloudflare is broken.
  - No canary events: the cron is not firing. That reads the same as healthy unless you check;
    `refresh.yml` fails on a verdict older than 3 hours for this reason.

## Playground failures

Do not start from a screenshot timestamp; the capture can postdate the failing turn. Search a wide
recent window (about 10 hours, or the stated window) in slices:

- `evt = "demo-execute"` grouped by `ok` and `evidenceOutcome`.
- `evt = "demo-chat"` with `executeFailures > 0`, grouped by `finishReason` and request ID. A chat
  can finish with an answer after failed executes.
- Spans for `codemode.execute`, grouped by `$metadata.message` and `sandbox.ok`, to separate
  model-code failures from sandbox failures.

Then join each failing request by `$metadata.requestId` (when starting from a `codemode.execute`
span, take `$metadata.traceId` first to reach the invocation's app rows, then continue by
`$metadata.requestId`): `demo-search` (limits, hit and omitted counts, top IDs), `demo-execute`
(`ok`, `evidenceOutcome`, `codeChars`, truncation, `ms`), `op` (operation IDs, outcomes, timings),
`demo-chat` (`searchCalls`, `executeCalls`, `executeFailures`, `finishReason`, `budgetExhausted`,
`finalNeededButMissing`), and `demo-chat-start` (`model`, `openAiApiMode`, `reasoningEffort`,
message counts and sizes, `subjectHash`).

Question, code, result, answer, and provider-error text is not logged. Use text the user supplies,
and mark inference from counts and IDs as best-effort.

- `object is not iterable` with `Promise.all({ ... })` is model-authored JavaScript, not a service
  outage.
- `Execution timed out` after successful `op` lines usually means a slow or broad script hit the
  60-second sandbox cap. Check `codeChars`, list limits, and operation timings first.

## Worker exceptions

Join a failing invocation by `$metadata.rayId`, then pull all spans via `$metadata.traceId`
(`cloudflare.ray_id` matches only the root span):

- **Memory-limit exception:** observed as a platform row (`$metadata.type = "cf-worker-event"`)
  with `$workers.outcome = "exception"` (filtering for `exceededMemory` misses this), HTTP `503`,
  and near-zero `$workers.cpuTimeMs`, paired with a `cf-worker` runtime exception record (not an
  `evt` app log) and a span with `$metadata.spanStatus = "error"` naming the memory limit. Those
  rows establish the failure class; the allocating operation is not recoverable from them.

## Field map

- **MCP request summary**: `accessMode` (group by this; Cloudflare redacts fields named `auth`),
  `apiKeyName` (named API keys only), `subjectHash`, `clientHash`, `requestId`, `rayId`, `method`,
  `status`. Rejected events omit identity keys.
- **Auth-flow rejections**: `evt = "auth_reject"` with `status` and `reason`; `src/auth/workos.ts`
  owns the emitters and reason strings. A callback the allowlist refuses logs
  `redirect_refused:<scheme>` with a bounded scheme token. These events omit identity fields.
- **Provider errors**: `evt = "oauth_error"` with `status`, `code`, and the provider's internal
  `category` and `reason` (`src/auth/gate.ts`, the `onError` hook). The reasons never carry request
  text. Watch `grant_audience_unbound`, `token_audience_unbound`,
  `legacy_grant_resource_mismatch` and `resource_not_configured`: the last two answer
  `invalid_target`, which clients do not recover from.
- **App logs**: `evt`, `queryChars`, `requestedLimit`, `effectiveLimit`, `omittedCount`,
  `gatedHits`, `backfillHits`, `hits`, `total`, `truncated`, `top`, `ok`, `evidenceOutcome`,
  `codeChars`, `latestUserChars`, `historyChars`, `historyMessages`, `userMessages`, `model`,
  `openAiApiMode`, `reasoningEffort`. `omittedCount` is `total - hits` for the consulted tiers and,
  like `total`, a floor. A null `effectiveLimit` means validation or a refusal stopped the search.
- **Metadata**: `$metadata.service`, `.rayId`, `.requestId`, `.traceId`, `.type`, `.trigger`,
  `.message`, `.spanStatus`.
- **Platform**: `$workers.outcome`, `$workers.wallTimeMs`, `$workers.cpuTimeMs`,
  `$workers.requestId`, `$workers.event.path` (on `cf-worker-event` platform rows;
  `$workers.event.request.path` appears on `cf-worker` app rows and returns zero groups on
  `cf-worker-event`), `$workers.event.request.method`, `.headers.user-agent`,
  `.headers.mcp-protocol-version`, `.headers.cf-ray`, `$workers.event.response.status` (may be
  absent on a minority of rows). `$workers.event.rayId` returns no groups on platform fetch rows;
  join by `$metadata.rayId` instead.
- **OTel**: `cloudflare.script_name`, `cloudflare.ray_id`, `cloudflare.colo`, `cloudflare.asn`,
  `http.response.status_code`, `url.full`, `user_agent.original`, `traceId`, `spanId`.
- **Privacy-sensitive, already in platform logs**: `cf-connecting-ip`, `x-real-ip`, precise geo,
  TLS, and client-fingerprint metadata.

## Report

End with the query inputs (timeframe, filters, Ray IDs, views), the joined evidence, the gaps
(ingestion delay, missing attribution), any privacy-sensitive fields observed, and one
recommendation: Cloudflare-only is enough, add auth subject or client fields, or change service
code or docs.
