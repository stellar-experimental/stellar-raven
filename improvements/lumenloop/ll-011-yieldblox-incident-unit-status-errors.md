---
id: ll-011
service: lumenloop
status: reported-upstream
discovered: 2026-07-10
evidence:
  - "2026-12-05 NG recheck: research 66 is absent and article 6520 corrects the XLM unit and pool identity. The article retains its source headline and historical recovery framing, while a knowledge note links back and explains the later governance outcome."
  - live get_document on research id 66 and article id 6520
  - summaries describe $61 million or $61M XLM and blur attempted incident, affected Blend/YieldBlox component, and containment status
  - primary operator/on-chain evidence establishes a completed 2026-02-22 drain, distinct quarantine, remediation, and unproven attacker recovery
  - Solo scratchpad 575 GT-09 primary process 3226
  - P4 N2 recurrence 2026-07-11 independently rechecked the exact 61,249,278.31 XLM and 1,000,196.70 USDC transfers, 48,069,094 XLM quarantine, and distinct 2026 V2 versus 2022 incident context; solo://proj/49/scratchpad/super-corpus-rebuild--585
  - 2026-08-04 exact live get_document recurrence: article 6520 still says "$61M XLM" in its short summary, while research 66 now says a "$10 million" Blend attack and that quarantine prevented full exfiltration; the two summaries still conflict on unit, affected component, completed loss, and containment status
  - https://github.com/lumenloop/lumenloop-backend/issues/24
recurrences:
  - date: 2026-12-05
    evidence: "2026-12-05T13:28:07.380Z NG documents_get (research 66 and articles 6520) returned document:null and a corrected 61.25M XLM summary, respectively. At 13:30:27.813Z knowledge_get (01a22ec4-ca3e-7af2-8b77-6f18455502b5) returned the dated SLP-6 quarantine outcome."
  - date: 2026-11-09
    evidence: "2026-11-09 sweep at 2026-11-09T20:30:50.665456+00:00: still-repro. Article6520 short summary still says borrowed $61M XLM; long summary separately gives 61M XLM and 1M USDC from the YieldBlox community pool. Research66 retains broad Blend identity and preventing full fund exfiltration, and its body still uses $61 million in XLM. Unit, affected-component, and containment wording remain inconsistent. Read-only exact requests and response hashes: research/audits/2026-11-09-improvements-sweep/lane-lumenloop.md; upstream issue state/comments freshly read; no maintainer comments or claimed fix."
  - date: 2026-11-06
    evidence: "2026-11-06 still-repro: LL get_document research66 and articles6520 — 6520 short summary still says $61M XLM; long summary says 61M XLM and 1M USDC from YieldBlox community pool. Research66 still broadens to Blend and says preventing full fund exfiltration. Evidence/owner state: .agents/rounds/2026-11-05-truth-maintenance/other.md, row ll-011."
  - date: 2026-07-11
    evidence: N2's independent on-chain/primary matrix confirms the existing amount-role and status defect: borrowed XLM and USDC, quarantined XLM, and valuation-dependent USD estimates must remain separate; the Lumenloop summaries still need those typed fields and attribution.
  - date: 2026-08-04
    evidence: live research 66 and article 6520 remain internally inconsistent; article short summary retains "$61M XLM", while research 66 broadens the affected component to Blend and frames quarantine as preventing full exfiltration despite the completed YieldBlox community-pool drain
  - date: 2026-08-11
    evidence: "Live documents 66 and 6520 still conflict on scope, loss, quarantine, and recovery; issue #24 remains open."
---

## Finding

The carried Blockaid article still leads with “Contained a $10M” and describes
additional recovery as being pursued. Its summary is a historical account and
gives no direct hand-off to the later SLP-6 status. A reader taking it as the
current incident outcome can conflate containment of quarantined funds with
recovery after the completed YieldBlox community-pool drain.

## Evidence

On 2026-12-05, NG `documents_get({"collection":"research","id":66})` returned
`document: null`. `documents_get({"collection":"articles","id":6520})`
returned the original source title and corrected short and long summaries.
They identify the YieldBlox DAO community Blend pool and report about 61.25M
XLM and 1M USDC borrowed, with about 48M XLM quarantined.

`knowledge_get({"note":"01a22ec4-ca3e-7af2-8b77-6f18455502b5"})` describes
the later SLP-6 freeze of three accounts holding about 48.07M XLM as of
November 30, 2026. The knowledge note links back to the article with
`derived_from`. The article response provides no reciprocal typed link to
that status note. The historical source headline and outstanding recovery
language are still returned to a caller who reads the article alone.

## Recommendation

Preserve the publisher's headline. Date the recovery language to the article
snapshot and link the later governance note from the article so callers can
separate the drain, quarantine, and confirmed recovery.
