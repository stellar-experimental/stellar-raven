---
id: sd-081
service: stellar-docs
status: reported-upstream
discovered: 2026-11-02
upstreamTitle: "Data restoration example redeclares Api when combined with the polling helper"
evidence:
  - "Raven follow-up on the three duplicate declarations (Transaction, xdr, Api) and the fix that replaces the 2026-11-17 one posted and read back 2026-12-22 (author kalepail): https://github.com/stellar/stellar-docs/issues/2562#issuecomment-7970187986"
  - "2026-11-09 sweep (still-repro): Known partial fix in merged PR2977 persists: both copies setTimeout(30). Both live contract-restoration fences still fail TypeScript parsing TS1131/TS1128 at the empty return type; both still pass instance LedgerKey as entry and response as footprint key. Combined polling/data-restoration fences with SDK17.4.0 reproduce TS2440 Api redeclaration. Recheck: https://developers.stellar.org/docs/build/guides/archival/restore-contract-js.md; https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival.md; https://developers.stellar.org/docs/build/guides/archival/restore-data-js.md; https://developers.stellar.org/docs/build/guides/transactions/submit-transaction-wait-js.md"
  - "Raven verification of the PR 3083 fix and the remaining Api defect posted and read back 2026-11-17 (author kalepail): https://github.com/stellar/stellar-docs/issues/2562#issuecomment-6933906845"
  - "Raven partial-fix verification posted and read back 2026-11-06 (author kalepail): https://github.com/stellar/stellar-docs/issues/2562#issuecomment-6686867459"
  - "Partial fix: https://github.com/stellar/stellar-docs/pull/2977 merged 2026-11-03T16:14:21Z at d7845d6c594bfac2c1a9cbc856ccd68d92d66eb0; both deployed restoration copies now setTimeout(30). The November 2 initial evidence predates this change. Independent current residual tests: .agents/rounds/2026-11-06-remaining-sweep/cross-review.md."
  - "Successor of sd-055, which stellar/stellar-docs#2933 fixed. The sd-055 retirement review (Codex gpt-6.1-sol high, 2026-11-02, .agents/rounds/2026-11-02-upstream-followup/rv-fu-review.md section A1) found this adjacent example still broken on both deployed pages."
  - "2026-11-02 GET https://developers.stellar.org/docs/build/guides/archival/restore-contract-js.md (HTTP 200) line 69: 'function getWasmLedgerKey(entry: xdr.ContractDataEntry):  {' has an empty return type, and the imports on lines 27-36 do not import xdr. The same function is on https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival.md line 365."
  - "Same snippet: getWasmLedgerKey(instance) receives c.getFootprint(), a LedgerKey, but reads entry.val().instance().wasmHash() as if it were a ContractDataEntry. The instance ledger key holds no WASM hash. server.getLedgerEntries(...) returns a response object, and the snippet puts that response into setReadWrite([instance, wasmEntry]), where the footprint needs a LedgerKey. The restoreTx builder sets no time bounds."
  - "Reviewer harness 2026-11-02: tmp/rv-fu/fixtures/check-docs.mjs with @stellar/stellar-sdk 17.4.0 and local fixtures, no network submission; output line 'PASS adjacent contract-restoration parse failure confirmed' (sdk-check.log line 19)."
  - "2026-11-02 GET https://developers.stellar.org/docs/build/guides/archival/restore-data-js.md (HTTP 200) line 30 tells readers to reuse submitTx from https://developers.stellar.org/docs/build/guides/transactions/submit-transaction-wait-js.md, whose line 13 is 'import { Server, Api } from \"@stellar/stellar-sdk/rpc\";'. restore-data-js line 43 declares 'const { Api, assembleTransaction } = StellarRpc;'. Reviewer check tmp/rv-fu/fixtures/check-shared-types.mjs (TypeScript, the two code blocks combined) reports TS2440 'Import declaration conflicts with local declaration of 'Api'.' (evidence2/shared-types.log). Issue #2562 does not list this conflict."
  - "Pre-existing upstream report: https://github.com/stellar/stellar-docs/issues/2562 (open, filed 2026-07-07 by oceans404, a JS SDK snippet audit) lists restore-contract-js.mdx line 69 for the empty return type and the missing xdr import. It does not list the state-archival copy or the obsolete XDR access, the response-as-key footprint, or the missing time bounds."
