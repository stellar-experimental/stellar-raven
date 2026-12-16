# Upstream audit and refresh — 2026-12-16

## Scope

At `47e45f75` Raven had 49 active records, 276 resolution receipts, three open issues
([678](https://github.com/stellar-experimental/stellar-raven/issues/678),
[679](https://github.com/stellar-experimental/stellar-raven/issues/679),
[680](https://github.com/stellar-experimental/stellar-raven/issues/680)) and no open PR.
This audit checked active claims, historical links and the refresh failure.
The routing decision used offline comparisons only. No billed model eval or judging ran.

## Evidence and decisions

- Compared every receipt's source path and ID at the pinned SHA. Git supplied 253 snapshots.
  GitHub's contents API supplied the other 23 across nine commits. All matched. Checked 532
  distinct issue and PR references across active findings and receipt refs via GitHub GraphQL.
  The only inaccessible reference was the previously documented Soroswap #47. Of those refs,
  33 open threads appeared only in historical receipts. These include old Lumenloop backend
  and Scout issues. An open thread alone does not demonstrate a regression.
- `npm run improvements:probes -- --include-declined` reproduced all nine configured probes.
  `npm run improvements:lint -- --live` verified intake and active GitHub references.
  The three originally linked open Stellar Docs PRs remain open. #2752 and #2763 are drafts.
  #2752 and #2708 have merge conflicts. The issue timelines also surfaced Stellar Docs
  #3234, #3232 and #3220, OpenZeppelin #18 and trionlabs #74. Linked these five pending
  changes to their findings. A contributor fork's draft #31 omits the restore-data fix.
  stellar-protocol #2059 has no requested changes or substantive review since the author's
  follow-up. Leave it for maintainers.
- Gemini 4 Neon high (`gemini-4-neon` via Rex `agy`, requested for independent adjudication)
  checked the Docs corpus and the skills, canonical sources and Workers AI provider in
  separate reviews. The Docs review confirmed the four declined decisions and eleven
  remaining content defects. Raw Discovery calls with pageSize 50 confirmed sd-059,
  sd-112 and sd-114. Updated the BasicPay premise, RPC and ledger paths, restoration scope
  and search evidence. The new contract ID heading is deployed. The primary query still
  misses the page. There is no need for another content PR or duplicate report.
- The sources review confirmed all nine skill findings. Anonymous MCP discovery and public
  tool discovery both omit the legacy passage tool in sk-004. The Paxos wording still
  reproduces without a confirmed public intake repo. cs-008 and wai-001 remain declined.
  The other canonical-source reports remain open except for cs-012.
- A separate Neon high review ran the ten cs-001 controls and independently ran raw
  `DynamicWorkerExecutor` in workerd against 0.5.9. String, plain object, null and undefined
  throws returned `x`, `[object Object]`, `null` and `undefined` error strings with logs.
  Empty string and empty Error throws still omitted the error field, like a successful
  undefined return. Keep Raven's wrapper. Track that narrower defect under cs-013 against
  existing cloudflare/agents #4089 and PR #4092. After owner approval, posted and verified
  [one comment](https://github.com/cloudflare/agents/issues/2897#issuecomment-7777023230)
  linking the original source at `5279f46a`. Retired cs-012 via `npm run improvements:resolve`.
- Public Lumenloop reads on api.lumenloop.com supported the eleven declined dispositions.
  The Q1 Messari and NBU notes remain available (ll-002, ll-039). The RWA tag returns
  issuers missed by the broad query (ll-012). Soroswap similarity and Justin Rice search
  retain limited match metadata (ll-014, ll-017). The historical fork and CCTP searches
  still lack structured dispute or milestone links (ll-016, ll-022). Articles 8084, 8877,
  5416 and 4809 and events 1457 and 1819 support the prior scope decisions for ll-020,
  ll-023, ll-026 and ll-024. Scout still points Blend and Soroswap to provider TVL history
  (sls-039). The single sls-123 POST returned 503 with unavailable true. Keep it excluded.

## Refresh and routing

Run [49735281519](https://github.com/stellar-experimental/stellar-raven/actions/runs/49735281519)
timed out after 30 seconds. Only Lumenloop was outstanding. The exact GET is unknown.
Retry the individual timed-out GET once with a fresh deadline, including body reads. The
independent Neon high drift review recommended labeling terminal failures, separating HTTP
errors from timeouts and covering the same unlabelled stellar.org page read. Applied all three.
`node scripts/refresh-inventory.mjs` completed and a repeat preserved every snapshot.
`node scripts/diff-inventory.mjs` found no Lumenloop surface, text or deep schema changes.
Only the changelog cursor, count and timestamp moved. The catalog and spec rebuilds preserved
the exposed operations. `npm run docs:anchors:build` captured Nido and Cosmos Pay Wallet.

`./ecosystem-skills/update.sh` changed nine files in six skills. Independent Neon review
checked the source and served changes. All 24 files passed `node scripts/check-mirrors.mjs --fetch`.
`node scripts/check-skills-drift.mjs --json` found zero remaining drift.
`node scripts/check-pin-review.mjs --base origin/main` accepted `sel:d6e293a216de`.

The initial `npm run eval:routing -- --gate` failed only on the manifest digest. The independent
review found identical entries after removing transport metadata. Compared the five complete
result arrays from the old manifest (15:48:38 UTC) and refreshed manifest (15:48:19 UTC)
without displaying case rows. All 338 legacy, 12 skills, 30 holdout, 122 extended and
12 protocol history rows matched. Updated the manifest fingerprint and evidence in
`eval/gates.json` with all thresholds and accepted totals unchanged.

## Outcome

At 15:54 UTC, `npm run typecheck`, `npm test` (4,193 passed), `npm run build`,
`npm run test:smoke` (185 passed), `npm run docs:lint`, `npm run secrets:scan -- --tree`,
`npm run eval:routing -- --gate`, `npm run eval:selftest`,
`npm run eval:qa:lint -- --stale --enforce-floors` (zero errors, 99 warnings) and
`npm run eval:qa:register -- --check` passed. Updating semver to 7.8.6 cleared `npm audit`.
The improvements filer test now selects an unchanged record because an edited file has no
matching immutable link until committed.

`npm run improvements:index` regenerated 49 rows. The 30 reported, 18 declined and one
verified finding include the cs-013 successor. The cs-012 receipt brings the archive to 277.
The pin review and gate evidence refer to this ledger.

Final independent review by Gemini 4 Neon high covered `47e45f75..d8ed71e4` after archival.
[CI](https://github.com/stellar-experimental/stellar-raven/actions/runs/49839835743) and the
49-record live intake check passed. Rechecked sd-081 against the deployed Markdown and corrected
the line references. Kept the network cause code in refresh errors while excluding cause messages.

### Production follow-up for #678

PR #681 merged as `6a42c697`. After `npm run deploy`, the live MCP served the new testing
skill at `5ced167888cc` and the Nido fragment. Cosmos Pay Wallet still returned a page URL.
Discovery sends a Markdown link for that heading. The rendered index stores its visible text.

At 16:06 UTC a read-only comparison fetched Markdown and HTML for 106 indexed paths
under `/docs/tools/` or containing `/quantum-readiness/`. Of these, 68 had candidate lines.
For each H2 through H6 Markdown candidate, compare the old lookup with a fallback to the visible label of one whole HTTP(S)
link. Check the returned ID against `extractPageAnchors` on fresh HTML. Replaying the 1,280
candidates through `sectionAnchor` confirmed 612 existing matches preserved and 53 additional
matches on 16 pages. All 665 IDs matched unique rendered headings. No new upstream requests
are needed at runtime. The page still wins over an uncertain fragment.

`npm run typecheck`, `npm test` (4,195 passed), `npm run build`, `npm run test:smoke`
(185 passed) and `npm run eval:routing -- --gate` passed on the linked-heading change.
Independent Gemini 4 Neon high review confirmed the gains, literal precedence and ambiguity
checks. Added explicit prototype-key and inline-code tests. Unrecognized markup continues
to use the page URL. The fallback does not follow the Markdown destination.
