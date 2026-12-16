---
id: sk-004
service: skills
status: reported-upstream
discovered: 2026-07-03
evidence:
  - live probe 2026-07-03: find_av_passages returns only summary/long_summary (AI-generated) + start_offset — no transcript text field
  - lumenloop/lumenloop-skills @ d92c56b — stellar-project-dossier SKILL.md pipeline row 5 ("Direct quotes … transcript passages to quote"); stellar-ecosystem-digest Quality rules ("only find_av_passages gives verbatim passages")
  - Solo project 49, todo 825 (skills-harvest verification pass)
  - live re-verified 2026-07-06 (eval round todo 846): find_av_passages still returns only AI-generated summary/long_summary + start_offset — no transcript/verbatim text field
  - upstream issue filed 2026-07-07: https://github.com/lumenloop/lumenloop-skills/issues/1
recurrences:
  - date: 2026-12-16
    evidence: "lumenloop/lumenloop-skills at 7a10c557 still promises quotes from find_av_passages. Public GET https://api.lumenloop.com/v1/tools and anonymous tools/list at https://mcp.lumenloop.com/mcp omit it (no nextCursor). GET /v1/tools/find_av_passages returns HTTP 404."
  - date: 2026-11-09
    evidence: "2026-11-09T20:31:29Z POST https://api.lumenloop.com/v1/tools/find_av_passages with query=passkeys smart wallets on Soroban, limit=3 returned HTTP 200/success with three rows; keys remain av_id,title,url,channel,summary,long_summary,slug,created_at,start_offset,similarity, with no transcript text. Fresh lumenloop/lumenloop-skills main a87ca957 retains dossier Direct quotes and digest verbatim claims. Adjacent integration-finder:99, content-auditor:77, and ecosystem-scout:136-137 also request direct quotes from this operation. Issue 1 is open with no comments."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: Fresh Lumenloop dossier,digest,integration-finder main source; LL find_av_passages passkeys query — Dossier Direct quotes, digest verbatim and integration-finder direct quote persist; response has only AI summaries and offsets. Adjacent third skill remains part of action. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row sk-004."
  - date: 2026-08-11
    evidence: upstream dossier still labels find_av_passages output as Direct quotes and transcript passages to quote; upstream digest still says only find_av_passages gives verbatim passages. The current exposed operation description states that it returns AI summaries, an opaque start_offset, and a link, never transcript text.
  - date: 2026-11-02
    evidence: "Golden audit 2026-11-02 (batch soroban-04, case q-soroban-av-passkeys-talk). 2026-11-02T17:18:11Z authenticated POST https://api.lumenloop.com/v1/tools/find_av_passages {query: 'passkeys smart wallets on Soroban', limit: 3} returned success with row keys av_id, channel, created_at, long_summary, similarity, slug, start_offset, summary, title, url; no transcript or chunk-text field. lumenloop/lumenloop-skills main a87ca95730d2a4015c884defebd66b44ea01d3b2 (2026-10-12, CI-only change since the pinned d92c56b; SKILL.md bytes identical) still has stellar-project-dossier SKILL.md line 51 'Direct quotes | find_av_passages(query) | transcript passages to quote' and lines 157-158 'surfaces the actual passage where something was SAID', and stellar-ecosystem-digest lines 240-241 '(only find_av_passages gives verbatim passages)'. Adjacent location not in issue 1: stellar-integration-finder line 99 'Use find_av_passages(...) when you want a direct quote'. Raven codemode.skill.read of all three served the same lines on 2026-11-02. The Lumenloop GET /v1/tools description still says the tool returns 'the matched chunk text' (Lumenloop-side contract, ll-019). Issue 1 is open with 0 comments."
---

## Finding

Lumenloop playbooks promise verbatim quotes from `find_av_passages`. The current public API and
anonymous MCP catalog omit that tool. An agent following the instructions cannot retrieve the
promised quotes. The earlier tool returned summaries, which a reader could mistake for a transcript.

## Evidence

On 2026-12-16, the [dossier](https://github.com/lumenloop/lumenloop-skills/blob/7a10c557e36e7fe269b198d6b765d5a3986ea40f/skills/stellar-project-dossier/SKILL.md)
and [digest](https://github.com/lumenloop/lumenloop-skills/blob/7a10c557e36e7fe269b198d6b765d5a3986ea40f/skills/stellar-ecosystem-digest/SKILL.md)
still recommended this source for direct quotes. The same guidance also appears in the integration
finder, ecosystem scout, content auditor and MCP connection instructions.

Check the public [tool list](https://api.lumenloop.com/v1/tools) and the anonymous MCP
`tools/list` result at `https://mcp.lumenloop.com/mcp`. Neither includes `find_av_passages`.
The November response keys above describe the previous API.

## Recommendation

Remove the instructions to use this tool for quotes. Direct readers to verify quotations against
the original recording or a transcript. Label summaries as paraphrases and link to the source.
