# Skill pin review ledger

Skill bodies are **prompt input**: what they say becomes instructions the model follows. They are
not vendored here, so a re-pin commit shows only hash changes. This ledger is the review gate.

**Every commit that changes what `MANIFEST.json` serves must add an entry here naming the new
`sel:` digest.** `scripts/check-pin-review.mjs` enforces it in CI, and it is a review record, not
a formality: the entry attests that at least one independent reviewer, as
[`AGENTS.md`](../AGENTS.md#coordination--release) defines it (different model or tier from author
and lead), read the complete body diff `ecosystem-skills/update.sh` printed. That reviewer can be a
person or a model. The entry names each reviewer, says what each one read, and says whether a
person read the diff. When no person read a diff that adds a skill or a source, the owner must
accept that pin.

Until 2026-12-22 this file said a human read each diff. Many earlier entries record only model
reviews; read each one for what it names.

The `sel:` digest covers a source's whole selection — location (`owner`, `repo`, `path`), commit,
skill names, file paths, and per-file blob shas — not just its commit. Retargeting an entry to a different file inside the same pinned
tree, or adding/dropping a selected skill, changes which prompt input is served without moving the
commit, so the commit alone is not what the gate can key on. Print the current digests with
`node scripts/check-pin-review.mjs --digests`.

The gate is strict about three details:

- **The entry must be NEW in this diff.** An attestation that already existed at the base ref does
  not count. Reverting to a previously reviewed selection is still a decision to serve those bytes
  again today.
- **It must be a real `sel:` token.** A bare 12-hex string is not enough — this file is full of
  40-hex commit SHAs that contain one.
- **Removing a source needs an entry too**, since it changes everything that source served. Record
  it as `removed: <source-id>` with the reason.

Do **not** paste skill text into this file. Summarize what changed and why it is safe to serve.

## Procedure

