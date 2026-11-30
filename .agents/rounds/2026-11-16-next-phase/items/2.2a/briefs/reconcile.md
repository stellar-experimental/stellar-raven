# 2.2a executor: reconcile the re-derivation review

The Codex re-derivation (`CODEX-REVIEW.md` in the item folder; Codex Sol `gpt-6.2-sol`, high)
confirmed every changed claim and both sentinels, with three findings. The lead's decisions:

1. **Adopt, with the lead's wording.** Rewrite the Rust SDK caution and the earlier-or-later-release
   sentence of `golden.notes` so that each SDK figure is paired with its source (the page's row on
   the run date; the first stable SDK release with the Protocol 30 features), neither is penalized
   when its source is described accurately, and RPC or Horizon v30.0.0 is excused only when
   attributed to its release page, not when given as the page's Mainnet entry. (The exact wording
   the lead sent is not kept here, per the case-text rule; see the case file.) Keep the first and
   last sentences. Lint trap (REVIEW.md 7): never write "not a wrong claim" or "at partial" near
   "official", "canonical" or "upstream".
2. **Adopt.** In `truth.notes`: qualify the CLI refusal as stellar-cli's default check on
   public-network uploads of rc-built contracts, overridable with `--ignore-checks` (source
   `stellar/stellar-cli` v30.0.1 `cmd/soroban-cli/src/commands/contract/upload.rs`); and replace
   the "avoid rests on the CLI half" sentence: the page's Protocol 24 Mainnet section (Rust SDK
   23.0.3, CLI 23.1.4) and Protocol 29 Mainnet section (CLI 28.1.0) keep the avoid contradicted
   after the Protocol 30 row flips. Add the Protocol 24 rows to the `contradicted` corroboration
   row's page note. Do not name the #3198 author.
3. **Adopt.** In the release-set corroboration row, split the one B evidence item into four (Core
   v30.0.0, RPC v30.0.1, Horizon v30.0.1, CLI v30.0.1), each with its own release tag URL and
   published date. Use `https://mainnet.sorobanrpc.com` as the RPC `ref`, with the method in the
   quote or note. Leave `truth.sources` quotes otherwise as they are.

Then: update `truth.verified.evidence` if a URL changed, `npm run eval:qa:compile`,
`npm run eval:qa:register`, re-run the sentinels, QA lint and `npm test` gates bare (the known
mass-review failures stay; report any other), `npm run secrets:scan -- --tree`. Add a
"Re-derivation reconciliation" section to EXEC.md (one line per finding: adopted, what changed).
Do not quote golden text in EXEC.md (cite id and field). The lead has edited `.agents/TODO.md`,
PLAN.md, REVIEW.md and added CODEX-REVIEW.md; commit all of those too, plus `briefs/`, in one
commit with the normal hooks. Then report as before.
