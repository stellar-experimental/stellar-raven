/**
 * The corroboration guard (tuning loop 2, amendments A1 and A2): one frozen sentence that renders
 * at the end of the CANDIDATE EVIDENCE block, and as its own line when that block does not render
 * but the run returned rows from a family that is not an official record.
 */
import { describe, expect, it, vi } from "vitest";
// run.ts is Worker-only; the ledger summary is a pure function.
vi.mock("cloudflare:workers", () => ({ tracing: { trace: async (_name: string, fn: () => unknown) => fn() } }));
vi.mock("@cloudflare/codemode", () => ({ DynamicWorkerExecutor: class DynamicWorkerExecutor {} }));

import { CORROBORATION_GUARD } from "../src/policy/corroboration";
import {
  candidateEvidenceBlock,
  candidateEvidenceSection,
  type CandidateSectionInput
} from "../src/policy/evidence-checkpoint";
import { withExactEvidence } from "../src/policy/exact-evidence";
import { summarizeOperationLedger } from "../src/executor/run";
import type { OpLedgerCall } from "../src/executor/providers";
import { loadCatalog } from "../src/catalog/load";

describe("the guard sentence", () => {
  it("names no operation ids", () => {
    expect(CORROBORATION_GUARD).not.toMatch(/\b(?:lumenloop|scout|stellarDocs|skills)\./);
  });
});

describe("the CANDIDATE EVIDENCE block", () => {
  it("renders the candidate header, call count, and trailing guard, and stays empty when absent or suppressed", () => {
    const block = candidateEvidenceBlock(2);
    expect(block.startsWith("\n\n--- CANDIDATE EVIDENCE ---\n")).toBe(true);
    expect(block).toContain("2");
    expect(block.endsWith(` ${CORROBORATION_GUARD}`)).toBe(true);
    expect(block.split(CORROBORATION_GUARD)).toHaveLength(2);
    expect(candidateEvidenceBlock(undefined)).toBe("");
    expect(candidateEvidenceBlock(0)).toBe("");
    expect(candidateEvidenceBlock(2, true)).toBe("");
  });

  it("puts the guard before any exact-row exception", () => {
    const block = candidateEvidenceBlock(1);
    const withException = withExactEvidence(block, [{ op: "scout.searchResearch", rows: [{ key: "sep-0043" }] }]);
    expect(withException.startsWith(block)).toBe(true);
    expect(withException.indexOf(CORROBORATION_GUARD)).toBeLessThan(withException.indexOf("Exception:"));
  });
});

describe("candidateEvidenceSection", () => {
  const base: CandidateSectionInput = { hasPriorArtPreflight: false, priorArtBlockRenders: false };

  it("renders the block, with the guard once and no standalone line, when a candidate call ran", () => {
    const text = candidateEvidenceSection({ ...base, candidateEvidence: 1, uncorroboratedEvidence: 3 });
    expect(text).toBe(candidateEvidenceBlock(1));
    expect(text.split(CORROBORATION_GUARD)).toHaveLength(2);
  });

  it("renders the guard as its own line when rows came from an uncorroborated family and no block renders", () => {
    expect(candidateEvidenceSection({ ...base, uncorroboratedEvidence: 1 })).toBe(`\n\n${CORROBORATION_GUARD}`);
  });

  it("renders nothing when every row came from a corroborating family, or the run had no rows", () => {
    expect(candidateEvidenceSection(base)).toBe("");
    expect(candidateEvidenceSection({ ...base, uncorroboratedEvidence: 0 })).toBe("");
  });

  it("is not added when the PRIOR-ART block renders, and the candidate block stays suppressed", () => {
    const input = { ...base, candidateEvidence: 1, uncorroboratedEvidence: 2, hasPriorArtPreflight: true, priorArtBlockRenders: true };
    expect(candidateEvidenceSection(input)).toBe("");
    expect(candidateEvidenceSection({ ...input, candidateEvidence: undefined })).toBe("");
  });

  it("keeps the line where the build-stage block is suppressed but no PRIOR-ART block renders", () => {
    const text = candidateEvidenceSection({ ...base, uncorroboratedEvidence: 1, hasPriorArtPreflight: true });
    expect(text).toBe(`\n\n${CORROBORATION_GUARD}`);
  });
});

describe("the call ledger", () => {
  const sectionOf = (summary: ReturnType<typeof summarizeOperationLedger>) =>
    candidateEvidenceSection({
      candidateEvidence: summary.candidateEvidence,
      uncorroboratedEvidence: summary.uncorroboratedEvidence,
      hasPriorArtPreflight: false,
      priorArtBlockRenders: false
    });

  const ok = (op: string, extra: Partial<OpLedgerCall> = {}): OpLedgerCall => ({
    op,
    outcome: "ok",
    hasServiceData: true,
    attempts: 1,
    finalStatus: "200",
    ms: 1,
    ...extra
  });

  it("counts a listAudits-only run: the audit directory is uncorroborated and carries no candidate block", () => {
    const summary = summarizeOperationLedger([ok("scout.listAudits")]);
    expect(summary.uncorroboratedEvidence).toBe(1);
    expect(summary.candidateEvidence).toBeUndefined();
    expect(sectionOf(summary)).toBe(`\n\n${CORROBORATION_GUARD}`);
  });

  it("counts a searchRepos-only run", () => {
    const summary = summarizeOperationLedger([ok("scout.searchRepos")]);
    expect(summary.uncorroboratedEvidence).toBe(1);
    expect(summary.priorArtCandidates).toBe(1);
  });

  it("counts the other directory and detail reads that never carry the candidate block", () => {
    for (const op of ["scout.getRepoTrust", "lumenloop.projects_get", "lumenloop.documents_get", "lumenloop.knowledge_get"]) {
      expect(summarizeOperationLedger([ok(op)]).uncorroboratedEvidence, op).toBe(1);
    }
  });

  it("counts nothing for a corroborating family, a failed call, a soft-empty call, or a call with no rows", () => {
    const summary = summarizeOperationLedger([
      ok("stellarDocs.search_docs"),
      ok("scout.listAudits", { outcome: "error" }),
      ok("scout.listAudits", { outcome: "soft-empty" }),
      ok("scout.listAudits", { hasServiceData: false })
    ]);
    expect(summary.uncorroboratedEvidence).toBeUndefined();
  });

  it("counts a candidate call both ways, so the block renders and the line does not", () => {
    const summary = summarizeOperationLedger([ok("scout.searchResearch", { caveat: "unverified-match" })]);
    expect(summary).toMatchObject({ candidateEvidence: 1, uncorroboratedEvidence: 1 });
    expect(sectionOf(summary)).toBe(candidateEvidenceBlock(1));
  });

  it("counts a stellarOrg run as uncorroborated and renders the standalone guard line", () => {
    expect(summarizeOperationLedger([ok("stellarOrg.search_site")]).uncorroboratedEvidence).toBe(1);
    const summary = summarizeOperationLedger([ok("stellarOrg.search_site"), ok("stellarOrg.get_page")]);
    expect(summary.candidateEvidence).toBeUndefined();
    expect(sectionOf(summary)).toBe(`\n\n${CORROBORATION_GUARD}`);
  });

  it("derives the family from the operation id, which every catalog operation id starts with", async () => {
    for (const entry of (await loadCatalog()).entries.filter((e) => e.kind === "operation")) {
      expect(entry.id.split(".", 1)[0], entry.id).toBe(entry.service);
    }
  });
});
