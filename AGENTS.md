# AGENTS.md — stellar-raven-codemode

Cloudflare Workers MCP server exposing `search` and `execute` over Lumenloop, Stellar Light/Scout,
Stellar Docs (Mintlify), stellar.org, and pinned SDF skills. Model JavaScript runs in a networkless
Dynamic Worker (`globalOutbound: null`); host adapters own traffic, policy, and secrets.
Code, types, `package.json`, and `.github/workflows/ci.yml` are authoritative; this file holds only
judgment calls and guardrails automated checks cannot enforce.

Do not add a `CLAUDE.md`. Keep shared agent instructions in this file.

## Pointers
- Architecture boundaries: [ARCHITECTURE.md](ARCHITECTURE.md)
- Deploy, retention, and account deletion: [docs/operations.md](docs/operations.md)
- Stellar Docs retrieval policy: [docs/stellar-docs.md](docs/stellar-docs.md)
- Eval policy & billing exceptions: [eval/EVALS.md](eval/EVALS.md), [eval/qa/README.md](eval/qa/README.md)
- Usage privacy & archive setup: [usage/README.md](usage/README.md)
- Upstream defects: [improvements/README.md](improvements/README.md)
- Repeatable procedures: `.agents/skills/<name>/SKILL.md` (`.claude/skills` symlinks there)
- Live queue, roster, and ledgers: `.agents/TODO.md`, `.agents/model-roster.md`, `.agents/README.md`

## Verification & environment guardrails
- Run baseline gates bare (pipes hide exit codes): `npm run typecheck`, `npm test`, `npm run build`, `npm run docs:lint`, and `npm run secrets:scan -- --tree` (add `npm run test:smoke` when touching `src/executor/` or `src/demo/`).
- Rebuild generated files via `package.json` scripts, never by hand. Never put a model-calling eval in a gate sweep.
- Reuse the existing `npm run dev` or `npm run dev:eval` server. Do not start a second Wrangler process. The [Playground gauntlet](eval/EVALS.md#model-call-billing) manages its own sequential servers and needs exclusive use of Wrangler. Inspect processes with `lsof -nP -iTCP -sTCP:LISTEN -a -c workerd` or `pgrep -f` (never `pgrep -fl` or `ps eww`, which can print secrets).
- Keep [production KV](docs/operations.md#production-kv-reads) read-only during assessments.

## Domain & security boundaries
- **Forward-only.** Prefer the cleanest current design; add no compatibility shims or dual formats without evidence. Mirror Cloudflare codemode unless a deviation has stated reasons or a measured golden Q→A win with cost.
- **[Manifest exposure](research/decisions/0003-build-time-exposure-filtering.md).** Expose only manifest entries. Never emit references to non-exposed operations or retired skills. Resolve IDs by exact match and keep `soft-empty`, `error`, and data responses distinct.
- **Secrets and partner data stay host-side.** Never print, log, or commit credentials, partner-tier Lumenloop details, or production usage counts.
- **Paid/side-effecting surface.** The paid Lumenloop research trigger and account-scoped reads stay unexposed. Any paid or side-effecting model operation needs host approval, elicitation, budget enforcement, and dedup before shipping.

## Spend, evals, and case-text privacy
- **Least spend that can decide.** State decision, cost/cap, and stop rule before paid runs; report cost per answer beside accuracy; check upstream sources and golden errors before tuning Raven.
- **Subscriptions first.** Run evals and judging on subscription CLIs as `hc` children (no AI Gateway judging; API-billed exceptions live in [eval/EVALS.md](eval/EVALS.md#model-call-billing), each under an explicit dollar cap). Never tune to individual golden/holdout questions. Reject gains that introduce wrong answers on [unrelated controls](.agents/skills/run-evals/references/source-addition.md).
- **Never open protected case text.** Search with `rg --hidden -g '!.git' <pattern> [path]` (or the `git grep` fallback in [eval/qa/README.md](eval/qa/README.md#searching-without-reading-case-text)). Only an assigned golden-maintenance lane opens a named case path.

## Coordination & release
The **owner** is the person directing the work. The **lead** is the session they started.
An **orchestrator** assigns work to child sessions. Each **lane** is one such assignment.
A lane can orchestrate children without acquiring the lead's release authority.

- **Recursive terminal ownership.** Control only your own terminal and children you started. Write [lane briefs and review findings](.agents/rounds/README.md#handoff) to files.
- **Independent review** (different model/tier from author and lead) is a completion gate; reconcile every finding before finishing.
- **Lead-only merge and deploy.** Check for active eval holds or missing model-facing verdicts before `npm run deploy`.
- **External posts.** Lanes prepare drafts and dry runs. Only the lead may post upstream findings or resolution comments, with explicit owner approval. Do not open upstream PRs. Other outward-facing posts also require owner approval.
- **Git hygiene.** Write `Refs #N` (never `close`/`fix`/`resolve`) for issues that must stay open. Never rebase a branch whose SHA is pinned in `improvements/resolved.json` (`sourceCommit`) or posted upstream comments. See the [worktree handoff](.agents/rounds/README.md#handoff) before merging or deleting branches.
