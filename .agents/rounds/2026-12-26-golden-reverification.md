# Golden re-verification and ChatGPT check — 2026-12-26

## Scope

The owner asked for the queued follow-ups except Phase B. In scope: the bounty goldens against the
HackerOne policy revision of 2026-12-18, the eight cases due 2027-01-14 to 2027-01-30, and a repeat of
a July ChatGPT report. No model-calling eval ran. No product code changed, so there is no deploy.

Out of scope: the SCF pair due 2027-01-11. A free probe on 2026-12-26 showed no change (SCF #46 still in
award distribution, no open window). Those facts are expected to move in January, so the Jan 10
follow-up stands.

## Lanes

| Lane | Agent | Write set |
|---|---|---|
| A, then integration | Claude Fable | Bounty and fee cases; compile and register |
| B | Claude Fable | Liquid staking, DEX, NFT marketplace and lending cases |
| C | Claude Fable | LOBSTR, build target and Axelar cases |
| Review | Codex Sol (read-only) | None |

The lead read two Raven answers during the ChatGPT check, so the lead edited no golden.

## Ledger

| Case | Result | What moved |
|---|---|---|
| `q-scf-sdf-bug-bounty` | Corrected | The policy's rewards and scope did not change. Review found an older error: the answer gave the special cap for critical blockchain bugs as the ordinary critical reward. The policy also describes the carveout assets in two different ways; recorded as disputed. |
| `q-scf-audit-bank` | Not edited | Its bounty statement still holds. |
| `q-pc-practical-fee-setting` | Unchanged | Base fee still 100 stroops. |
| `q-eco-lobstr-wallet` | Corrected | LOBSTR added Bitcoin in December 2026. |
| `q-sor-build-target-wasm32v1` | Corrected | The setup page no longer says to reinstall the target after a Rust update. |
| `q-defi-bridge-evm-to-stellar-axelar` | Corrected | Allbridge Core lists Stellar again, over CCTP and NEAR Intents. |
| `q-defi-blend-alternatives` | Corrected | Templar launched Precept on 2026-11-09; Slender appears closed. |
| `q-eco-dex-saturation` | Corrected | Curve has been on mainnet since 2026-10-29. |
| `q-defi-liquid-staking-whitespace` | Date only | The dated negative still holds. |
| `q-eco-nft-marketplace-whitespace` | Date only | Still disputed. |

**ChatGPT check: not reproduced.** In July ChatGPT reported that a broad `execute` call was blocked by a
safety filter. Two broad questions in new chats (model shown as 6.2 Sol High) both finished with cited
answers and no block. Worker logs show no failed `execute` in that window. Two prompts cannot
rule out an occasional block.

**New finding:** `sd-115`. The Setup page allows Rust 1.91.0, but the Stellar CLI refuses that version.

Filed upstream with owner approval as [stellar-docs #3392](https://github.com/stellar/stellar-docs/issues/3392).

## Review

Codex Sol requested changes three times. All findings were checked against primary sources and accepted:

- **Bounty:** separate the ordinary critical range from the special cap.
- **Build target:** separate the documented Rust minimum from the version that the CLI builds with.
- **Lending:** tie the Templar credit to Precept, and credit a narrower count with a stated test.
- **Register clusters 017 and 095:** two notes were too absolute, including on pool-share trustline
  reserves. No member case was wrong.
- **`sd-115`:** limit the compatibility claim to the CLI check and the versions tested.

After the revisions, Codex Sol approved the round on 2026-12-26.

## Outcome

Nine cases were re-verified and 11 reopened register entries were closed; none is open. The new due
dates fall between 2027-02-17 and 2027-03-26. `eval:qa:lint -- --stale --enforce-floors`, the register
check and the sentinels pass.
