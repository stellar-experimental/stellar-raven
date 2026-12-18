---
id: sd-114
service: stellar-docs
status: reported-upstream
discovered: 2026-11-20
upstreamTitle: "Docs search omits the Stellar Transaction page for contract ID derivation queries"
evidence:
  - "2026-11-20 POST https://api.mintlify.com/discovery/v1/search/stellardevelopmentfoundation with {\"query\": \"how is a Soroban contract ID derived\", \"pageSize\": 50} returned HTTP 200 and 40 sections. None is from /docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction. Top hits include /docs/build/guides/transactions/signing-soroban-invocations (#1) and /docs/learn/migrate/evm/smart-contract-deployment (#2). /docs/tokens/stellar-asset-contract ranked 31st."
  - "Same day, same endpoint, {\"query\": \"how is a Soroban contract ID calculated from deployer address and salt\", \"pageSize\": 50} returned HTTP 200 and 35 sections. None is from /docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction. Top hits are /docs/build/smart-contracts/example-contracts/deployer (#1) and /docs/build/guides/conventions/deploy-contract (#2). Neither states the SHA-256 or HashIDPreimage formula. /docs/tokens/stellar-asset-contract ranked 14th."
  - "Same day, same endpoint, {\"query\": \"Soroban contract ID derivation sha256 network identifier\", \"pageSize\": 50} returned HTTP 200 and 50 sections. Top hit is /docs/learn/migrate/evm/smart-contract-deployment. /docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction ranked 16th (15th in Raven stellarDocs.search_docs after excluding /meetings/), and /docs/tokens/stellar-asset-contract ranked 47th."
  - "Same day, same endpoint: {\"query\": \"contract ID preimage network ID\", \"pageSize\": 50} returned 50 sections with stellar-transaction 19th and stellar-asset-contract 32nd. {\"query\": \"how are Soroban contract addresses derived\", \"pageSize\": 50} returned 46 sections with stellar-transaction 36th and stellar-asset-contract 21st."
  - "Same day, same endpoint, bare XDR symbol controls ranked /docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction 1st and /docs/tokens/stellar-asset-contract 3rd: {\"query\": \"contractIDPreimage\", \"pageSize\": 50} (50 sections) and {\"query\": \"HOST_FUNCTION_TYPE_CREATE_CONTRACT\", \"pageSize\": 50} (50 sections)."
  - "2026-11-20 GET https://developers.stellar.org/docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction.md returned HTTP 200. Under ### InvokeHostFunctionOp -> #### Function -> item 3 (HOST_FUNCTION_TYPE_CREATE_CONTRACT), it defines ContractIDPreimage (CONTRACT_ID_PREIMAGE_FROM_ADDRESS and CONTRACT_ID_PREIMAGE_FROM_ASSET). It also states the SHA-256 formula over HashIDPreimage (ENVELOPE_TYPE_CONTRACT_ID) with networkID. That block has no dedicated heading."
  - "All queries also ran through Raven stellarDocs.search_docs (hitsPerPage 20). All five natural derivation queries omit both pages from the top 10. Both bare XDR symbol queries rank stellar-transaction 1st. Raven path scoping does not hide the page."
  - upstream issue filed 2026-11-20: https://github.com/stellar/stellar-docs/issues/3170
  - "2026-11-23 upstream state check: open fix PR https://github.com/stellar/stellar-docs/pull/3171 (linked 2026-11-20, 8/8 checks passing, review required); keep active until deployed and Discovery ranking is re-verified."
  - "2026-11-27 upstream state: https://github.com/stellar/stellar-docs/pull/3171 merged 2026-11-24T16:59:21Z as 386b7d333e509b56cd504c5a171a7ab3669c1086 (four files). https://github.com/stellar/stellar-docs/issues/3170 closed as completed at 2026-11-24T16:59:23Z. Inbound handoff https://github.com/stellar-experimental/stellar-raven/issues/571 reports the content change and says it did not check search ranking. Closure did not resolve the finding: the primary trigger still reproduces (see recurrences, 2026-11-27)."
  - "2026-11-27T22:07:31Z content re-check, all HTTP 200. .../contract-interactions/stellar-transaction.md (40,736 bytes) serves the heading \"#### Contract ID derivation\" at line 626, the sentence \"Contract ID derivation is deterministic.\" at line 628, and the HashIDPreimage / ENVELOPE_TYPE_CONTRACT_ID formula at lines 649 to 666; the old text \"The final contract identifier is created by computing SHA-256\" is absent. /docs/build/smart-contracts/example-contracts/deployer.md (line 141), /docs/build/guides/conventions/deploy-contract.md (line 107), and /docs/tokens/stellar-asset-contract.md (line 53) each link #contract-id-derivation. The Recommendation's heading and links are deployed."
