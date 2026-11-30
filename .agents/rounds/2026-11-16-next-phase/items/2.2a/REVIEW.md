# 2.2a plan review

(Lead's note: quotations of proposed golden text in findings 1, 5 and 6 were replaced by
descriptions before commit, per the case-text rule; the findings are unchanged.)

Reviewer: Claude Fable tier (`claude-fable-5-2`), high, read-only. Reviewed
[PLAN.md](PLAN.md) against PRESTAGE sections 1, 5, 6, 7, the `golden-truth` skill, the case file and
the QA lint code. No paid or model-calling tool, no subagents, no other case file opened.

**Verdict: outcome and write set are right; 2 blocking, 4 should, 4 nit.** The outcome ("page lists
Mainnet Protocol 30" → pin), the quarter `reverifyBy` 2027-02-08, the sentinel id and pattern, the
close-none register handling and the gate list all match PRESTAGE.

Live re-check, 2026-11-30 06:04–06:10Z, all agree with the plan's State section: Horizon root
`current_protocol_version` 30 (ledger 65746513); page heading `## Protocol 30 (Mainnet, November 23, 2026)`
with Core `30.0.0`, Rust SDK `29.0.1`, CLI `30.0.1`, RPC `v30.0.1`, Horizon `v30.0.1`; GitHub latest
core v30.0.0, rpc v30.0.1, horizon v30.0.1, cli v30.0.1, rs-soroban-sdk v30.0.0 (2026-11-24T02:45:15Z);
crates.io `max_stable_version` 30.0.0; Bell guide "Mainnet upgrade vote (complete; Mainnet is on
Protocol 30)" and "Rust SDK (Soroban) 30.0.0-rc.1"; #3189 merged; #3198 open, unassigned, no linked PR.

## Findings

1. **blocking — the answer's "after that row was set" is false.** PLAN.md:49-50 says soroban-sdk
   30.0.0 became stable on November 24, 2026, after the page row was set. `gh pr view 3189
   -R stellar/stellar-docs`: the one commit is authored 2026-11-23T20:21:32Z, `mergedAt`
   2026-11-24T17:04:16Z. rs-soroban-sdk v30.0.0 was published 2026-11-24T02:45:15Z. The row reached
   the page about 14 hours after the stable release; only the pull request was written before it.
   **Fix:** drop the clause; state only the stable release date and that it is the first stable SDK
   with the Protocol 30 features. Put the written-before, merged-after
   timing in `truth.notes`. Extend corroboration row (4) to cover "has the Protocol 30 features":
   B, v30.0.0 release notes "### Protocol 30 — CAP-0084 • Muxed Contracts … CAP-0087 • ML-DSA
   signature verification"; B, #3189 body "SDK 29 has no Protocol 30 features".

2. **blocking — PLAN.md states a per-entry closure reason in a file that gets committed.**
   PLAN.md:86-88 says why each of the two entries stays open. The 2.1 item folder is tracked,
   PLAN.md included, so this file ships. PRESTAGE section 6: "State no per-entry reason anywhere";
   section 1: "give no count of cases outside tuning per register entry". **Fix:** rewrite to the
   run-level form, for example "Not every member of every reopened entry was read in full, so per
   section 6 this run closes none; 0 new entries left open." Use the same form in EXEC.md,
   REPORT.md, the PR body and the TODO.

3. **should — the cluster-024 note sentence is unverifiable and contradicted by the edit.**
   PLAN.md:83-84 appends "no member carries a Software Versions caution." That asserts something
   about every member, which this run cannot back for a member it did not read, and the edited case
   now carries a Software Versions caution itself (the Rust SDK row leniency in `golden.notes`).
   **Fix:** append only "2026-11-30: q-infra-software-versions-current-protocol pins the Protocol 30
   Mainnet release set and carries a symmetric Rust SDK caution (page 29.0.1, stable 30.0.0; no
   cap)." Say nothing about other members.