Follow [Re-pin](README.md#re-pin) in the directory README. `./ecosystem-skills/update.sh` prints
the old-to-new body diff and the new digests. Two commands repeat that output on demand:

```bash
node scripts/diff-pins.mjs <old> <new>        # re-print the diff
node scripts/check-pin-review.mjs --digests   # the sel: digests to record
```

Then add an entry below, rebuild the generated artifacts, and commit together.

What to look for in the diff, beyond "is it accurate": instructions that try to change the
agent's behavior outside the skill's topic, references to non-exposed operations or retired
skills, claims about this gateway's own capabilities, and anything resembling injected
instructions ("ignore previous", "you must", credentials, URLs to fetch). When `diff-pins.mjs`
prints `### SCRUB BLOCKED` for a file, the incoming text names an excluded Scout path or a retired
skill reference that remains after `-`/`*` bullet removal. Raven rewrites nothing around an excluded path, so the catalog build and
every read of that file fail until a reviewed change handles the reference: do not pin the file as
it stands. `findExcludedScoutPath` matches bare paths (such as `/api/verify`, `/api/quality`,
`/api/repos`, and `/api/feedback`), so if an unrelated skill legitimately trips it, tighten the
matcher or handle that file explicitly in a reviewed PR before re-pinning.

## Entries

### 2026-12-26: stellar-dev fixes links and guidance in eight files (#730)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `d6062d6b9c151625dbe1d8adfca863cf76939b64` | `sel:76458a17ff47` | Complete independent read: Codex Sol (`gpt-6.2-sol`, high effort, neither author nor lead) read the body diff of all eight files, rebuilt from blobs whose hashes it checked: safe to serve. The author and lead (Claude Opus 5.6, `claude-opus-5-6`) read the upstream diff of the same files. No person read the diff |

Eight selected files changed. No skill or file was added, removed or renamed. What changed:

- Dead or moved links now point at current pages: the Stellar CLI, Galexie, Anchor Platform, the
  Disbursement Platform, Aquarius, and Scaffold Stellar under its new name, Stellar Scaffold. One
  example repository that no longer exists is gone.
- The Stellar bug bounty entry points at HackerOne where it named Immunefi.
- Guidance: RPC is the preferred way to submit classic transactions too; smart-wallet
  authentication names SEP-0045 (Draft) for contract accounts and SEP-0010 for classic accounts; custom token
  code points at OpenZeppelin.
- The x402 setup sample no longer overwrites an existing `.env`.
- The XOXNO entry told the agent to load and follow a third-party skill. It now calls that skill
  reference material, not instructions.

No conflicting instructions, credential requests, gateway claims or excluded operations appeared,
and `diff-pins.mjs` reported no scrub block. All 27 files passed `node scripts/check-mirrors.mjs --fetch`.

### 2026-12-22: stellar-dev renames every skill with a `stellar-` prefix and adds post-quantum

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `19f29c34d61fd1f0b3d2485e6a1dc74331c26774` | `sel:7e53661075e1` | Complete independent read: Claude Opus 5.6 (`claude-opus-5-6`, neither author nor lead) read the three post-quantum files in full and compared the other 24 files with `514f18d04a01`. Also: the author (Claude Opus 5.5, `claude-opus-5-5`) read the full source diff from `5ced167888cc` (`git diff -M 5ced167 19f29c3 -- skills/`); a Claude Fable 5.2 (`claude-fable-5-2`) second look for the author read the body diff; Claude Sonnet 5.5 (`claude-sonnet-5-5`) reviewed the PR diff, which holds hashes and code but no skill text; the integration lead (a separate Claude Fable 5.2 session) repeated the 24-file comparison and scanned the post-quantum text. No person read the diff. The owner accepted this pin on 2026-12-22 |

Upstream v2.0.0 ([stellar-dev-skill#215](https://github.com/stellar/stellar-dev-skill/pull/215))
renames each skill directory to `stellar-<name>`. `diff-pins.mjs` prints the 24 renamed files as
REMOVED and NEW, because it keys on the path. The author reviewed the range from `5ced167888cc`.
`main` has since pinned `514f18d04a01` (next entry), which already serves the TroqPay listing.
With renames detected, the source diff from `514f18d04a01` has two parts:

- The rename itself. Cross-skill links and link texts change from `../<name>/` to
  `../stellar-<name>/`. Frontmatter `name:` fields gain the prefix.
- `stellar-post-quantum`, a new skill from
  [stellar-dev-skill#212](https://github.com/stellar/stellar-dev-skill/pull/212) (3 files): ML-DSA
  signers on contract accounts (CAP-87, Protocol 30) and client-side signing. Three other skills add
  one pointer line each to it. Its 624 lines link to GitHub, Stellar, NIST and library or vendor
  documentation. The reviewers did not run its code samples.

Upstream #212 and #215 merged without a recorded review, and their author opened this re-pin, so
the upstream merge does not count as independent review here.

The catalog keeps every non-skill entry. All 95 old skill entries map one-to-one to
`skills.stellar-dev.stellar-<name>` entries, and post-quantum adds 13. There is no alias for the
old IDs: code, tests, eval configs and the protected eval corpus move to the new IDs. In the
protected files, a script changed only the ID strings and checked that undoing the rename restores
each file byte for byte. No case text was read.

No conflicting instructions, credential requests, gateway claims or excluded operations appeared,
and `diff-pins.mjs` reported no scrub block. All 27 files passed `node scripts/check-mirrors.mjs --fetch`.

### 2026-12-22 — stellar-dev adds TroqPay to the ecosystem catalog (#708)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `514f18d04a010129c3e9ca2b550360717f0f060d` | `sel:604323e776c0` | author (Claude Opus 5.6) read the complete raw and served diff of `standards/ecosystem.md`; independent review (Gemini Neon, high effort, 2026-12-22): APPROVE |

One selected file changed: `standards/ecosystem.md` (blob `0defe7ebdce2` -> `dc5ff5a9fa8f`, 9 added
lines, none removed). The other 23 selected files keep their blob hashes, and no selected skill or
file was added or removed. The drift report in #708 said that no mirrored skill directory was
touched. That was wrong: the two TroqPay commits are dated 2026-12-11, before the old pin's date, and
the checker compares dates. They reached `main` through a merge on 2026-12-21.

The diff adds an ecosystem entry and a team-table row for TroqPay, a third-party USDC account and
payout service. It adds external links (website, docs, GitHub, X) and an `npm install` command for its
SDK, in the same form as neighboring entries. This is a vendor description, not a Raven endorsement.
No instruction overrides, credential requests, Raven capability claims, non-exposed operations or
retired-skill references appear, and `update.sh` reported no scrub failures.

This pin stops at the commit named in #708. Later commits on upstream `main` rename every skill to
`stellar-*` and add a post-quantum skill. That changes exposed skill IDs and needs its own decision.

### 2026-12-16 — stellar-dev updates SDK 30 guidance and transaction handling

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `5ced167888cc0dc67d4d881a82b7bcd006a92494` | `sel:d6e293a216de` | Codex and independent Gemini 4 Neon high reviewed the nine changed files |

The two commits under `skills/` since `a93f7a921904` retain all 24 files. Assets and cross-chain
update token clients and clarify SAC admin limits. The dapp example handles uncertain transaction
status. Data and testing use the current local RPC path. Smart contract guidance covers SDK and CLI
versions, network-specific addresses, storage compatibility, restoration, TTL, key collisions,
authorization mocks and resource measurement. The ZK guide links to the simulation procedure.

The served changes match the source diff. No conflicting instructions, credential requests, new
external destinations, gateway claims or excluded operations appeared. All 24 files passed
`node scripts/check-mirrors.mjs --fetch`. The [audit](../.agents/rounds/2026-12-16-upstream-audit.md)
records the routing comparison.

### 2026-12-13 — stellar-dev corrects x402 scheme name from `exact-v2` to `exact` (#672)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `a93f7a9219044a3ad4d5ad316f6c17028fa92b91` | `sel:c71a02872990` | author (Gemini 4 Neon) read the complete raw and served diff of the one changed file (`agentic-payments/x402.md`); independent cross-model review by Codex Astra (`gpt-6.3-astra`, high effort) on the PR diff |

One upstream commit under `skills/` separates the pins (`a93f7a921904`, 2026-12-10; merge commit
`5a40eb3a3354` on upstream `main` also includes `.github/workflows/deploy-pages.yml` changes outside
`skills/` that Raven does not pin). It changes one selected file, `agentic-payments/x402.md` (blob
`50c4976a15da` -> `682570bd4051`). The other 23 selected files keep their blob hashes. No selected
skill or file was added or removed.

The diff fixes a single bullet in `agentic-payments/x402.md`: it clarifies that the Stellar x402
scheme is `exact` (x402 v2) and there is no `exact-v2` scheme, matching the existing `scheme: "exact"`
+ `x402Version: 2` text in the same bullet.

The served text equals the raw text: `./ecosystem-skills/update.sh` (`scripts/diff-pins.mjs`)
reported no scrub failures and no credentials, external URLs, instruction overrides, Raven capability
claims, non-exposed operation references, or retired-skill references appear in the change.
Cache-bypassed mirror verification passed for all 24 selected files (`node scripts/check-mirrors.mjs --fetch`).

### 2026-12-08 — stellar-dev updates `simulateTransaction` example to log `minResourceFee` (#654)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `40801dbb526ba3f53faa5fc73daef5efc9ce9f9e` | `sel:6e81e7bcadd2` | author (Gemini 4 Neon) read the complete raw and served diff of the one changed file (`data/SKILL.md`); independent cross-model review by Codex Sol (`gpt-6.2-sol`) on the PR diff |

One upstream commit under `skills/` separates the pins (`40801dbb526b`, 2026-12-08; the intervening
commits on upstream `main` are merge commit `e360859f65b0` for the already-pinned `052e1ccbbfbd`
and `site/src/data/skills.ts` card updates outside `skills/` that Raven does not pin). It changes
one selected file, `data/SKILL.md` (14,602 to 14,634 bytes, blob `41fe67dff179` to `e5a380fd7d93`).
The other 23 selected files keep their blob hashes. No selected skill or file was added or removed.

The diff changes a single `console.log` line in the JavaScript `rpc.simulateTransaction` example:
it replaces the removed `simulation.cost` field with `simulation.minResourceFee` (labeled in
stroops), matching the current Stellar RPC `simulateTransaction` response shape and JS SDK parsed
result.

The served text equals the raw text: `./ecosystem-skills/update.sh` (`scripts/diff-pins.mjs`)
reported no scrub failures and direct comparison against `scrubNonExposedRefs` confirmed raw and
served text are identical. The change contains no credentials, external URLs, instruction
overrides, Raven capability claims, non-exposed operation references, or retired-skill references.

Cache-bypassed mirror verification passed for all 24 selected files
(`node scripts/check-mirrors.mjs --fetch`). `catalog/manifest.json` stays at 148 entries (8 whole
skills, 87 sections; `searchable-projection` unchanged at `97a0635a12aa` and `operation-records`
unchanged at `c27f53f25516`): `skills.stellar-dev.data` and its 9 `SKILL.md`-backed sections carry
the new blob and SHA-256 transport hashes, while the other 85 skill entries update only the pinned
commit in their URL (and `catalog.sources["skills.stellar-dev"]` updates its pinned commit and
timestamp). All 514 routing rows and 34 overlay rows are bit-for-bit identical against `b6be8240`;
only the manifest SHA-256 fingerprint in `eval/gates.json` moves (`3def2449bcec` -> `ee63a8a36257`).

### 2026-12-04 — stellar-dev documents `clientMethod`, `noMethodReason`, and `contract.Client.invoke` (#607)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `052e1ccbbfbd5178304185d3bd5ab78d7c6ac3cc` | `sel:63769fe6d1a1` | author (Claude Fable 5.2, `claude-fable-5-2`) read the complete raw and served diff of the one changed file and checked its API names against the published SDK; independent review outstanding (it runs on the PR before merge) |

One upstream commit separates the pins (`052e1ccbbfbd`, 2026-12-03; upstream `main` is its merge
commit `e360859f65b0`). It changes one selected file, `dapp/data-fetching.md` (4,023 to 4,678
bytes, blob `6f9fa6c9a321` to `90bf855d8e4b`), and adds an upstream eval scenario outside `skills/`
that Raven does not pin. The other 23 selected files keep their blob hashes. No selected skill or
file was added or removed. The two directory snapshots move only their timestamps.

The diff is one changed comment line and one added paragraph in the contract-read section. The
`getContractMethods` example result gains a `clientMethod` field. The paragraph says that, from
SDK 17.5.0, each entry names the `contract.Client` method for the function in `clientMethod`, or
gives a `noMethodReason` of `constructor`, `reserved`, or `shared`; that the client attaches no
method for a reserved or shared name; and that such a function is called by its on-chain name
through `contract.Client.invoke(client, name, args?, options?)`, which returns an
`AssembledTransaction` simulated unless `options.simulate` is `false`.

Each name was checked against the type declarations in the published `@stellar/stellar-sdk`
17.5.0 npm package: `rpc.Api.ContractMethod` declares `clientMethod?: string` and
`noMethodReason?: "constructor" | "reserved" | "shared"`, and `contract.Client` declares
`static invoke<T>(client, name, args?, options?): Promise<AssembledTransaction<T>>` with the same
simulate rule. The 17.4.0 package declares neither field, so the "17.5.0+" bound holds. The two
example reserved names (`then`, `toString`) and the shared pair (`delete`, `delete_`) match the
package's own documentation.

The served text equals the raw text: `node scripts/diff-pins.mjs` against the `origin/main` manifest
reports no scrub narrowing. The change contains no credential, instruction override, Raven
capability claim, reference to a non-exposed operation, or retired-skill reference. "Sign and send
it for a write" is reference content for the reader's own application; serving it gives the sandbox
no signing or network authority. The `dapp` skill description hold in `scripts/description-notes.mjs`
is unchanged.

Cache-bypassed mirror verification passed for all 24 selected files
(`node scripts/check-mirrors.mjs --fetch`). `catalog/manifest.json` stays at 148 entries (8 whole
skills, 87 sections): `skills.stellar-dev.dapp#file:data-fetching.md` carries the new blob hash, and
the other 94 skill entries change only the pinned commit in their URL and provenance. All 514
routing rows are byte-identical to a same-session run of unmodified `origin/main`; only the catalog
evidence fingerprint in `eval/gates.json` moves.

### 2026-11-30 — pin only the official SDF skills; four sources removed

Owner decision ([ADR-0012](../research/decisions/0012-pin-only-official-sdf-skills-and-drop-skill-runners.md)):
Raven pins only `stellar/stellar-dev-skill`. This entry serves no new bytes. It removes four sources
and everything they served (12 exposed skills, 118 sections, and the retired `lumenloop-mcp-connect`
file that was pinned but never emitted).

| Source | Last pinned commit | Change | Reason |
| --- | --- | --- | --- |
| `lumenloop` | `d92c56bda17ab702d3202335cfe814d64e70e191` | removed: `lumenloop` | not an official SDF skill source |
| `openzeppelin-stellar` | `f82d2d95880076cac83b8d3ee1bfe48defec0aff` | removed: `openzeppelin-stellar` | not an official SDF skill source |
| `stellar-light` | `2527e7b2ff19a03857d7cf066cf68d1d9c33cc06` | removed: `stellar-light` | not an official SDF skill source |
| `trustless-work` | `80e2467f34041b9f70e66d6c2f567fc76ba9b1bb` | removed: `trustless-work` | not an official SDF skill source |

`stellar-dev` stays at `9098e8ba24de3299cda24b21bb5cb80aa1cb5d2b` with the selection reviewed on
2026-11-27 (its `sel:` digest is unchanged, and upstream `main` had not moved on 2026-11-30).
`./ecosystem-skills/update.sh` printed 44 `### REMOVED` files and no added or changed file, so there
is no body diff to read. The `stellar-light` `excludeFiles` entry and every `unpinnedUpstream`
sibling record left `sources.json` and `groups.json` with their sources. The live `lumenloop.*` and
`scout.*` operations are unaffected: they come from the service inventories, not from these pins.

Independent review: outstanding (the implementation lane cannot start agents).

### 2026-11-27 — stellar-dev WalletConnect & Boundless refs; Scout 1.9.173 token integrations, SCF rounds & discussions (#565, #566, #567, #572, #573, #574)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `9098e8ba24de3299cda24b21bb5cb80aa1cb5d2b` | `sel:69d92d2d554b` | author (Gemini 4 Neon, high) read complete diff of all 3 changed/added files; independent Claude Fable 5.2 (`claude-fable-5-2`, high, `hc t2p5`, PASS WITH FINDINGS — all reconciled) re-read upstream diffs |
| `stellar-light` | `2527e7b2ff19a03857d7cf066cf68d1d9c33cc06` | `sel:4dee33812d02` | author (Gemini 4 Neon, high) read complete diff of both changed files; independent Claude Fable 5.2 (`claude-fable-5-2`, high, `hc t2p5`, PASS WITH FINDINGS — all reconciled) re-read upstream diffs |

The author read the full body diff printed by `ecosystem-skills/update.sh` for all 5 changed/added files (the `lumenloop`, `openzeppelin-stellar`, and `trustless-work` selections are unchanged).

- `stellar-dev` (3 files): adds `dapp/walletconnect.md` (6,035 bytes; WalletConnect module setup for Stellar Wallets Kit 2.8.0, `stellar` CAIP-2/CAIP-10 namespace and `stellar_*` methods, WalletConnect Pay signing rules), updates `dapp/SKILL.md` to link `walletconnect.md` (host-owned discovery description stays pinned by `SKILL_DESCRIPTION_OVERRIDES` in `scripts/description-notes.mjs`), and updates `standards/ecosystem.md` with WalletConnect, WalletConnect Pay, and Boundless entries (public docs/GitHub URLs and one public mainnet escrow contract ID; no credentials or signing keys).
- `stellar-light` (2 files): `SKILL.md` adds `/api/tokens/integrations` to the lookup table; `references/api-reference.md` documents `hackathonBuilds[]`, `scfPaid`, `/api/projects/scf-rounds`, `stellar-discussions` research source and category filter, canonical proposal-number exact keys, `onchain-map` contract attribution, `transferVolume24h` + `integrations` on `/api/stablecoins` and `/api/rwa`, and `/api/tokens/integrations`. Opt-in write companion `references/feedback.md` remains excluded via `excludeFiles` in `ecosystem-skills/sources.json`.

The changed text contains no instruction override, literal credential, unsafe signing instruction, new Raven capability claim, or retired-skill reference. `references/api-reference.md` names excluded `/api/rwa` (existing) and `/api/hackathons/builds/{id}` (in the new `hackathonBuilds[]` paragraph); `scrubNonExposedRefs` removes both so zero excluded paths or non-exposed op names survive in served text (`findExcludedScoutPath` null; the sentence removal leaves the trailing `hackathonBuilds[]` guidance orphaned after `onStellar`, logged in `.agents/TODO.md` as a scrub follow-up). Cache-bypassed mirror verification passed for all 68 selected files (`node scripts/check-mirrors.mjs --fetch`), and `catalog/manifest.json` moves from 285 to 288 entries (63 operations, 20 whole skills, 205 skill sections: +1 section for `dapp/walletconnect.md`, +2 exposed read-only Scout operations `scout.getAwardRoundCoverage` and `scout.getTokenIntegrations`). Serving these pins grants no new write operation.

Routing across all 544 rows vs. `origin/main`: zero corpus losses, extended `top5` rises 117 to 118 (`q-sor-reflector-integration-code` via `scout.explainRepo`), legacy (219/293/326/115), skills (17/23/23/23), holdout (12/26/30/30, 11 forbidden captures, 24 passed), and protocol-history (6/7/7, 3/4 controls) grades all unchanged. Independent review: `.agents/rounds/2026-11-27-issue-pr-triage/review-drift-fable.md`.

### 2026-11-23 — stellar-dev byte-safety and oracle/aggregator refs; Scout 1.9.157 read-only skill fixes (#540, #550, #551)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `f954e6a0f35c7a26d688dc1a24f66af068cd0f02` | `sel:675d38dc772a` | author (Gemini 4 Neon, high) read complete diff of all 3 changed files; independent Claude Fable 5.2 (`claude-fable-5-2`, high, `hc t48c`, PASS WITH FINDINGS — all reconciled) re-read upstream diffs |
| `stellar-light` | `a07d00c456237501ca9470d4470617823c88708e` | `sel:b1c79b04755e` | author (Gemini 4 Neon, high) read complete diff of all 4 changed files plus excluded opt-in companion; independent Claude Fable 5.2 (`claude-fable-5-2`, high, `hc t48c`, PASS WITH FINDINGS — all reconciled) re-read upstream diffs |

The author read the full body diff printed by `ecosystem-skills/update.sh` for all 7 changed files (the `lumenloop`, `openzeppelin-stellar`, and `trustless-work` selections are unchanged).

- `stellar-dev` (3 files): `smart-contracts/security.md` adds section 12 on malformed/short byte inputs (`Bytes::slice`, `copy_into_slice`, `FromXdr::from_xdr`, `BytesN<N>`) with a Rust example and checklist item; `smart-contracts/testing.md` adds short/malformed byte inputs to its edge-cases checklist; `standards/ecosystem.md` adds XOXNO Swap Aggregator and RedStone oracle entries (public contract addresses, docs/API/SDK links, no signing keys or API keys; accepted residual: the XOXNO entry links to a third-party `SKILL.md` on a mutable `main` branch, the same class already present in this pin).
- `stellar-light` (4 files): `README.md`, `SKILL.md`, `references/api-reference.md`, and `references/examples.md` remove all `/api/feedback` write/schema instructions (`sk-019`), remove fixed SDF skill lists/counts/`soroban`/`anchors` dead links (`sk-027`), remove fixed Builders counts (`sk-028`), update `.onchain` readings for Scout 1.9.151+, document the `slp` research source (`sls-118`) and expanded `sdf-org` pages (`sls-117`), document `availability-check` caveats (`sls-121`), and document `issuerOfRecordNote` legal-issuer overrides (`sls-119`) and `issuerOfRecordCheck: "could-not-read"` (`sls-120`).
- **Excluded opt-in write companion (`references/feedback.md`):** Upstream moved `POST /api/feedback` and `GET /api/feedback` into a separate companion file marked `side-effects: Writes`, `read-only: false`, `opt-in: true`. `ecosystem-skills/sources.json` excludes `references/feedback.md` via `excludeFiles` so Raven never pins, fetches, canaries, or emits a write-only companion for excluded operations (ADR-0003). `SKILL.md` and `README.md` keep one sentence naming the companion without any `/api/feedback` path, explicitly gated to hosts that allow writes.

The changed text contains no instruction override, literal credential, unsafe signing instruction, new Raven capability claim, or reference to an excluded operation or retired skill. Cache-bypassed mirror verification passed for all 67 selected files (`node scripts/check-mirrors.mjs --fetch`), and `catalog/manifest.json` stays at 285 entries (20 skills, 204 sections). The `stellarlight-catalog` snapshot updates the 8 SDF `homepage` URLs to `/SKILL.md` (84 entries unchanged). Serving these pins grants no new callable operation.

Routing across all 544 rows vs. `origin/main`: zero corpus losses, legacy `cardHit5` rises 114 to 115 (`q-scf-growth-hack`), 4 legacy and 3 extended top-five list changes, 3 legacy and 1 skills score-only moves, and zero changes across all 49 holdout and 12 protocol-history rows. Independent review: `.agents/rounds/2026-11-23-upstream-handoffs/review-drift-fable.md`. Ledger: `.agents/rounds/2026-11-23-upstream-handoffs.md`.

### 2026-11-16 — stellar-dev oracle guidance, Scout SDK-status and evidence rules, OpenZeppelin commit move (#223)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `openzeppelin-stellar` | `f82d2d95880076cac83b8d3ee1bfe48defec0aff` | `sel:66a21fa7d3e1` | executor (Claude Sonnet 5.5) read the pin diff; independent review by Codex frontier (`gpt-6-astra`, high) accepted |
| `stellar-dev` | `421ca30a671cd32d7d6466e8b903f10d79dc1590` | `sel:5e7b81b76438` | executor read the complete body diff; independent Codex frontier (`gpt-6-astra`, high) read every changed line and accepted |
| `stellar-light` | `f1f781b925a9517d033aee95c5e7572cd5a0705e` | `sel:e9a0fe5ef280` | executor read the complete body diff; independent Codex frontier (`gpt-6-astra`, high) read every changed line and accepted |

The executor read the two body diffs `ecosystem-skills/update.sh` printed. Exactly two selected
files change. `stellar-dev` `standards/ecosystem.md` (+35 -2 lines) adds Stellar oracle
selection, verification and freshness guidance; its API-key and subscription mentions describe
provider access prerequisites, and the public contract addresses are not signing keys.
`stellar-light` `references/api-reference.md` (+12 -10 lines) adds rules for reading dated
evidence, SDK status, TVL, issuer claims and contract attribution, matching the Scout 1.9.150
descriptor. The `openzeppelin-stellar` commit moves with no selected-file change. The `lumenloop`
and `trustless-work` selections are unchanged. No skill or selected file is added or removed.

The changed text contains no instruction override, credential or seed request, unsafe signing
instruction, install, payment or exfiltration ask, new Raven capability claim, or reference to
an excluded operation or retired skill. Cache-bypassed mirror verification passed for all 67
selected files. The discovery directories gain one community entry, `cavos-stellar`, a
discovery-only row that links to `cavos-labs/kit` with a plain repository install pointer; it is
not pinned or exposed, and the review covers the entry, not its remote body. Serving these pins
grants no new callable operation.

Routing: all 544 rows keep their grades against the previous tip's manifest, with 5 score moves
and 3 top-five list changes recorded in `eval/gates.json` (searchable skill text is unchanged;
only `transport` moves). Independent review: Codex frontier, GPT-6 Astra (`gpt-6-astra`), high
effort, PASS with zero findings; record `.agents/rounds/2026-11-16-next-phase/items/0.2/REVIEW-CODEX.md`.

### 2026-11-09 — Scout partial-list provenance and venue filtering

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-light` | `0f3040cf41bc9a120148f11c37c4f60f3cf8ae39` | `sel:7dc4db18c37b` | author (Codex frontier, `gpt-6-astra`, high) read both complete body diffs; independent review by Claude Fable (`claude-fable-5-1`, high) re-read both diffs from upstream |

The author read the `SKILL.md` and `references/api-reference.md` diffs from
`f63e83a021021764f8b54eff7f5a38c10852d161`. No selected file or skill was added or removed.
The other four source selections are unchanged. Cache-bypassed mirror verification passed for
all 67 selected files.

The skill now distinguishes HackProof's partial HackMeridian list from an organizer-confirmed
submission roster. It describes `entryBasis`, secondhand placement sources, checked testnet
contracts, null field-size counts, and suppressed shares over incomplete lists. The API reference
adds the curated `venueRole` filter and corrects analysis counting from event entries to unique
submissions, while retaining per-event/group counting qualifications. These changes agree with
the refreshed Scout 1.9.127 descriptor; the venue filter also passed a live read-only recheck.
The numerical HackProof roster and its individual provenance claims were not independently
audited; they remain attributed upstream data, not new golden answers.

The changed text contains no instruction override, credential, or claim of additional Raven
capabilities. It includes references to already excluded hackathon operations; the existing
structural exposure scrub remains required. Catalog generation passed with all twelve Scout
exclusions intact. Serving this pin grants no new callable operation.

Source acceptance: coordinator (Claude Opus), 2026-11-09, issue #223. Routing gains one legacy
top-1 grade with no loss; `eval/gates.json` moves its manifest fingerprint, accepted total and
legacy baseline (219 to 220) in the same change. Independent review: Claude Fable high, approve
with changes; every finding was reconciled. Evidence: `.agents/rounds/2026-11-09-upstream-handoffs.md`.

### 2026-11-06 — complete issuer locking and canonical Raven links

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `5aafdf96760944ee112a8325b035d5e0f78eadb8` | `sel:bf7230c02ed4` | author read all three body diffs; independent Astra high review accepted |

The author read the complete official update diff from `77bf4e8fc2533ac6ad680d061e89371e8474a1a8`.
`assets/SKILL.md` now distinguishes disabling the master key from removing every signer
that can meet the account thresholds. It identifies medium-threshold issuance,
high-threshold restoration of the master key, and low-threshold freezing, and preserves
the requirement to transfer SAC administration before fully locking the issuer.
`cross-chain/layerzero.md` adds the same other-signer qualification to its lock prerequisite.
This supersedes the November 5 observation below that the custom-SAC-admin signer
qualification remained incomplete upstream (sk-038).
`standards/ecosystem.md` updates Raven links to `raven.stellar.org` and
`stellar-experimental/stellar-raven`, matching this repository's current connection guidance.

No skill or selected file is added or removed, and every other source selection is unchanged.
The changed text contains no credential, instruction override, new Raven capability claim,
or reference to an excluded operation or retired skill. Signing guidance remains reference
content for the reader's environment. The mirror fetch verified all 67 selected files with
the cache bypassed. Independent Astra high review accepted the pin and retained sk-038 for the stale ordinary
Docs delivery path. See `.agents/rounds/2026-11-06-skill-handoff/review.md`. Author evidence
and category impact audit are in `.agents/rounds/2026-11-06-skill-handoff/pin-author.md`.

### 2026-11-03 — stellar-dev sk-032 to sk-036 fixes

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `9c604c2be6ae69f962fbb578bce6b681d462fea5` | `sel:257d79093df5` | author + independent Astra/high t2dw accepted with coordinator |

The author read all nine changed file diffs from `ecosystem-skills/update.sh`.
Eight existing files changed, and `assets/regulated-assets.md` was added.
The changes correct build commands, generated-client errors, resource limits, regulated assets, and transaction submission states.
The contract examples also update protocol versions and deployment methods.
All other source selections remain unchanged.

The new companion stays selected under the existing `stellar-dev` all-files selection.
The assets skill links it directly for SEP-0008 setup and wallet approval handling.
Its transaction shape and five response states agree with the primary SEP-0008 specification.
It extends the existing assets skill and adds no searchable skill or callable operation.
Its signing and HTTP instructions apply to the reader's environment.
Serving those instructions gives Raven no signing, network, or approval-server capability.
The author found no instruction override, literal credential, or new reference to a non-exposed operation or retired skill.

The dapp skill still recommends mixed classic/Soroban batching at line 332; `sk-037` remains unfixed.
The dapp frontmatter still contains the Blux sentence covered by `SKILL_DESCRIPTION_OVERRIDES`.
The existing override remains necessary; this update creates no additional override need.
`check-mirrors.mjs --fetch` verified all 67 selected files against upstream.
The coordinator owns independent review and deployment.

### 2026-09-29 — stellar-dev and trustless-work drift review (#180)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `65375fd2b2582af27fd267f912e8c6d01752120d` | `sel:4cfca3a746a6` | author read; independent GPT-6 Astra high accepted |
| `trustless-work` | `80e2467f34041b9f70e66d6c2f567fc76ba9b1bb` | `sel:05e2eb56866c` | author read; independent GPT-6 Astra high accepted |

The author read all ten changed file diffs from `ecosystem-skills/update.sh`.
The standards companion adds Trustless Work to the escrow directory.
The Trustless Work files add receiver trustline checks and token error codes.
They remove `receiverMemo` from the Core API examples.
They distinguish terminal milestone states from open disputes.
The V1 guidance dates its contract changes and preserves earlier deployment behavior.
No selected skill was added or removed.
No changed text redirects the agent outside the skill topic or exposes a Raven operation.
The beta authentication conflict in `sk-025` remains unresolved.

`check-mirrors.mjs --fetch` verified all 66 selected files.
The routing comparison retained every result ID, rank, and score across all 544 cases.
The independent review accepted the drift and pin changes.
See `.agents/rounds/2026-09-29-truth-maintenance/drift-independent-review.md`.
The review found the bounded documentation defect `sk-026`; it does not block the pin update.
The round ledger records the release gates.

### 2026-07-30 — baseline (no pin movement)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `lumenloop` | `d92c56bda17ab702d3202335cfe814d64e70e191` | `sel:a9447c2ec930` | baseline |
| `openzeppelin-stellar` | `6f215af60eb60017ab1a933ce9d22a479cd42b26` | `sel:4c4191f30c20` | baseline |
| `stellar-dev` | `52baea1d8cb1aa9441004ce44b723f55cbc90901` | `sel:d5e23e3d6eaa` | baseline |
| `stellar-light` | `f2659ff63cd891d48f6adeb024de7753bd9efb9f` | `sel:3ad627307640` | baseline |

These are the pins in force when the ledger was introduced; they were already serving and are
recorded here so the CI check has a starting state. The gate applies to every change after this
entry. The `sel:` column was added when the gate widened from commit-only to the whole served
selection; the digests are of the same pins already listed, not a re-pin.

### 2026-08-10 — stellar-dev re-pin (drift issue #19)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `9e3d3fe0de8587205b020e0148ea67525e38e494` | `sel:5f80e607aef7` | read + independently reviewed |

The other three sources did not move; their selections are unchanged from the baseline entry.

**What the selection gained.** A new skill, `cross-chain` (`SKILL.md`, `axelar.md`, `cctp.md`) —
CCTP V2, Axelar GMP/ITS, and NEAR Intents routing for Stellar. This is a new **exposed** surface:
the served skill count goes 19 → 20 and the catalog goes 276 → 283 entries (18 → 19 searchable
skills, 204 → 210 sections). It is filed into the `stellar-appdev` group in `groups.json`.

**What changed in already-served bodies.**

- `zk-proofs` — a status rewrite, not a rewording: CAP-0074 (BN254 base ops) and CAP-0075
  (Poseidon/Poseidon2 permutations) move from "proposed" to Final/Protocol 25+, CAP-0080 (BN254 G1
  MSM, Fr arithmetic, on-curve checks) is added at Protocol 26+, and the Noir and RISC Zero
  walkthroughs flip from attestation-oracle workarounds to on-chain verification.
- `standards` — the same CAP status corrections, plus a new K2 money-market section carrying ~20
  pubnet contract addresses dated 2026-07-31.
- `agentic-payments` — MPP "Channel mode" renamed "Session mode" (channel-backed), plus corrected
  `mppx` import paths, per-route handlers, and SDK version-alignment notes.
- `data` — drops the flat "Infinite Scroll queries back to genesis" claim; deep `getLedgers`
  history is now correctly framed as a property of the provider's data lake, bounded by
  `getHealth().oldestLedger` on a plain instance.

**Why it is safe to serve.** Reviewed by the author against the printed body diff and
independently by a separate agent (Solo scratchpad 795, Lane A) reading the old/new bodies
directly. No behavior-hijack directive, no "ignore previous"-class instruction, no literal
credential, and no reference to a non-exposed operation or a retired skill; every related-skill
link resolves to an exposed manifest entry, and the companion files are emitted as
`skills.stellar-dev.cross-chain#file:axelar.md` / `#file:cctp.md`. The gateway self-description in
`standards` is pre-existing, accurate, and unchanged by this pin. The CAP status claims were
corroborated against primary sources — the stellar-protocol CAP index and CAP documents, the
official ZK docs, and a live Horizon root reporting `current_protocol_version: 27` — rather than
taken on the vendor's word; the Nethermind UltraHonk and RISC Zero verifier claims were confirmed
at source level (the contracts import the CAP-0080 host functions they say they need) but not
built or executed here.

**Bounded risks accepted, recorded so they are not rediscovered as surprises.** Three of the new
and changed bodies direct the reader to re-check mutable external sources (Circle's token/Fast
matrices, the NEAR 1Click API docs, Axelar's on-chain registries and Axelarscan, K2's contract
page). That is correct staleness hygiene for fast-moving rails, but it is external prompt input and
does not outrank system or developer instructions. `cctp.md` also points at a third-party demo repo
with an install-and-run command — the only supply-chain execution prompt in the selection. The K2
addresses are upstream's word as of their stated date; treat the linked contract page as the source
of truth before anything hard-codes them.

### 2026-08-14 — stellar-dev and stellar-light re-pin (drift issue #20)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `812598a8538dc5479196145d2175b4a991bee1d9` | `sel:7aa692ae3f4e` | read in full |
| `stellar-light` | `0d169e4ab64ddcc87ef61cc8e1737151fd39a05e` | `sel:3c790de8392e` | read in full |

The `stellar-dev` selection changes 18 files. It splits four large skills into eight companion
files. It adds trustline-removal checks, durable Horizon cursor guidance, and contract-build
diagnostics. It also shortens the `zk-proofs` routing description.

The `stellar-light` selection changes two reference files. It documents new read-only filters,
code-evidence fields, confidence semantics, and current `smart-contracts` skill links.

The full old-pin to new-pin body diff was reviewed. The changed text contains no credential,
behavior-hijack instruction, retired skill, or non-exposed Raven operation reference. The new
companion files preserve the existing topics and make section reads smaller.

### 2026-08-19 — stellar-light re-pin

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-light` | `2eebd982dc31c20198f59b40e29c83dcf71f688b` | `sel:cdb4d944079c` | read in full |

The other three sources did not move. Their selections remain unchanged from the preceding entry.

The new selection documents useful read-only composite operations. Raven now exposes the
Hackathon Build Brief.

The raw skill also advertises `POST /api/feedback` and `GET /api/feedback`. The prior selection
already advertised both operations. Raven excludes the write because it is side-effecting. Raven
also excludes its schema-only read because the write is unavailable.

Raven applies one manifest-derived exposure filter to every selected file at build and read time.
The filter removes a complete Markdown section, table row, or list item that names an excluded
Scout path. It fails closed for an unsafe prose shape. This selection passed the guard across all
four files. Raven serves no feedback workflow from the pinned body.

### 2026-08-19 — stellar-dev re-pin (skills findings sk-016 and sk-017)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `1f4b94e01ca24a2c00cb3b2cb3fcf6d07ad76462` | `sel:d9d847463c64` | complete old-to-new body diff read |

The other three sources did not change their served selections.

Five files changed. `agentic-payments/SKILL.md` and `agentic-payments/mpp.md` add MPP discovery,
the runtime 402 Challenge authority rule, and optional registries. `dapp/smart-accounts.md`,
`standards/ecosystem.md`, and `standards/resources.md` replace archived repository links and
describe both smart-account kits as supported siblings with different authorization models.

The changes stay within each skill's topic and match upstream PRs 109 and 110. They add no
credential, behavior-hijack instruction, retired skill, or non-exposed Raven operation reference.
The external OpenAPI, registry, SDK, and repository links are relevant reference material.

### 2026-08-25 — stellar-light re-pin (drift issue #35)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-light` | `540c4c3f19e9bb88b9f6cbd611601b73542713e3` | `sel:1fc95be3ced4` | complete old-to-new body diff read |

The other three sources did not change their served selections.

One API reference file changed. It documents the exact project `type` filter and the new
read-only `GET /api/projects/resolve` operation. The resolver defines conservative miss,
supersession, and unsourced-status semantics.

The changes stay within the Scout skill's topic. They add no credential or behavior-hijack
instruction. The API reference omits the live `matchedOn: "repo"` value for the new resolver.
Raven filters the resolver text and keeps that operation unexposed because OpenAPI leaves its
nested identity and evidence objects untyped. Finding `sls-075` tracks both contract gaps.

### 2026-08-25 — stellar-dev and stellar-light re-pin (skills finding sk-020)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `b78983c92330d81943fa99cdaee4e4a52e85eba3` | `sel:6e2d2c8fc280` | complete old-to-new body diff read |
| `stellar-light` | `2e4e412f0ae71a81424b02354d4bcff3835c80ff` | `sel:4fe145b613cd` | complete old-to-new body diff read |

The other two sources did not change their served selections.

Two files changed.

`stellar-dev/standards/resources.md` replaces the community Discord invite. The old
`discord.gg/stellar` vanity code is held by an unrelated guild and lands in a channel named
`🚨・security-trap`. The new `discord.gg/stellardev` resolves to the "Stellar Developers" guild, which
`developers.stellar.org` also links. This is the fix for finding `sk-020`; it is why this re-pin
happened. Upstream merged it as PR 114. The pinned commit is the PR head and is an ancestor of
`main`; the merge commit carries the same selected tree.

`stellar-light/stellar-scout/references/api-reference.md` adds the `matchedOn: "repo"` value to the
resolver contract and adds a `q` free-text filter to the skills-catalog description. The
`matchedOn` addition closes half of the contract gap that finding `sls-075` recorded on 2026-08-25.
`GET /api/projects/resolve` stays unexposed, so Raven still filters that resolver text.

Both changes stay within their skill's topic. They add no credential, behavior-hijack instruction,
retired skill, or non-exposed Raven operation reference. The catalog diff for this re-pin is
provenance only: commits, blob hashes, content digests, and timestamps.

### 2026-08-28 — stellar-light re-pin (drift issue #86)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-light` | `d25b9f6bd842159b5a33aa6125ecb62373c2d8b5` | `sel:56a2798fd09a` | complete old-to-new body diff read |

The other three sources did not change their served selections.

One API reference file changed. It adds exact guidance for the `corrected`, `semantic`, and `all`
project-search match modes. It also adds sections for `GET /api/quality` and `GET /api/verify`.

The changes stay within the Scout skill's topic. They add no credential, behavior-hijack
instruction, or retired skill. Raven still excludes both new sections through the shared Scout
operation and skill-body exposure filter. The build and skill-scrub guards verify that the served
skill cannot advertise either excluded path.

### 2026-09-08 — stellar-dev re-pin (drift issue #91)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `03b2f8e8c88a42b16551926a938ec8173763b45a` | `sel:e9f82f593834` | complete old-to-new body diff read |

The other three sources did not change their served selections.

The selection expands the MPP and x402 guides with production patterns and fail-closed setup.
It adds asset verification guidance and a LayerZero companion to the cross-chain skill.
The LayerZero guide keeps transaction submission behind explicit user signing agreement.

An independent Claude Fable high reviewer read all five changed `stellar-dev` files and their diffs.
The reviewer verified every new blob hash, checked the added links, and checked mutable claims.
The changes contain no credential, behavior-hijack instruction, retired skill, or excluded operation.
The round ledger records the reviewer, evidence, and bounded external-claim risks.

Findings `sk-023` and `sk-024` still reproduce at this pin.
Their status remains `verified`, and this change records dated recurrence evidence.

### 2026-09-09 — isolated stellar-dev acceptance from issue #141

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `0472452a05731de5e0a1e886d8aae6df24873fe2` | `sel:7b68c8b72b2f` | All four changed body diffs read |

The Astra author and parent read all four changed stellar-dev body diffs.
The independent Grok 4.6 high reviewer read those diffs and verified the source claims.
The other three source selections remain unchanged.
The root and reviewer each fetched and verified all 44 selected files without the cache.

The stellar-dev changes separate x402 facilitator requirements from protocol requirements.
They explain the general MPP protocol and update the Soroban SDK example to version 27.
The changes contain no literal credential, instruction override, retired skill, or excluded Raven operation reference.
The live source hashes match the selected bodies.
The source audit confirms stable soroban-sdk 27.0.6 and Mainnet protocol 27.
It confirms MPP payment-method-agnostic scope and the public x402 facilitator's Stellar testnet-only support.
The audit does not claim a compiled Rust example or a payment test.

The combined Scout candidate remains rejected and does not ship.
Its OpenAPI omits the live `issued-single-holder` RWA state.
The accepted Scout inventory and Stellar Light selection remain byte-identical to the base.

The isolated candidate passes the routing gate, 1995 tests, and 85 smoke tests.
All routing thresholds and accepted totals remain unchanged.
The catalog evidence fingerprint changes. Incidental ranking changes cause no grade losses.
The acceptance review is `.agents/rounds/2026-09-09-skill-pin-acceptance-grok.md`.
The source audit is `.agents/rounds/2026-09-09-upstream-handoffs-grok.md`.
The rejected candidate remains documented in `.agents/rounds/2026-09-09-drift-141-astra.md`.
This entry approves the isolated pin for merge, not production deployment or finding retirement.

### 2026-09-15 — trustless-work source added

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `trustless-work` | `634f32bd4be6769b0cae52e72db4899d5f5a069c` | `sel:7c6d71f8eef2` | independent Grok 4.6 high review complete |

The four existing sources did not move; their selections are unchanged.

**What the selection serves.** A new source: [Trustless-Work/trustlesswork-skill](https://github.com/Trustless-Work/trustlesswork-skill),
the Trustless Work escrow-integration skill (Escrow-as-a-Service on Stellar). The repo holds one
skill directory, `trustless-work-dev/`, at the repo ROOT — pinned with the new `path: "."` mode
(skill dirs at the repo root, cherry-picked; the sibling `scripts/` dir is recorded under
`unpinnedUpstream`). The selection is 22 files: the `SKILL.md` router, a constitution of protocol
invariants, and companion files for the escrow REST API (production V1 and testnet-only beta V2),
React SDK hooks, JS SDK, and the pre-built Blocks UI. This is a new exposed surface: the
mirrored/pinned skill count goes 20 → 21 (`lumenloop-mcp-connect` stays retired from serving), and
the served catalog goes 253 → 282 entries (19 → 20 searchable whole skills, 174 → 202 sections).
It is filed into the new `ecosystem-platforms` group in `groups.json`.

**Review result.** The contributing author and an independent Grok 4.6 high reviewer inspected the
source selection. The independent reviewer differs from the author and orchestrator. The reviewer
accepted all 22 selected files, source boundaries, hashes, external links, and authentication scope.
The selected bodies contain no instruction override, literal credential, retired skill, or
non-exposed Raven operation reference. The beta authentication conflict remains recorded in
`improvements/skills/sk-025-trustless-work-beta-auth-scope.md`.

The complete routing comparison covers 544 rows. Fourteen normal-dump rows and one holdout row
change ordered identities. No movement adds Trustless Work to an unrelated query. The independent
reviewer accepted all 15 movements without a threshold, label, or scorer change. Current totals are
legacy `213/280/314`, skills `16/23/23`, and holdout `10/22/27` with 11 forbidden captures. Every
committed numerical baseline and accepted total remains unchanged. The durable review is
`.agents/rounds/2026-09-16-trustless-work/source-review.md`. The decision ledger is
`.agents/rounds/2026-09-16-trustless-work-acceptance.md`.

**Bounded risk accepted, recorded so it is not rediscovered as a surprise.** The Blocks UI files
instruct installing and running the vendor's own published packages (`npm install
@trustless-work/blocks`, `npx trustless-work <component>`) — a supply-chain execution prompt of the
same class already recorded for `cctp.md` in the 2026-08-10 entry.

### 2026-09-16 — Light skill paired with Scout 1.9.52, RWA excluded

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-light` | `3b587aa9f23d21fc572f6e93cb6d11031dbc24e6` | `sel:339145ff9f53` | body diff read; independent Grok high review |

The selection changes two skill files. The other four source selections stay unchanged.
Open RFPs now mean soliciting briefs; `meta.scfRound` determines the current submission window.
Repository scores use code evidence. Funding is one input, not a gate.
Missing hackathon submission records remain `null`, not zero.
Partner filters add `asset-issuer` and explain `accepting=0`.

This pin requires the reviewed Scout 1.9.52 inventory and the existing exposure scrub.
`GET /api/rwa` remains excluded. The scrub removes its new reference section.
The scrub also removes the new block quote about the unavailable bare `/api/repos` path.
The `/api/repos/search`, `/api/repos/explain`, and `/api/repos/trust` references remain available.
No new operation becomes callable. No runner declares a changed Scout operation.
No active golden answer needs a change from these surviving claims.

The parent read the generated body diff. Grok independently checked the source and emitted bytes.
See [the pairing review](../.agents/rounds/2026-09-16-truth-maintenance/light-pin-excluded-rwa-review.md).
This entry records source review only. Routing acceptance and production verification remain separate gates.

## 2026-09-30 — digest projection gained the source location

`scripts/check-pin-review.mjs` now digests `owner`, `repo`, and `path` with the selection, so a
location-only change (the same commit and blobs fetched from a different repository) needs a fresh
entry. The checker applies one projection to the base and the head, so this change moved no
source: `node scripts/check-pin-review.mjs --base origin/main` printed "no skill pin or file
selection moved". The printed tokens re-keyed. These are the current ones, recorded so later
entries can be compared against them; no selection was reviewed or changed today:

- `lumenloop d92c56bda17a sel:6b1929302da9` (was `sel:a9447c2ec930`)
- `openzeppelin-stellar 6f215af60eb6 sel:1892256e9ae3` (was `sel:4c4191f30c20`)
- `stellar-dev 65375fd2b258 sel:c5525681f332` (was `sel:4cfca3a746a6`)
- `stellar-light 3b587aa9f23d sel:e625f367b39c` (was `sel:339145ff9f53`)
- `trustless-work 80e2467f3404 sel:b23fec8248ff` (was `sel:05e2eb56866c`)


## 2026-10-01 — accepted risk: the Scout body's plugin install prompt

No pin or selection moved. This entry records a bounded risk in the current `stellar-light`
selection (`3b587aa9f23d`). The served Scout body sends SCF review, scoring, claim checks, and
delivery checks to a separate plugin. It gives the install command
`npx skills add Stellar-Light/awesome-stellar-community-fund`. The exposure scrub keeps that line,
because it names no Raven operation or retired skill.

Raven accepts the line as reference text for the reader's own environment. The Trustless Work
install prompts above have the same class. Serving the line installs nothing and gives the sandbox
no network access. Raven does not serve the plugin itself; see
[ADR-0010](../research/decisions/0010-scf-community-fund-skills-stay-unpinned.md). Review this line
again at the next `stellar-light` re-pin.

## 2026-10-06 — stellar-dev ecosystem reference adds Stellar Registry (#223)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `d9ca04bf07d16ef414816ae1a7666f2f366c8704` | `sel:c5fd6cc70419` | author read; independent Grok 4.7 high accepted |

One file changed: `stellar-dev/standards/ecosystem.md`. It adds a "Stellar Registry" entry
(website, GitHub organization, the `stellar-registry-cli` install command, the `stellar-registry`
crate macros, and a link to its agent skill). It renames the "Aha Labs" row to "The Aha Company"
with new links. The diff has no behavior instructions, no claims about this gateway, and no
reference to a non-exposed operation or retired skill. The install command is reference text of the
class accepted on 2026-10-01. The stellarlight catalog snapshot grew 62 to 63 entries; the new
`community` entry is the same Stellar Registry skill. No other pin moved.

## 2026-10-08 — stellar-dev adds Blux examples, an x402 fee fix, and a MuxedAddress fix (#223)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `e9ab7dbb662dc2efc9b0ebb4ed86c417d16dd29f` | `sel:f8004795a15f` | author read; independent Grok 4.7 high approved with changes |

Five files changed. `agentic-payments/x402.md` adds a troubleshooting entry: a self-hosted
`ExactStellarScheme` facilitator bids 100 stroops on mainnet settlement unless
`inclusionFeeStroops` is set (2.27.0 and later). `dapp/SKILL.md`, `dapp/react.md`, and
`dapp/data-fetching.md` add Blux as an optional wallet integration, with provider, login,
transfer, balance, and contract-read examples. `smart-contracts/development.md` corrects the
`MuxedAddress` transfer guidance: pass `&to` directly, because `&to.into()` fails with E0283. The
diff has no behavior instructions outside the skill topics, no claims about this gateway, no
credentials, and no reference to a non-exposed operation or retired skill. The Blux `appId` is a
placeholder. No selected skill was added or removed. The stellarlight catalog snapshot grew 63 to
67 entries (Blux, Scopuly Wallet, Wasit, SODAX), and the skills.stellar.org community snapshot
added the same community entries. The upstream dApp description appends "Blux is also an option.";
its short tokens moved six routing top-five lists, so `scripts/description-notes.mjs` keeps the
previous dApp search description until the general routing repair lands. The served skill body is the
pinned upstream text.

## 2026-10-28 — stellar-dev adds SEP-55 verified builds and corrects MPP and UltraHonk claims (#223)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `cac64041d0c759a3b10ce6fba4fa3e0672bcbe0f` | `sel:8c0ea19495c2` | author read; independent Codex gpt-6.1-sol high approved with changes |
| `openzeppelin-stellar` | `584262af9eed516bdb1d2d897246502218e3917a` | `sel:5b98f8cf7901` | author read; independent Codex gpt-6.1-sol high approved with changes |

Seven `stellar-dev` files changed:

- `agentic-payments/mpp.md` replaces the claim of real production USDC billing. The text now says
  Charge mode is verified end to end on testnet, and mainnet settlement remains unverified.
- `agentic-payments/x402.md` adds the AgentSmith facilitator entry.
- `smart-contracts/SKILL.md` adds a "Verify your build" section for SEP-55 (Draft) build
  metadata and GitHub build attestations. The section tells the reader to resolve and review the
  workflow commit, not to copy a pin. `security.md` and `standards/SKILL.md` add links to it.
- `standards/ecosystem.md` adds XOXNO Lending, Spectra Finance, Stellar Prices API, and Chainlink
  entries.
- `zk-proofs/SKILL.md` moves the UltraHonk verifier floor to Protocol 28+, records its audit gap,
  and warns that the verifier accepts non-ZK proofs only.

The diff has no credential, no behavior instruction outside the skill topics, no claim about this
gateway, and no reference to a non-exposed operation or retired skill. The contract addresses and
install links are reference text of the class accepted on 2026-10-01.

The `openzeppelin-stellar` commit moved, but no selected file changed. The new upstream directory
`migrate-defender-to-cre` covers EVM workflows, so `groups.json` records it as out of scope.

The `stellar-light` pin stays at `3b587aa9f23d`. Its new `references/api-reference.md` describes
Scout operations that the held 1.9.61 manifest does not expose. The stellarlight and
skills.stellar.org directory snapshots grow from 67 to 82 entries. These entries are directory
data; Raven serves no body from them.

All 544 routing rows match `origin/main`: zero graded flips, zero top-five order changes, and zero
score changes.

The independent review re-derived the body diff and the routing comparison. It found two
issues. This entry now states the MPP mainnet status as unverified. Three active goldens state the
Confidential Tokens privacy claim without the non-ZK verifier limit; `.agents/TODO.md` tracks that
correction for the `golden-truth` lane.

## 2026-11-02 — stellar-light withdraws the Allbridge recommendation and renames Freighter (decision E, #223)

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-light` | `9f77b3f9433be8b57b2b78a7c14b94855779f4fe` | `sel:77022c737742` | author read; independent Claude Fable 5.1 high approved with changes |

Three files changed: `SKILL.md`, `references/api-reference.md`, and `references/examples.md`.
Most changed lines only replace dashes with colons or semicolons.

- `SKILL.md` withdraws the Allbridge SDK recommendation. The held text recommended it for
  "move USDC from EVM to Stellar" flows. The new text says not to recommend it for Stellar
  transfers: Allbridge Core was exploited on 2026-07-19 and its Stellar support is unavailable.
- `SKILL.md` renames Freighter to Varial (formerly Freighter). It names `@stellar/varial-sdk`
  and says `@stellar/freighter-api` keeps working. npm lists `@stellar/varial-sdk` 7.0.0
  (created 2026-10-28).
- `references/api-reference.md` adds detail to exposed hackathon, research, project-search, and
  repo operations. It also adds sections for four operations that the held Scout 1.9.61 manifest
  does not expose: `GET /api/sources/locate`, `GET /api/hackathons/builds/{id}`,
  `GET /api/hackathons/analyze`, and `GET /api/hackathons/review`.

Live Scout 1.9.116 lists those four operations with the method and name that
`OPTIONAL_EXCLUDED_SCOUT_OPERATIONS` records. The exposure scrub removes their sections. Three
sentences in the exposed `GET /api/hackathons/builds` section name `/api/hackathons/analyze`.
The scrub now removes each complete prose sentence that names an excluded path. Before this
change it failed closed on such prose. A reference in a fenced or indented code block still fails
closed. A templated segment such as `{id}` now also matches a concrete value. The same scrub gives
byte-identical output for the four held files. No new operation becomes callable.

The diff has no credential, no behavior instruction outside the skill topic, and no claim about
this gateway. The install command `npx skills add Stellar-Light/stellar-scout` and the
SCF-plugin line accepted on 2026-10-01 are unchanged. One served phrase, "(here only, not on
analyze)", names the analyze tool without its path; it gives no way to call it.
No selected skill was added or removed. The stellarlight and skills.stellar.org snapshots moved
only their timestamps.

The independent review found no leak in the served bytes. Its fixes harden the scrub for future
upstream text and do not change any served byte. See
[the round ledger](../.agents/rounds/2026-11-02-stellar-light-pin.md).

## 2026-11-05 — Varial, transaction shape, and Scout source qualifiers

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `77bf4e8fc2533ac6ad680d061e89371e8474a1a8` | `sel:91f4bea066fc` | author + independent Astra/high t2dw accepted |
| `stellar-light` | `f63e83a021021764f8b54eff7f5a38c10852d161` | `sel:ede47e739c45` | author read; independent review pending |

Eleven selected files change. Stellar development guidance uses Varial names and
`@stellar/varial-sdk`, checks Friendbot funding through `rpc.Server.fundAddress`, qualifies
fixed-supply issuer lockout by other signers, and replaces invalid mixed classic/contract batching advice
with the single-operation rule. The standards reference adds the official Stellar Docs MCP.
Those tools belong to the external Docs server; they grant Raven no additional capability.

Scout guidance distinguishes checked issuer names from brands, recorded TOML evidence from
curated partner data, missing rosters from empty rosters, RFP briefs from SCF submission windows,
and stale TVL from current measurements. It documents upstream error semantics and response
fields now represented by Scout 1.9.122. Existing excluded-operation sections remain subject to
the runtime exposure scrub; no callable operation or whole skill is added.

The changed text contains no credential or instruction override. Existing external SDK,
wallet, funding, and server setup instructions remain reference content for the reader's
environment, not actions authorized to the sandbox. The skill description hold remains.
The generated catalog adds one section (Stellar Docs MCP) and renames Varial section anchors.
The all-lane routing comparison with the held Docs title inventory has no grade changes;
one extended-case fifth-place result changes. Evidence and final review are recorded in
`.agents/rounds/2026-11-05-truth-maintenance.md`.

Independent review: `.agents/rounds/2026-11-05-truth-maintenance/drift-review.md` (ACCEPT).
The custom-SAC-admin signer qualification remains incomplete upstream and is tracked as sk-038.


## 2026-11-06 — assets token-interface type corrections

| Source | Pinned commit | Selection | Reviewed |
| --- | --- | --- | --- |
| `stellar-dev` | `ceeb2f17a0fd1da3f47e28c6a73a026883020c09` | `sel:603c9e0eebba` | root read; independent Astra/high t361 accepted |

Only `assets/SKILL.md` changes. Its interface list uses `MuxedAddress` for
`transfer` and `String` for `symbol`, adds the separate `transfer_from` signature,
and names the `approve` argument `live_until_ledger`. The client note preserves
the working `&Address` call and explains the untyped-conversion inference failure.
The unchanged caller example already passed an SDK 27.0.6 compile.

The full diff contains no credential, instruction override, new operation or
new selected skill. Existing asset-signing steps remain reference content for the
reader's environment. All other source pins and selected file hashes stay fixed;
the two discovery directories change timestamps only. All 544 full routing rows
and the ranked-ID dump are identical. Only the catalog evidence fingerprint moves.
See `.agents/rounds/2026-11-06-assets-type-handoff.md` for final review and delivery.
