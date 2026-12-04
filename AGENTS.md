# AGENTS.md — stellar-raven-codemode

Cloudflare Workers MCP server exposing `search` and `execute` over Lumenloop, Stellar Light/Scout,
Stellar Docs (Mintlify), stellar.org, and pinned SDF skills. Model JavaScript runs in a networkless
Dynamic Worker (`globalOutbound: null`); host adapters own traffic, policy, and secrets.
Code, types, `package.json`, and `.github/workflows/ci.yml` are authoritative; this file holds only
judgment calls and guardrails automated checks cannot enforce.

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
- Do not start a second Wrangler process; reuse the existing `npm run dev` or `npm run dev:eval` server. Inspect processes with `lsof -nP -iTCP -sTCP:LISTEN -a -c workerd` or `pgrep -f` (never `pgrep -fl` or `ps eww`, which can print secrets).
- Pass `--remote` to `wrangler kv key list/get` and `kv bulk get` (max 100 keys/call) for production data; production KV stays read-only during assessment tasks.

## Domain & security boundaries
- **Forward-only.** Prefer the cleanest current design; add no compatibility shims or dual formats without evidence. Mirror Cloudflare codemode unless a deviation has stated reasons or a measured golden Q→A win with cost.
- **Manifest is the exposed surface (ADR-0003).** Never emit references to non-exposed operations or retired skills; resolve IDs by exact match; keep `soft-empty`, `error`, and data responses distinct.
- **Secrets and partner data stay host-side.** Never print, log, or commit credentials, partner-tier Lumenloop details, or production usage counts.
- **Paid/side-effecting surface.** The paid Lumenloop research trigger and account-scoped reads stay unexposed. Any paid or side-effecting model operation needs host approval, elicitation, budget enforcement, and dedup before shipping.

## Spend, evals, and case-text privacy
- **Least spend that can decide.** State decision, cost/cap, and stop rule before paid runs; report cost per answer beside accuracy; check upstream sources and golden errors before tuning Raven.
- **Subscriptions first.** Run evals and judging on subscription CLIs as `hc` children (no AI Gateway judging; API-billed exceptions live in [eval/EVALS.md](eval/EVALS.md#model-call-billing), each under an explicit dollar cap). Never tune to individual golden/holdout questions.
- **Never open protected case text.** Search with `rg --hidden -g '!.git' <pattern> [path]` (or the `git grep` fallback in [eval/qa/README.md](eval/qa/README.md#held-out-split)). Only an assigned golden-maintenance lane opens a named case path.

## Coordination & release
- **Recursive terminal ownership.** Control only your own terminal and children you started. Write lane briefs and review findings to files.
- **Independent review** (different model/tier from author and lead) is a completion gate; reconcile every finding before finishing.
- **Lead-only merge and deploy.** Check for active eval holds or missing model-facing verdicts before `npm run deploy`; outward-facing posts need owner approval.
- **Git hygiene.** Write `Refs #N` (never `close`/`fix`/`resolve`) for issues that must stay open. Never rebase a branch whose SHA is pinned in `improvements/resolved.json` (`sourceCommit`) or posted upstream comments. Do not run `gh pr merge --delete-branch` while a lane runs in that branch's worktree.