recurrences:
  - date: 2026-12-22
    evidence: "The combined live examples were type-checked with the real @stellar/stellar-sdk 17.5.0 and TypeScript 5.9.3. The polling block alone has 0 errors. Combined with the restore-data block it reports TS2440 for Api and TS2300 for Transaction and xdr. Applying the recommended import changes gives 0 errors."
  - date: 2026-12-18
    evidence: "Both guides returned HTTP 200. PR #3315 added Transaction to restore-data.md. Combining its first TypeScript block (lines 38–51 for the reuse instructions and declarations) with submit-transaction-wait.md (imports at lines 55–56) gives TS2440 for Api and TS2300 for Transaction and xdr. TypeScript 5.9.3 checked name binding with minimal ambient declarations only."
  - date: 2026-12-16
    evidence: "The linked polling example still imports Api. The data restoration guide still redeclares Api when reusing submitTx. The contract restoration correction remains deployed."
  - date: 2026-11-09
    evidence: "Known partial fix in merged PR2977 persists: both copies setTimeout(30). Both live contract-restoration fences still fail TypeScript parsing TS1131/TS1128 at the empty return type; both still pass instance LedgerKey as entry and response as footprint key. Combined polling/data-restoration fences with SDK17.4.0 reproduce TS2440 Api redeclaration."
  - date: 2026-11-06
    evidence: "Correction after the continuation recheck: BOTH live restore examples retain the empty return type and fail TypeScript parsing; instance LedgerKey is read as an entry and the response is used as a footprint key. Both now call setTimeout(30), so the preceding sweep incorrectly retained missing time bounds. restore-data still redeclares Api imported by the polling helper. Fresh evidence: .agents/rounds/2026-11-06-remaining-sweep/docs.md and cross-review.md."
  - date: 2026-11-17
    evidence: "Partly fixed live; the finding stays open for one defect. Checked 2026-11-17 (00:20Z). The `-js` page paths now answer HTTP 307 to the unsuffixed pages: https://developers.stellar.org/docs/build/guides/archival/restore-contract.md, https://developers.stellar.org/docs/build/guides/archival/restore-data.md and https://developers.stellar.org/docs/build/guides/transactions/submit-transaction-wait.md. All four pages answer 200 (those three and https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival.md). Fixed: PR https://github.com/stellar/stellar-docs/pull/3083 (merged 2026-11-10, \"Port JS snippets to stellar-sdk v17 XDR property access\") rewrote the contract-restoration example. Both JavaScript restoration fences (restore-contract, and the second fence of state-archival) now parse. `getWasmLedgerKey(data: xdr.LedgerEntryData): xdr.LedgerKey` has a return type. The caller reads `entries[0].val` from `getLedgerEntries(instance)`, and the restore-contract fence type-checks with 0 errors against @stellar/stellar-sdk 17.4.0 (tsc, SDK installed in a scratch directory, `submitTx` declared). The state-archival fence reports only TS2304 for the `server` it assumes from elsewhere. Still reproduces: the data-restoration defect. restore-data still declares `const { Api, assembleTransaction } = StellarRpc;` and tells readers to reuse `submitTx` from submit-transaction-wait, whose fence has `import { Api, Server } from \"@stellar/stellar-sdk/rpc\";`. The two fences combined in one module report `TS2440: Import declaration conflicts with local declaration of 'Api'.` with SDK 17.4.0. Issue https://github.com/stellar/stellar-docs/issues/2562 is open and holds no reply after Raven's 2026-11-06 comment."
---

## Finding

The data-restoration guide tells readers to reuse `submitTx` from the polling guide.
That guide imports `Api` from `@stellar/stellar-sdk/rpc`. The data-restoration
code then declares `const { Api, assembleTransaction } = StellarRpc;`. TypeScript reports
`TS2440` for `Api` and `TS2300` for the duplicate `Transaction` and `xdr` imports when a
reader combines the two code blocks.

## Evidence

The `-js` page paths now answer HTTP 307 to these pages:

- [restore-contract](https://developers.stellar.org/docs/build/guides/archival/restore-contract)
- [restore-data](https://developers.stellar.org/docs/build/guides/archival/restore-data)
- [submit-transaction-wait](https://developers.stellar.org/docs/build/guides/transactions/submit-transaction-wait)
- [state-archival](https://developers.stellar.org/docs/learn/fundamentals/contract-development/storage/state-archival)

Fixed on 2026-11-17. `getWasmLedgerKey(data: xdr.LedgerEntryData): xdr.LedgerKey` has a return
type. The caller reads `entries[0].val` from `getLedgerEntries(instance)`. The footprint holds two
`LedgerKey` values. Each fence parses, and the restore-contract fence has 0 type errors with SDK
17.4.0.

On 2026-12-18 the deployed Markdown still declared `Api` twice and duplicated `Transaction` and
`xdr` imports when combined (PR #3315 added `Transaction` to `restore-data.md`).

```typescript
// submit-transaction-wait.md, lines 55-56
import { Transaction, xdr } from "@stellar/stellar-sdk";
import { Api, Server } from "@stellar/stellar-sdk/rpc";
// restore-data.md, lines 45, 49, 51
import { Transaction } from "@stellar/stellar-sdk";
import { xdr } from "@stellar/stellar-sdk";
const { Api, assembleTransaction } = StellarRpc;
```

Combining both blocks in one module produces `TS2440` for `Api` and `TS2300` for `Transaction`
and `xdr` (checked on 2026-12-18 against TypeScript 5.9.3 name binding with minimal ambient
declarations; the earlier SDK 17.4.0 check reported `TS2440` for `Api`).

On 2026-12-22 the combined blocks were type-checked with `@stellar/stellar-sdk` 17.5.0 and
TypeScript 5.9.3: 5 errors (`TS2300` at both imports of `Transaction` and of `xdr`, `TS2440` for
`Api`), 4 with only the 2026-11-17 fix, and 0 with all three names removed from the restore-data
block. The duplicates arrived separately: PR #3194 added `xdr` to the `submitTx` helper and PR
#3315 added `Transaction` to `restore-data.md`. The follow-up comment of 2026-12-22 on issue
#2562 reports this.

Not raised upstream: the restore-contract block combined with the helper reports 8 errors on
four names (`xdr`, `Api`, `Server`, `server`). That block creates its own server and reads as a
standalone example.

## Recommendation

In `restore-data`, remove `Api` from the local declaration. Use this line:

```typescript
const { assembleTransaction } = StellarRpc;
```

Also remove `Transaction` and `xdr` from the imports in `restore-data` when combining the
examples. Reuse all three bindings from the polling guide.