recurrences:
  - date: 2026-12-18
    evidence: "After PRs #3311 and #3327, two raw Discovery runs (HTTP 200) ranked Example SDK Usage 34/44 for the primary query and Authorization Data 38/45 for the contract addresses query. Neither returned Contract ID derivation. Deployer address and salt dropped from 4th to 6/34 for that section. SHA-256 and preimage variants ranked the page 2nd and 1st respectively, and both XDR symbol controls ranked it 1st. The primary top-five check still fails."
  - date: 2026-12-16
    evidence: "Raw Discovery, pageSize 50, HTTP 200. The primary query omits stellar-transaction from all 41 sections. The contract addresses query ranks the page 36th of 46. Deployer and salt, SHA-256 and preimage variants rank the page 4th, 2nd and 1st respectively. Both symbol controls rank it first. The heading and three links from PR #3171 remain live."
  - date: 2026-11-27
    evidence: "Partly fixed; the primary trigger still reproduces. 2026-11-27T22:11:59Z to 22:12:02Z, POST https://api.mintlify.com/discovery/v1/search/stellardevelopmentfoundation with pageSize 50, each HTTP 200; two earlier runs at 22:07:49Z and 22:08:01Z gave the same ranks. Still failing, 2 of 5 natural queries: \"how is a Soroban contract ID derived\" returned 40 sections with none from /docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction (top hits unchanged: /docs/build/guides/transactions/signing-soroban-invocations 1st, /docs/learn/migrate/evm/smart-contract-deployment 2nd; /docs/tokens/stellar-asset-contract 32nd; the deployer and deploy-contract pages absent); \"how are Soroban contract addresses derived\" returned 46 sections with stellar-transaction 36th through its \"Authorization Data\" section and the \"Contract ID derivation\" section absent (deploy-contract 15th, deployer 22nd, stellar-asset-contract 20th). Improved, 3 of 5: \"how is a Soroban contract ID calculated from deployer address and salt\" ranks the \"Contract ID derivation\" section 4th of 35 (absent on 2026-11-20); \"Soroban contract ID derivation sha256 network identifier\" ranks it 2nd of 50 (was 16th); \"contract ID preimage network ID\" ranks it 1st of 50 (was 19th). Controls unchanged: \"contractIDPreimage\" (50 sections) and \"HOST_FUNCTION_TYPE_CREATE_CONTRACT\" (49 sections) rank stellar-transaction 1st and stellar-asset-contract 3rd. The index holds the new section, so this is ranking, not a stale index. The Recommendation's acceptance check (top 5 for \"how is a Soroban contract ID derived\") fails. Not re-run through Raven stellarDocs.search_docs."
---

## Finding

Docs search omits or buries `/docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction`
for natural questions about Soroban contract ID derivation. That page is the one canonical docs
page that defines the full derivation formula. It specifies `ContractIDPreimage`, `HashIDPreimage`,
`ENVELOPE_TYPE_CONTRACT_ID`, and the SHA-256 hash with `networkID`.

On 2026-12-18 both `how is a Soroban contract ID derived` and `how are Soroban contract
addresses derived` returned other sections of the page outside the top five. Only the SHA-256
and preimage variants and the two exact XDR symbols still found the page in the top five.

## Evidence

On 2026-12-18 (after PRs #3311 and #3327; the earlier `/docs/learn/migrate/evm/smart-contract-deployment`
hit now redirects to `/docs/learn/migrate/evm/background/smart-contract-deployment`), the following
Discovery queries used `pageSize: 50`. Ranks count raw sections before Raven filters the results.

```sh
curl -sS -X POST https://api.mintlify.com/discovery/v1/search/stellardevelopmentfoundation \
  -H "Authorization: Bearer $MINTLIFY_ASSISTANT_API_KEY" -H 'Content-Type: application/json' \
  -d '{"query":"how is a Soroban contract ID derived","pageSize":50}'
# stellar-transaction "Example SDK Usage" at rank 34 of 44 ("Contract ID derivation" absent)

curl -sS -X POST https://api.mintlify.com/discovery/v1/search/stellardevelopmentfoundation \
  -H "Authorization: Bearer $MINTLIFY_ASSISTANT_API_KEY" -H 'Content-Type: application/json' \
  -d '{"query":"how is a Soroban contract ID calculated from deployer address and salt","pageSize":50}'
# stellar-transaction "Contract ID derivation" at rank 6 of 34 (was 4 of 35 on 2026-12-16)

curl -sS -X POST https://api.mintlify.com/discovery/v1/search/stellardevelopmentfoundation \
  -H "Authorization: Bearer $MINTLIFY_ASSISTANT_API_KEY" -H 'Content-Type: application/json' \
  -d '{"query":"Soroban contract ID derivation sha256 network identifier","pageSize":50}'
# stellar-transaction at rank 2 of 50 (preimage query at rank 1)

curl -sS -X POST https://api.mintlify.com/discovery/v1/search/stellardevelopmentfoundation \
  -H "Authorization: Bearer $MINTLIFY_ASSISTANT_API_KEY" -H 'Content-Type: application/json' \
  -d '{"query":"contractIDPreimage","pageSize":50}'
# stellar-transaction at rank 1 of 50 (HOST_FUNCTION_TYPE_CREATE_CONTRACT also rank 1)
```

The [Contract ID derivation](https://developers.stellar.org/docs/learn/fundamentals/contract-development/contract-interactions/stellar-transaction#contract-id-derivation)
section now has its own heading. The deployer example, deploy-contract guide and Stellar Asset
Contract page all link to it.

## Recommendation

Investigate how Discovery ranks natural derivation questions against this section. Verify that
`how is a Soroban contract ID derived` returns the section in the first five results.