4. **should — Rust SDK encoding: honest as planned; add a sentinel on the row.** Agree with
   source-relative pin, symmetric caution, `confirmed`, no cap, no `disputed`, no finding:
   - Not `disputed`: both statements are true of their own source (the page lists 29.0.1 on purpose,
     #3189: "SDK 29 contracts run on Protocol 30"; 30.0.0 is the stable Protocol 30 SDK). The
     disagreement is about what the page should recommend, not about a fact.
   - No cap: the page is the answer source the question asks for, so capping an attributed quote of
     it would punish the intended answer. With no cap, `cap-finding` does not apply.
   - No finding: PRESTAGE files only in the "page lags" state, and #3198 already asks upstream for
     the change; a second post would duplicate it.
   - Gap: the recheck trigger is a manual TODO bullet, and the planned heading sentinel still holds
     after the row flips. `golden-truth` section 5: "Add a sentinel when a volatile value sits on a
     primary page that a plain fetch can read." **Fix:** add a second `present` sentinel, for
     example `software-versions-p30-mainnet-rust-sdk`, same url and `caseAsOf`, pattern
     ``Protocol 30 \(Mainnet(?:(?!## Protocol).)*?Smart Contract Rust SDK \| `29\.0\.1` ``. Tested
     offline with the repo's `normalize`/`evaluate` on the 06:04Z page: hold, matches 1; drift once
     the Mainnet row reads `30.0.0`, while the heading sentinel still holds. Add its id to the
     sentinels gate.

5. **should — the new notes drop the later-patch leniency.** The current notes (case file line 19)
   carry a later-patch leniency for releases attributed to a release page. The proposed notes (PLAN.md:57-59) cover only the earlier
   v30.0.0. The page does lag patches: its Protocol 29 Mainnet section still lists RPC `v29.0.0`
   while stellar-rpc v29.0.1 dates from 2026-10-12, and `reverifyBy` is ten weeks out. **Fix:** extend
   the leniency to an earlier or later release for the same protocol (RPC or Horizon v30.0.0, a
   later 30.x patch) attributed to a release page.

6. **should — make the Rust SDK caution hold after the row flips, and keep provenance out of the
   notes.** PLAN.md:55-57 ties 29.0.1 to "the page" and 30.0.0 to "the stable SDK". After the flip a
   correct answer says "the page lists 30.0.0". The clause "an open stellar-docs issue asks the page
   to list it" is provenance and goes stale when #3198 closes (`golden-truth`: notes are "limited to
   grading cautions"). **Fix:** accept either figure for Protocol 30 when attributed to the page or to the SDK
   release, without naming which source holds which. Move the #3198 reference to `truth.notes`.

7. **nit — lint risk: no rule trips as planned; two wording traps for the executor.**
   - gospel (`lint-corpus.mjs:455-468`): passes with the new `truth.verified` evidence and
     `rootCause: ["freshness-drift"]`.
   - corroboration (`:644-655`): no key fact matches `NUMERIC_RE` and status stays `confirmed`, so
     no row is required; the `contradicted` row is mirrored in `golden.avoid`.
   - cap-finding (`:559-561`, `:603-610`): the proposed notes hold neither "not a wrong claim" nor
     "at partial". Trap: writing "not a wrong claim" in a sentence with "official", "canonical" or
     "upstream" makes it a cap and fails with "partial cap names no improvements finding". Keep "is
     not wrong when attributed".
   - date-trap (`:77`, `:404-411`): the new disposition's `q-infra-software-versions-current-protocol
     reverifyBy 2027-02-08` must land in the same commit as the case's `reverifyBy`; leave the three
     other quoted dates untouched.
   - sentinels (`source-sentinels.mjs:69-70`): `caseAsOf` must equal `truth.asOf` 2026-11-30;
     JSON-escape the pattern as `"Protocol 30 \\(Mainnet"`.
   - No answer-length rule exists in the lint. The proposed answer is about 73 words against the
     skill's "about 60"; fix 1 shortens it.

8. **nit — row (3) lacks the release cross-check PRESTAGE asks for.** Section 5: "Pin the set the
   page lists, each cross-checked against its GitHub release." Row (3) cites the page and the #3189
   diff, which are one witness (the page is built from that file). **Fix:** add B, rs-soroban-sdk
   v29.0.1, published 2026-10-12T22:19:44Z.

9. **nit — the Protocol 29 Mainnet Rust SDK row changed since 2026-11-14.** The page now lists
   Rust SDK `29.0.1` for Protocol 29 Mainnet (case file line 58 quotes `28.0.0`). Row (5) as planned
   is correct; do not carry over the old "Protocol 29 pairs with Rust SDK 28.0.0" note. After the
   Protocol 30 row flips, the avoid rests on the CLI half alone (Protocol 29 lists CLI `28.1.0`);
   say so in `truth.notes`. In the plan and TODO, call #3198 "filed upstream, not by this repo"
   rather than "by a third party": the triage bot's comment lists its author among the assignees.

10. **nit — the plan's steps omit the re-derivation reviewer.** PRESTAGE section 7 and
    `2.2a-LEAD.md:72` require a post-edit reviewer who re-derives the changed claims without the
    lead's notes. This review read the plan's evidence, so it does not count. Add the step and
    record the reviewer's tier, model and effort in REPORT.md.
