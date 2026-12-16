---
id: sk-022
service: skills
status: reported-upstream
discovered: 2026-09-04
upstreamTitle: OpenZeppelin upgrade skill teaches retired derive APIs as current
evidence:
  - "2026-12-16 https://github.com/OpenZeppelin/openzeppelin-skills/pull/18 updates the upgrade instructions and removes the obsolete derive example from setup. It awaits review. The default branch at f82d2d95 still teaches the retired API."
  - 2026-09-17 routing-audit baseline artifact 2026-09-17T01-33-03-variantA.json (sha256 ef988d64c2070f98196f2981d7028d66158492a85745be558c1c4e0bbf08afa0), row q-soroban-oz-upgradeable-macro, again reads pin 6f215af and presents retired derive/Internal APIs as current. Live upstream main still hashes 80f565dbf623c2c0ca400c0591023f91ede9f314d487dabd255a449a83579b71; issue 16 remains open.
  - 2026-09-08 fresh main read reproduced the retired guidance; SHA-256 80f565dbf623c2c0ca400c0591023f91ede9f314d487dabd255a449a83579b71. A minimal `cargo check` against `stellar-contract-utils` 0.7.2 failed with unresolved `UpgradeableMigratable` and no `Upgradeable` derive macro. The current upgradeable page teaches direct trait implementation; rendered SHA-256 3e127e2a4f358c9b06b0ee3a4a45959a67cb65f1c1c628c36df2dea9f38d3129.
  - 2026-09-04 source read of https://raw.githubusercontent.com/OpenZeppelin/openzeppelin-skills/6f215af60eb60017ab1a933ce9d22a479cd42b26/skills/upgrade-stellar-contracts/SKILL.md; SHA-256 80f565dbf623c2c0ca400c0591023f91ede9f314d487dabd255a449a83579b71. Commit 6f215af is the current main head and the pin in ecosystem-skills/MANIFEST.json. The file recommends #[derive(Upgradeable)] and #[derive(UpgradeableMigratable)] and the UpgradeableInternal and UpgradeableMigratableInternal traits.
  - 2026-09-04 live read of https://docs.openzeppelin.com/stellar-contracts/utils/upgradeable; SHA-256 55a9d1f04749cb3af95eca77d659b8ddcdd0bb276be63a8e4acefa639ebaaeb0. The page defines the Upgradeable trait and UpgradeableClient, says to implement the trait directly with #[contractimpl], and has a section titled "Why There Is No Migratable Trait".
  - 2026-09-04 source read of https://github.com/OpenZeppelin/stellar-contracts/commit/e7722e4923accfd754991a56b3226e0a834c27a1 (pull request 585, merged 2026-02-26) removed the derive macros and the internal traits. packages/macros/src/lib.rs at tag v0.6.0 (2026-01-09) still defines them; the same file at tag v0.7.0 (2026-04-03) does not.
  - eval/qa/results/2026-09-04T05-40-51-variantA.json row q-soroban-oz-upgradeable-macro read the skill at pin 6f215af through codemode.skill.read, repeated the derive macros as the current API, and received a wrong verdict. The artifact is a stopped mixed-upstream diagnostic; the skill source is unaffected by that stop.
  - eval/qa/corpus/battery/soroban/q-soroban-oz-upgradeable-macro.json already lists the retired derives as an avoid trap after its 2026-08-27 live re-check; no golden change is needed.
  - .agents/rounds/2026-09-03-truth-maintenance/upstream-docs-findings-terra.md records the dated recheck
  - upstream issue filed 2026-09-09: https://github.com/OpenZeppelin/openzeppelin-skills/issues/16
probe:
  type: http-text
  url: https://raw.githubusercontent.com/OpenZeppelin/openzeppelin-skills/main/skills/upgrade-stellar-contracts/SKILL.md
  expect:
    status: 200
    contains:
      - "#[derive(UpgradeableMigratable)]"
