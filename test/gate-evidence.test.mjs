import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { GATE_EVIDENCE_INPUTS, gateEvidenceFailures } from "../eval/lib/gate-evidence.mjs";

const sha = (text) => createHash("sha256").update(text).digest("hex");
const dir = mkdtempSync(join(tmpdir(), "gate-evidence-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const TOTALS = {
  legacy: { n: 338, top1: 238, top3: 293, top5: 322, cardN: 179, cardHit5: 125 },
  skills: { n: 12, top1: 8, top3: 12, top5: 12, cardN: 12, cardHit5: 12 },
  holdout: { n: 30, top1: 7, top3: 15, top5: 16, cardN: 30, cardHit5: 16, forbiddenCaptures: 9, passed: 12 },
};

/** A repo with the four inputs; `wrongPath` commits a hash that does not match that input. */
function fixture(name, wrongPath) {
  const repo = join(dir, name);
  const inputs = GATE_EVIDENCE_INPUTS.map((path) => {
    const body = `content of ${path}`;
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), body);
    return { path, sha256: path === wrongPath ? sha("stale") : sha(body) };
  });
  return {
    repo,
    gateConfig: {
      legacy: { n: 338 },
      skills: { n: 12 },
      holdout: { n: 30 },
      evidence: { inputs, acceptedTotals: structuredClone(TOTALS) },
    },
  };
}

describe("gateEvidenceFailures", () => {
  it("passes when every committed hash matches", () => {
    const { repo, gateConfig } = fixture("ok");
    expect(gateEvidenceFailures(gateConfig, { repo, manifestPath: join(repo, "catalog/manifest.json") })).toEqual([]);
  });

  it("rejects empty, missing, non-integer, out-of-order, or mismatched acceptedTotals fields", () => {
    const { repo, gateConfig } = fixture("bad-totals");
    const manifestPath = join(repo, "catalog/manifest.json");

    const emptyLegacy = structuredClone(gateConfig);
    emptyLegacy.evidence.acceptedTotals.legacy = {};
    expect(gateEvidenceFailures(emptyLegacy, { repo, manifestPath }).some((f) => f.includes("acceptedTotals.legacy"))).toBe(true);

    const badOrder = structuredClone(gateConfig);
    badOrder.evidence.acceptedTotals.skills.top1 = 13;
    expect(gateEvidenceFailures(badOrder, { repo, manifestPath }).some((f) => f.includes("top1 <= top3 <= top5 <= n"))).toBe(true);

    const badHoldout = structuredClone(gateConfig);
    badHoldout.evidence.acceptedTotals.holdout.forbiddenCaptures = 31;
    expect(gateEvidenceFailures(badHoldout, { repo, manifestPath }).some((f) => f.includes("forbiddenCaptures or passed"))).toBe(true);

    const impossiblePassedHigh = structuredClone(gateConfig);
    impossiblePassedHigh.evidence.acceptedTotals.holdout.passed = 30;
    expect(gateEvidenceFailures(impossiblePassedHigh, { repo, manifestPath }).some((f) => f.includes("holdout.passed (30) must be within [7, 16]"))).toBe(true);

    const impossiblePassedLow = structuredClone(gateConfig);
    impossiblePassedLow.evidence.acceptedTotals.holdout.passed = 6;
    expect(gateEvidenceFailures(impossiblePassedLow, { repo, manifestPath }).some((f) => f.includes("holdout.passed (6) must be within [7, 16]"))).toBe(true);

    const badHoldoutCard = structuredClone(gateConfig);
    badHoldoutCard.evidence.acceptedTotals.holdout.cardN = 0;
    badHoldoutCard.evidence.acceptedTotals.holdout.cardHit5 = 0;
    expect(gateEvidenceFailures(badHoldoutCard, { repo, manifestPath }).some((f) => f.includes("cardN === n"))).toBe(true);

    const badN = structuredClone(gateConfig);
    badN.evidence.acceptedTotals.legacy.n = 339;
    expect(gateEvidenceFailures(badN, { repo, manifestPath }).some((f) => f.includes("does not match legacy.n"))).toBe(true);
  });

  it("names the input, both hashes and the re-baseline procedure for a committed-input mismatch", () => {
    const wrong = "eval/holdout-cases.json";
    const { repo, gateConfig } = fixture("mismatch", wrong);
    const failures = gateEvidenceFailures(gateConfig, { repo, manifestPath: join(repo, "catalog/manifest.json") });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain(wrong);
    expect(failures[0]).toContain(sha(`content of ${wrong}`).slice(0, 12));
    expect(failures[0]).toContain(sha("stale").slice(0, 12));
    expect(failures[0]).toContain("npm run eval:routing -- --gate >");
    expect(failures[0]).toContain("eval/gates.json");
    expect(failures[0]).not.toMatch(/[│┌]/);
  });

  it("keeps the variant-manifest message and gives it no re-baseline pointer", () => {
    const { repo, gateConfig } = fixture("variant");
    const variant = join(dir, "variant", "variant-manifest.json");
    writeFileSync(variant, "a different manifest");
    const failures = gateEvidenceFailures(gateConfig, { repo, manifestPath: variant });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("variant-manifest.json");
    expect(failures[0]).toContain("catalog/manifest.json");
    expect(failures[0]).toContain("--gate");
    expect(failures[0]).not.toContain("re-baseline");
    expect(failures[0]).not.toContain("eval/gates.json");
  });
});
