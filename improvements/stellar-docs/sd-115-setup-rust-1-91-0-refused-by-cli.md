---
id: sd-115
service: stellar-docs
status: reported-upstream
discovered: 2026-12-26
upstreamTitle: "Setup page allows Rust 1.91.0, but stellar contract build refuses that version"
evidence:
  - "2026-12-26 GET https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup.md returned HTTP 200. Line 56 says contracts require \"Rust toolchain `v1.91.0` or higher\" with soroban-sdk 30."
  - "stellar-cli v30.1.0 (latest release, 2026-12-15), cmd/soroban-cli/src/commands/contract/build.rs: lines 872-876 return an error when the Rust version equals 1.91.0. The message at line 235 is \"use a rust version other than 1.81, 1.82, 1.83 or 1.91.0 to build contracts\". The main branch has the same check."
  - "rs-soroban-sdk v30.1.0 Cargo.toml line 20 sets rust-version = \"1.91.0\", so the SDK accepts the version that the CLI refuses."
  - "2026-12-26 local run, stellar-cli 30.0.1, minimal contract crate: `stellar contract build` succeeds on Rust 1.91.1 and 1.93.0. With a rustc wrapper that reports 1.91.0, it stops with the message above. No real 1.91.0 toolchain was installed."
  - upstream issue filed 2026-12-26: https://github.com/stellar/stellar-docs/issues/3392
---

## Finding

The smart contract setup page says that Rust `v1.91.0` or higher works with `soroban-sdk` 30.
`stellar contract build` refuses exactly `1.91.0`. A developer who pins the documented minimum
cannot build a contract with the CLI. The check does not refuse `1.91.1` or later versions.
A minimal contract built with `1.91.1` and `1.93.0`.

## Evidence

- Page: [Setup](https://developers.stellar.org/docs/build/smart-contracts/getting-started/setup), Rust toolchain requirement.
- CLI check: [`build.rs` at v30.1.0](https://github.com/stellar/stellar-cli/blob/v30.1.0/cmd/soroban-cli/src/commands/contract/build.rs#L872-L876).
- SDK minimum: [`Cargo.toml` at v30.1.0](https://github.com/stellar/rs-soroban-sdk/blob/v30.1.0/Cargo.toml#L20).

```text
use a rust version other than 1.81, 1.82, 1.83 or 1.91.0 to build contracts (got 1.91.0)
```

## Recommendation

Change the requirement on the Setup page to Rust `v1.91.1` or higher. Alternatively, keep `v1.91.0`
and add that the Stellar CLI does not build contracts with exactly `1.91.0`.