recurrences:
  - date: 2026-11-20
    evidence: "npm run improvements:probes: GET OpenZeppelin/openzeppelin-skills main upgrade-stellar-contracts/SKILL.md HTTP 200 still contains #[derive(UpgradeableMigratable)]."
  - date: 2026-11-09
    evidence: "2026-11-09T20:30:57Z fresh OpenZeppelin/openzeppelin-skills main 584262af upgrade skill HTTP 200 still recommends both derives and both Internal traits in description, usage, access-control, metadata, and checklist prose. Current upgradeable docs still teach direct trait implementation and explain Why There Is No Migratable Trait; fresh stellar-contracts main c98fb341 macro source has no upgrade derives. Issue 16 and related description issue 14 are open with no comments."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: Fresh OZ upgrade skill versus current upgradeable docs/macros/trait source — Derive Upgradeable/Migratable and Internal traits still recommended; current docs directly implement trait and explain no Migratable trait; current macros lack those derives. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row sk-022."
  - date: 2026-10-09
    evidence: "Current OpenZeppelin skill main remains 6f215af60eb60017ab1a933ce9d22a479cd42b26. Its SHA-256 remains 80f565dbf623c2c0ca400c0591023f91ede9f314d487dabd255a449a83579b71. The skill still recommends retired derive and Internal APIs. Current documentation and contract-utils source teach direct Upgradeable implementation. The v0.7.2 macros source has no upgrade derives. The prior removal timeline remains unchanged."
---

## Finding

The `upgrade-stellar-contracts` skill teaches `#[derive(Upgradeable)]`, `#[derive(UpgradeableMigratable)]`,
`UpgradeableInternal`, and `UpgradeableMigratableInternal` as the current OpenZeppelin API.

OpenZeppelin Stellar Contracts removed those derive macros and internal traits on 2026-02-26 in pull request 585.
The `packages/macros` crate at v0.6.0 still defines them. The crate at v0.7.0 and later does not.
The current release line ships only the `Upgradeable` trait, its `UpgradeableClient`, and free helper functions.

The current documentation instructs implementors to implement `Upgradeable` directly with `#[contractimpl]`.
It also states that there is no Migratable trait.
The skill therefore teaches retired APIs as current.

## Evidence

- [Skill source](https://github.com/OpenZeppelin/openzeppelin-skills/blob/6f215af60eb60017ab1a933ce9d22a479cd42b26/skills/upgrade-stellar-contracts/SKILL.md) repeats the retired derive claim in seven places: description item (2), the module component table, "Upgrade only", "Upgrade and migrate", "Access Control", "Version tracking", and the last testing checklist item.
- [Current upgradeable docs](https://docs.openzeppelin.com/stellar-contracts/utils/upgradeable) define `Upgradeable` and `UpgradeableClient`, teach direct `#[contractimpl]` implementation with `upgradeable::upgrade()`, explain why there is no `Migratable` trait, and describe eager, lazy, and atomic migration patterns.
- [v0.7.2 macro source](https://github.com/OpenZeppelin/stellar-contracts/blob/v0.7.2/packages/macros/src/lib.rs) defines no upgrade derive macros (removed 2026-02-26 in PR 585; the skill last changed 2026-03-04). A minimal `cargo check` against `stellar-contract-utils` 0.7.2 fails with unresolved `UpgradeableMigratable` and no `Upgradeable` derive macro.

## Recommendation

Replace the derive-macro and internal-trait guidance with the documented `Upgradeable` trait flow.
Show `impl Upgradeable for Contract` with `#[contractimpl]` and a call to `upgradeable::upgrade()`.
Remove `UpgradeableMigratable`, `UpgradeableInternal`, and `UpgradeableMigratableInternal`.

Keep the `Upgrader` example. It already uses `UpgradeableClient`.
Describe migration as the documented explicit patterns and link the current upgradeable page.
State that atomic upgrade-and-migrate requires an auxiliary `Upgrader` contract.

Update every location that repeats the derive claim, including the description item (2).
Re-verify the SEP-49 version-metadata claim against the current crate, because the skill attributes it to the removed macros.
`sk-015` already asks for a description change in its open issue; one description edit can serve both findings.
That related work is https://github.com/OpenZeppelin/openzeppelin-skills/issues/14.
