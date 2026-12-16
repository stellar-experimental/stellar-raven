---
id: sd-035
service: stellar-docs
status: reported-upstream
discovered: 2026-07-11
upstreamTitle: Replace legacy Wallets Kit v1 references in current tutorials
evidence:
  - "2026-12-16 https://github.com/stellar/stellar-docs/pull/3234 awaits review. It corrects the callout and pins tutorial links to the v1 BasicPay revision a27a0a59894a8bd10cd6eda703f74664f56b9c4d. It leaves the v2 tutorial migration outstanding."
  - "2026-11-09 sweep (still-repro): Tutorial still pins the dotted npm package to @^1 and explicitly teaches new StellarWalletsKit(...). Maintained Kit README uses static StellarWalletsKit.init with defaultModules(). The deployed stopgap is not the durable joint tutorial/BasicPay v2 migration. Recheck: https://developers.stellar.org/docs/build/apps/example-application-tutorial/overview.md; https://raw.githubusercontent.com/Creit-Tech/Stellar-Wallets-Kit/main/README.md"
  - re-verified 2026-07-14: docs/build/apps/example-application-tutorial/overview.mdx installs @creit.tech/stellar-wallets-kit (line 199) and lists it in Vite ssr.noExternal (line 254)
  - premise correction 2026-07-27: the maintainer corrected this record on https://github.com/stellar/stellar-docs/issues/2609#issuecomment-5035729421 - the dotted npm scope is not legacy-v1-only; npm dist-tag latest is 2.5.0 (published 2026-06-29), which is exactly why an unpinned install broke against v1 tutorial code
  - upstream stopgap https://github.com/stellar/stellar-docs/pull/2659 merged 2026-07-21 pins the tutorial install to @^1; the issue stays open for the durable v2 migration of this tutorial and stellar/basic-payment-app in lockstep
  - re-verified 2026-07-15: the former Spanish dapp-frontend translation no longer exists on main, so its stale Wallets Kit section is resolved by removal; the English Example Application tutorial still contains the legacy package scope
  - re-verified 2026-07-14: the English docs/build/apps/dapp-frontend.mdx has no @creit, allowAllModules, or StellarWalletsKit reference; the former tools/developer-tools/wallets page is link-out only and is not evidence for this finding
  - current maintainer sources: JSR lists @creit-tech/stellar-wallets-kit 2.5.0 as latest (published 2026-06-29), and the current kit README/init guide uses static StellarWalletsKit.init with defaultModules
  - independent Fable review in Solo scratchpad 639 re-ran the sources and identified the original tools/wallets claim as false while confirming these tutorial/translation residuals
  - upstream issue filed 2026-07-14: https://github.com/stellar/stellar-docs/issues/2609
  - narrowed residual posted and read back 2026-07-15: https://github.com/stellar/stellar-docs/issues/2609#issuecomment-4982273197
  - premise correction acknowledged upstream 2026-07-27: https://github.com/stellar/stellar-docs/issues/2609#issuecomment-5091976739
recurrences:
  - date: 2026-12-16
    evidence: "The deployed overview still installs @creit.tech/stellar-wallets-kit@^1 and says BasicPay uses v1. stellar/basic-payment-app at 1a91deefb5a20a70ce3db70b8f42167490c1ac81 already requires ^2.7.0 and calls StellarWalletsKit.authModal()."
  - date: 2026-11-09
    evidence: "Tutorial still pins the dotted npm package to @^1 and explicitly teaches new StellarWalletsKit(...). Maintained Kit README uses static StellarWalletsKit.init with defaultModules(). The deployed stopgap is not the durable joint tutorial/BasicPay v2 migration."
  - date: 2026-11-06
    evidence: "Live tutorial still pins @^1 and explicitly teaches new StellarWalletsKit(...). Stopgap deployed, durable joint v2 migration absent. Exact URLs and upstream state: .agents/rounds/2026-11-05-truth-maintenance/docs.md, row sd-035"
  - date: 2026-08-11
    evidence: live main source keeps the @^1 pin and explicitly says the tutorial uses new StellarWalletsKit(...) until the joint v2 migration. Issue #2609 remains open; the latest maintainer comment is ElliotFriend's 2026-07-21 stopgap note. PR #2659 remains merged with all recorded checks successful and kaankacar approval.
---

## Finding

The Example Application tutorial pins Wallets Kit v1 and says the companion BasicPay app uses v1.
BasicPay already uses v2. Readers who combine the examples encounter incompatible initialization APIs.

## Evidence

On 2026-12-16, the [tutorial](https://developers.stellar.org/docs/build/apps/example-application-tutorial/overview)
still installed `@creit.tech/stellar-wallets-kit@^1` and described `new StellarWalletsKit(...)`.
The [BasicPay dependencies](https://github.com/stellar/basic-payment-app/blob/1a91deefb5a20a70ce3db70b8f42167490c1ac81/package.json)
specify `^2.7.0`. Its [wallet component](https://github.com/stellar/basic-payment-app/blob/1a91deefb5a20a70ce3db70b8f42167490c1ac81/src/lib/components/WalletKitComponent.svelte)
calls `StellarWalletsKit.authModal()`.

## Recommendation

Review the callout and source pin in PR #3234. Keep the tutorial's v1 pin until its examples use the
same v2 initialization and wallet selection APIs as BasicPay. Update the install command and
examples together.
