import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadManifest, searchCatalog } from "../src/catalog/search.ts";
import { admitsWholeSkill } from "../src/catalog/skill-search-admission.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const catalog = loadManifest(
  JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8"))
);
// Synthetic third-party entry: its slug carries generic fragments ("work", "dev") that
// must never admit the skill on their own.
const GENERIC_SLUG_ENTRY = {
  id: "skills.trustless-work.trustless-work-dev",
  description:
    "Escrow-as-a-service integration for single-release and multi-release escrows, milestone releases, dispute handling, and the provider REST API, React SDK, or Blocks UI."
};

function skillIds(query: string): string[] {
  return searchCatalog(catalog, { query, kind: "skill", service: "skills", limit: 10 })
    .map((hit) => hit.id);
}

describe("whole-skill search admission", () => {
  it("admits exact identity and genuine product discovery for a generic-fragment slug", () => {
    for (const query of [
      GENERIC_SLUG_ENTRY.id,
      "trustless-work-dev",
      "How do I integrate Trustless Work escrow?",
      "Trustless Work escrow API x-api-key"
    ]) {
      expect(admitsWholeSkill(GENERIC_SLUG_ENTRY, query), query).toBe(true);
    }
  });

  it("rejects identity-fragment captures without escrow evidence", () => {
    for (const query of [
      "How does the Stellar Development Foundation organize its work / spending priorities?",
      "How do path payments work on Stellar and which two operations implement them?",
      "What is StellarX and is it built by the Stellar Development Foundation?",
      "What's Blend's TVL today and how has it trended this quarter?",
      "How do I generate a typed TypeScript or Rust client for a deployed Soroban contract?"
    ]) {
      expect(admitsWholeSkill(GENERIC_SLUG_ENTRY, query), query).toBe(false);
    }
  });

  it("keeps exact short capabilities and named skill abbreviations", () => {
    const checks = [
      ["ZK proofs", "skills.stellar-dev.stellar-zk-proofs"],
      ["RPC data", "skills.stellar-dev.stellar-data"],
      ["MPP payments", "skills.stellar-dev.stellar-agentic-payments"],
      ["x402", "skills.stellar-dev.stellar-agentic-payments"],
      ["SAC assets", "skills.stellar-dev.stellar-assets"],
      ["dapp wallet", "skills.stellar-dev.stellar-dapp"]
    ] as const;
    for (const [query, expected] of checks) {
      expect(skillIds(query), query).toContain(expected);
    }
  });

  it("matches a conservative regular plural without prefix matching", () => {
    expect(skillIds("passkey")).toContain("skills.stellar-dev.stellar-dapp");
    expect(skillIds("passkeys")).toContain("skills.stellar-dev.stellar-dapp");
    expect(admitsWholeSkill(GENERIC_SLUG_ENTRY, "development")).toBe(false);
  });

  it("keeps a published mixed-case domain code available to lowercase queries", () => {
    expect(
      admitsWholeSkill(
        {
          id: "skills.example.ecosystem-scout",
          description: "Map Stellar DeFi projects."
        },
        "defi"
      )
    ).toBe(true);
  });

  it("admits a whole skill when a receipt-backed alias trigger activates", () => {
    expect(
      admitsWholeSkill(
        {
          id: "skills.example.vendor-playbook",
          description: "A bounded integration guide.",
          knownAliases: ["Example Alpha", "EA"],
          knownAliasTriggers: ["EA42"]
        },
        "How do I use EA-42?"
      )
    ).toBe(true);
  });
});
