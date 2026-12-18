---
id: sd-070
service: stellar-docs
status: fixed-upstream
discovered: 2026-11-02
upstreamTitle: Storage migration guide says an added Option field always traps; soroban-sdk 28 reads it as None
evidence:
  - "2026-12-18T16:52:44.959Z GET https://developers.stellar.org/docs/build/guides/storage/migrate-contract-storage.md returned HTTP 200, SHA-256 86d442c856eea3ed2f2303e9c9b34785cfd9ef2a4b463eed50daf0a8f327718e. Commits 34052b3e via #3315 and 7c896e13 via #3332 shipped independently of open draft #2763."
  - "2026-11-09 sweep (still-repro): Migration guide still says added Option field traps UnexpectedSize with no SDK28/CAP86 qualifier. SDK v28 release notes expressly permit missing Option fields as None and ignore extra fields; CAP86 remains Protocol28. Draft2763 remains unchanged since August18, BLOCKED/REVIEW_REQUIRED; historical checks successful. Recheck: https://developers.stellar.org/docs/build/guides/storage/migrate-contract-storage.md; https://raw.githubusercontent.com/stellar/stellar-protocol/master/core/cap-0086.md"
  - 2026-11-02T17:17:27Z GET https://developers.stellar.org/docs/build/guides/storage/migrate-contract-storage returned HTTP 200 with "This traps with Error(Object, UnexpectedSize). The Soroban host validates the field count of the XDR-encoded value against the type definition before returning anything to the contract."; the page has no "v28", "CAP-86", or "CAP-0086" text
  - stellar/stellar-docs main 7cb5e8a492706d2ae95bbb14be737fbf96100058 docs/build/guides/storage/migrate-contract-storage.mdx lines 328-331
  - stellar/rs-soroban-sdk release v28.0.0 notes "A contracttype struct can be read from stored data with extra or missing fields (CAP-86). A field missing from the map reads as None if it is an Option, and errors otherwise ... An Option field can now be added or removed without migrating everything already stored." (rs-soroban-sdk PR 2006)
  - stellar/stellar-protocol master core/cap-0086.md "Host functions for sparse Symbol-keyed map creation and unpacking", Status Final, Protocol version 28
  - 2026-11-02 crates.io soroban-sdk max stable version 29.0.1
  - 2026-11-02 pre-existing upstream PR https://github.com/stellar/stellar-docs/pull/2763 (open draft, opened 2026-08-18 by leighmcculloch) proposes this fix; Raven did not file a separate issue
  - golden cases q-soroban-storage-migration and q-soroban-upgradeable-storage-compat (golden audit pass 2, 2026-11-02)
recurrences:
  - date: 2026-11-09
    evidence: "Migration guide still says added Option field traps UnexpectedSize with no SDK28/CAP86 qualifier. SDK v28 release notes expressly permit missing Option fields as None and ignore extra fields; CAP86 remains Protocol28. Draft2763 remains unchanged since August18, BLOCKED/REVIEW_REQUIRED; historical checks successful."
  - date: 2026-11-06
    evidence: "Live migration guide still says added Option c traps UnexpectedSize without SDK28/CAP86 qualifier. Draft2763 open unchanged sinceAug18; historical checks green, review-required. Exact URLs and upstream state: .agents/rounds/2026-11-05-truth-maintenance/docs.md, row sd-070"
---

## Finding

The storage migration guide originally said that reading a stored `DataV1` as a `DataV2` with an added
`Option` field traps with `Error(Object, UnexpectedSize)`. The guide gave no version scope.

Since Protocol 28 (CAP-86) and soroban-sdk 28, a `contracttype` struct can read stored data with
missing or extra fields. A missing `Option` field reads as `None`. A missing required field
such as a `bool` still gives an error.

This could lead readers to build a full versioned migration for a change that the current SDK handles directly.

The old behavior is still true for contracts built with
soroban-sdk before 28.

## Evidence

On 2026-12-18 the live guide (lines 17, 31, and 332–344) shows that soroban-sdk 28+ reads
an added `c: Option<i64>` as `None` on old data and fails with `ConversionError` on a missing
required `bool`. Line 344 states: "Before `soroban-sdk` 28, a missing field and a stored field
that the struct lacks were both errors." Line 363 covers the `try_from_val` fallback, and line
365 covers the reverse conversion (`DataV2` read as `DataV1`).

The soroban-sdk v28.0.0 release notes say: "A field missing from the map reads as `None` if it is
an `Option`, and errors otherwise, and a map key that is not a field of the struct is ignored and
dropped, where both used to panic." CAP-0086 is Final for Protocol 28.

## Recommendation

Shipped upstream in #3315 (`34052b3e`) and #3332 (`7c896e13`): the guide now scopes the
missing/extra-field error to soroban-sdk before 28, documents that soroban-sdk 28 and later
reads a missing `Option` field as `None`, and shows a missing required field failing. No
further docs change is requested. Pending: owner approval to post the resolution comment on
[draft #2763](https://github.com/stellar/stellar-docs/pull/2763).
