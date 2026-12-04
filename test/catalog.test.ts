/**
 * Catalog builder tests (scripts/build-catalog.mjs to a temp path). A warm skill cache avoids
 * pinned GitHub downloads.
 */
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  describeOutputSchema,
  loadManifest,
  renderSignature,
  searchCatalogPage,
  type Catalog,
  type CatalogEntry
} from "../src/catalog/search.ts";
import { fitOutputSchema, renderOutputBlock } from "../src/catalog/output-compaction.ts";
import { validateArgs } from "../src/policy/validate.ts";
// Import-safe: build-catalog.mjs is main-guarded (see its footer).
import {
  assertNoNonExposedRefs,
  assertSideEffectingOpsExcluded,
  attachCardCaveats,
  attachKnownAliases,
  attachRetrievalProfiles
} from "../scripts/build-catalog.mjs";
import { EXCLUDED_SCOUT_OPS } from "../scripts/exposure.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = join(ROOT, "catalog", "manifest.json");
const VALID_ALIAS_RECEIPTS = [
  {
    path: "research/qa-deep-dive-2026-08-25/receipts/wisdomtree-live-sources.json",
    sha256: "49df01cdaaf1368881dd643ff53c93d2fa238bfa39fb7eaa6d4efea4eb8bedb6"
  },
  {
    path: "research/qa-deep-dive-2026-08-25/receipts/wisdomtree-toml.txt",
    sha256: "773b534176e3a9b7bdc9671568226d15978192fed4914725d786534a8168c156"
  }
] as const;

const outputDir = mkdtempSync(join(tmpdir(), "catalog-test-"));
const outputPath = join(outputDir, "manifest.json");
afterAll(() => rmSync(outputDir, { recursive: true, force: true }));

function runBuilder(): string {
  execFileSync(process.execPath, [join(ROOT, "scripts", "build-catalog.mjs"), "--out", outputPath], {
    cwd: ROOT,
    stdio: "pipe"
  });
  return readFileSync(outputPath, "utf8");
}

// Compare temporary builds with the committed artifact without replacing it.
const committed = readFileSync(MANIFEST_PATH, "utf8");

let raw: string;
let catalog: Catalog;

beforeAll(() => {
  raw = runBuilder();
  catalog = loadManifest(JSON.parse(raw));
});

describe("build-catalog.mjs", () => {
  it("the checked-in artifact is current — a rebuild is byte-identical", () => {
    expect(
      committed,
      "catalog/manifest.json is stale — run node scripts/build-catalog.mjs"
    ).toBe(raw);
  });

  it("is deterministic — a second run produces byte-identical output", () => {
    const second = runBuilder();
    expect(second).toBe(raw);
  });

  it("emits a manifest that passes loadManifest validation", () => {
    // beforeAll already parsed it; assert the envelope explicitly.
    expect(catalog.version).toBe(1);
    expect(typeof catalog.generatedAt).toBe("string");
    // generatedAt is derived from inputs, never wall clock: it must equal one
    // of the input snapshot timestamps, and re-running must not change it.
    expect(Date.parse(catalog.generatedAt)).not.toBeNaN();
  });

  it("has globally unique ids", () => {
    const ids = catalog.entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("attaches only the receipt-backed WisdomTree entity alias pack", () => {
    const aliased = catalog.entries.filter(
      (entry) => entry.knownAliases
    );
    expect(aliased.map((entry) => entry.id)).toEqual([
      "lumenloop.documents_search"
    ]);
    for (const entry of aliased) {
      expect(entry.knownAliases).toEqual([
        "CRDT",
        "CRDYX",
        "WisdomTree Private Credit and Alternative Income Digital Fund",
        "WisdomTree Private Credit"
      ]);
      expect(entry.knownAliasTriggers).toEqual([
        "CRDT",
        "CRDYX",
        "WisdomTree"
      ]);
    }
  });

  it("rejects invalid alias provenance, generic triggers, and orphaned targets", () => {
    const entries = catalog.entries;
    expect(() => attachKnownAliases(entries, [{
      provenance: [],
      aliases: ["one", "two"],
      triggers: ["one"],
      entryIds: ["lumenloop.projects_search"]
    }])).toThrow(/no receipt provenance/);
    expect(() => attachKnownAliases(entries, [{
      provenance: [null],
      aliases: ["one", "two"],
      triggers: ["one"],
      entryIds: ["lumenloop.projects_search"]
    }])).toThrow(/receipt objects/);
    expect(() => attachKnownAliases(entries, [{
      provenance: [{ path: "research/does-not-exist.txt" }],
      aliases: ["one", "two"],
      triggers: ["one"],
      entryIds: ["lumenloop.projects_search"]
    }])).toThrow(/does not exist/);
    expect(() => attachKnownAliases(entries, [{
      provenance: [{ path: "node_modules/.package-lock.json" }],
      aliases: ["one", "two"],
      triggers: ["one"],
      entryIds: ["lumenloop.projects_search"]
    }])).toThrow(/not checked in/);
    expect(() => attachKnownAliases(entries, [{
      provenance: [{ path: VALID_ALIAS_RECEIPTS[0].path }],
      aliases: ["one", "two"],
      triggers: ["one"],
      entryIds: ["lumenloop.projects_search"]
    }])).toThrow(/requires SHA-256/);
    expect(() => attachKnownAliases(entries, [{
      provenance: [{ ...VALID_ALIAS_RECEIPTS[0], sha256: "0".repeat(64) }],
      aliases: ["one", "two"],
      triggers: ["one"],
      entryIds: ["lumenloop.projects_search"]
    }])).toThrow(/SHA-256 does not match/);
    for (const trigger of [
      "credit",
      "token",
      "the",
      "private credit",
      "credit card",
      "CreditCard",
      "creditcard",
      "the and"
    ]) {
      expect(() => attachKnownAliases(entries, [{
        provenance: VALID_ALIAS_RECEIPTS,
        aliases: ["one", "two"],
        triggers: [trigger],
        entryIds: ["lumenloop.projects_search"]
      }]), trigger).toThrow(/generic or a stopword/);
    }
    expect(() => attachKnownAliases(entries, [{
      provenance: VALID_ALIAS_RECEIPTS,
      aliases: ["one", "two"],
      triggers: ["one"],
      entryIds: ["lumenloop.not_exposed"]
    }])).toThrow(/non-exposed catalog entry/);
  });

  it("rejects unpaired canonical alias fields", () => {
    const rawCatalog = JSON.parse(raw) as { entries: Array<Record<string, unknown>> };
    rawCatalog.entries[0]!.knownAliases = ["one", "two"];
    expect(() => loadManifest(rawCatalog)).toThrow(/must appear together/);
  });

  it("attaches only exact, exposed operation recovery edges", () => {
    const operations = new Set(
      catalog.entries.filter((entry) => entry.kind === "operation").map((entry) => entry.id)
    );
    const profiled = catalog.entries.filter((entry) => entry.retrievalProfile);
    expect(profiled.length).toBeGreaterThan(0);
    for (const entry of profiled) {
      const id = entry.id;
      const profile = entry.retrievalProfile!;
      expect(operations.has(id), id).toBe(true);
      for (const edge of profile.recoverWith) {
        expect(operations.has(edge.id), `${id} -> ${edge.id}`).toBe(true);
        expect(edge.id).not.toBe(id);
      }
    }
  });

  it("fails loud on orphaned, self, and non-exposed recovery edges", () => {
    const entries = catalog.entries.map(({ retrievalProfile: _profile, ...entry }) => entry);
    expect(() => attachRetrievalProfiles(entries, {
      "missing.operation": {
        lane: "directory",
        emptyScope: "operation",
        recoverWith: [{ id: "scout.searchResearch", relation: "cross-family", on: ["empty"] }]
      }
    })).toThrow(/matched no exposed operation/);
    expect(() => attachRetrievalProfiles(entries, {
      "scout.getBuilders": {
        lane: "directory",
        emptyScope: "operation",
        recoverWith: [{ id: "scout.getBuilders", relation: "cross-family", on: ["empty"] }]
      }
    })).toThrow(/self-edge/);
    expect(() => attachRetrievalProfiles(entries, {
      "scout.getBuilders": {
        lane: "directory",
        emptyScope: "operation",
        recoverWith: [{ id: "scout.notExposed", relation: "cross-family", on: ["empty"] }]
      }
    })).toThrow(/non-exposed operation/);
  });

  it("fails loud on a detail edge whose target lane or join key does not hold", () => {
    const entries = catalog.entries.map(({ retrievalProfile: _profile, ...entry }) => entry);
    const detail = { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] } as const;
    const docsProfiles = {
      "stellarDocs.get_doc_page": { lane: "detail", emptyScope: "operation", recoverWith: [
        { id: "stellarDocs.search_docs", relation: "corpus-wide", on: ["empty"] }
      ] }
    } as const;
    // A valid edge: the source's rows carry `path`, the target is detail-lane and requires `path`.
    expect(() => attachRetrievalProfiles(entries, {
      ...docsProfiles,
      "stellarDocs.search_docs": { lane: "corpus", emptyScope: "corpus", recoverWith: [detail] }
    })).not.toThrow();
    // The target is not detail-lane.
    expect(() => attachRetrievalProfiles(entries, {
      "stellarDocs.get_doc_page": { lane: "corpus", emptyScope: "operation", recoverWith: [
        { id: "stellarDocs.search_docs", relation: "corpus-wide", on: ["empty"] }
      ] },
      "stellarDocs.search_docs": { lane: "corpus", emptyScope: "corpus", recoverWith: [detail] }
    })).toThrow(/detail edge .* needs a detail-lane target/);
    // The source's rows do not carry the target's required input.
    expect(() => attachRetrievalProfiles(entries, {
      ...docsProfiles,
      "scout.getBuilders": { lane: "directory", emptyScope: "operation", recoverWith: [detail] }
    })).toThrow(/detail edge .* needs a detail-lane target/);
  });

  it("rejects a manifest whose detail edge no longer holds", () => {
    const broken = {
      ...catalog,
      entries: catalog.entries.map((entry) =>
        entry.id === "scout.getBuilders" && entry.retrievalProfile
          ? {
              ...entry,
              retrievalProfile: {
                ...entry.retrievalProfile,
                recoverWith: [
                  ...entry.retrievalProfile.recoverWith,
                  { id: "stellarDocs.get_doc_page", relation: "detail", on: ["partial"] }
                ]
              }
            }
          : entry
      )
    };
    expect(() => loadManifest(broken)).toThrow(/detail edge/);
  });

  it("fails loud on an orphaned, non-operation, or over-long card caveat", () => {
    const entries = catalog.entries.map(({ cardCaveat: _caveat, ...entry }) => entry);
    const attached = attachCardCaveats(entries, { "scout.listAudits": "Absent is not unaudited." });
    expect(attached.find((entry) => entry.id === "scout.listAudits")?.cardCaveat).toBe("Absent is not unaudited.");
    expect(() => attachCardCaveats(entries, { "scout.notExposed": "A caveat." })).toThrow(/matched no exposed operation/);
    expect(() => attachCardCaveats(entries, { "skills.stellar-dev.data": "A caveat." })).toThrow(/not an operation/);
    for (const bad of [
      "x".repeat(135) + ".",
      "Two\nlines.",
      "Two\rlines.",
      "Two\u2028lines.",
      "Two\u2029lines.",
      "No final period"
    ]) {
      expect(() => attachCardCaveats(entries, { "scout.listAudits": bad }), JSON.stringify(bad)).toThrow(/must be one line/);
    }
  });

  it("rejects a multi-line or non-operation card caveat at manifest load", () => {
    const withCaveat = (id: string, cardCaveat: string) => ({
      ...catalog,
      entries: catalog.entries.map((entry) => (entry.id === id ? { ...entry, cardCaveat } : entry))
    });
    expect(loadManifest(withCaveat("scout.listAudits", "One line.")).entries).toHaveLength(catalog.entries.length);
    for (const breakChar of ["\n", "\r", "\u2028", "\u2029"]) {
      expect(() => loadManifest(withCaveat("scout.listAudits", `Two${breakChar}lines.`)), JSON.stringify(breakChar)).toThrow(
        /must be one line/
      );
    }
    expect(() => loadManifest(withCaveat("scout.listAudits", "x".repeat(136)))).toThrow();
    expect(() => loadManifest(withCaveat("skills.stellar-dev.data", "One line."))).toThrow(/is not an operation/);
  });

  it("recovers weak RPC docs results through cited research and source-code explanation", () => {
    const rpcDocs = catalog.entries.find(
      (entry) => entry.id === "stellarDocs.search_rpc_horizon_data_docs"
    );
    expect(rpcDocs?.retrievalProfile?.recoverWith).toEqual(
      expect.arrayContaining([
        {
          id: "scout.searchResearch",
          relation: "cited-research",
          on: ["weak", "adjacent", "ambiguous", "partial"]
        },
        {
          id: "scout.explainRepo",
          relation: "source-code",
          on: ["weak", "adjacent", "ambiguous", "partial"]
        }
      ])
    );
  });

  it("attaches the live-derived Scout recovery profiles without profiling the change feed", () => {
    const byId = new Map(catalog.entries.map((entry) => [entry.id, entry]));
    const broadMiss = ["empty", "weak", "adjacent", "ambiguous"];
    const corroborate = ["weak", "adjacent", "ambiguous", "partial"];

    expect(byId.get("scout.listContracts")?.retrievalProfile).toEqual({
      lane: "directory",
      emptyScope: "operation",
      recoverWith: [
        { id: "scout.searchRepos", relation: "source-code", on: ["empty", "partial"] },
        { id: "lumenloop.documents_search", relation: "broader-semantic", on: broadMiss },
        { id: "scout.searchResearch", relation: "cited-research", on: corroborate }
      ]
    });
    expect(byId.get("scout.getRepoTrust")?.retrievalProfile).toEqual({
      lane: "detail",
      emptyScope: "operation",
      recoverWith: [
        { id: "scout.searchRepos", relation: "source-code", on: ["empty", "partial"] },
        { id: "lumenloop.documents_search", relation: "broader-semantic", on: broadMiss },
        { id: "scout.searchResearch", relation: "cited-research", on: corroborate }
      ]
    });
    for (const id of ["scout.scfPitch", "scout.vetIdea"]) {
      expect(byId.get(id)?.retrievalProfile, id).toEqual({
        lane: "research",
        emptyScope: "inconclusive",
        recoverWith: [
          {
            id: "lumenloop.funding_search",
            relation: "cross-family",
            on: broadMiss
          },
          { id: "scout.searchHackathonBuilds", relation: "source-code", on: ["weak", "partial"] },
          { id: "scout.searchResearch", relation: "cited-research", on: corroborate }
        ]
      });
    }
    expect(byId.get("scout.getChanges")?.retrievalProfile).toBeUndefined();
  });

  it("has the expected entry counts per service/kind", () => {
    const count = (pred: (e: Catalog["entries"][number]) => boolean) =>
      catalog.entries.filter(pred).length;

    // Lumenloop NG: 8 public ops (5 searchable + 3 searchable: false; paid research and account surface excluded, ADR-0003).
    const lumenloopOps = catalog.entries.filter((e) => e.service === "lumenloop" && e.kind === "operation");
    expect(lumenloopOps).toHaveLength(8);
    expect(lumenloopOps.filter((e) => e.searchable !== false).map((e) => e.id).sort()).toEqual([
      "lumenloop.documents_search",
      "lumenloop.funding_search",
      "lumenloop.knowledge_search",
      "lumenloop.projects_get",
      "lumenloop.projects_search"
    ]);
    expect(lumenloopOps.filter((e) => e.searchable === false).map((e) => e.id).sort()).toEqual([
      "lumenloop.documents_get",
      "lumenloop.knowledge_get",
      "lumenloop.terms_list"
    ]);
    for (const excluded of [
      "lumenloop.research_request",
      "lumenloop.account_get",
      "lumenloop.account_keys_list",
      "lumenloop.request_research"
    ]) {
      expect(count((e) => e.id === excluded), excluded).toBe(0);
    }

    // Lumenloop's 14 API-served skills are never emitted (ADR-0003); none is
    // pinned either (ADR-0012), so no lumenloop.skill.* or skills.lumenloop.* id exists.
    expect(count((e) => e.service === "lumenloop" && e.kind === "skill")).toBe(0);
    expect(count((e) => e.id.startsWith("lumenloop.skill."))).toBe(0);
    expect(
      catalog.entries.filter((e) => e.service === "lumenloop" && e.kind === "skill-section")
    ).toHaveLength(0);

    // Scout: 31 of 44 OpenAPI ops (write/side-effecting endpoints, getFeedbackSchema, matchPartners,
    // getQualityReport, and verifyClaim are excluded; see scripts/exposure.mjs).
    expect(count((e) => e.service === "scout" && e.kind === "operation")).toBe(31);
    expect(count((e) => e.id === "scout.submitFeedback")).toBe(0);
    expect(count((e) => e.id === "scout.getFeedbackSchema")).toBe(0);
    expect(count((e) => e.id === "scout.submitPartnerListing")).toBe(0);
    expect(count((e) => e.id === "scout.partnerAssistant")).toBe(0);
    expect(count((e) => e.id === "scout.partnerOnboard")).toBe(0);
    expect(count((e) => e.id === "scout.getQualityReport")).toBe(0);
    expect(count((e) => e.id === "scout.verifyClaim")).toBe(0);
    expect(count((e) => e.id === "scout.resolveProject")).toBe(1);
    expect(count((e) => e.id === "scout.hackathonBrief")).toBe(1);
    expect(count((e) => e.id === "scout.matchPartners")).toBe(0);
    for (const id of [
      "scout.listAudits",
      "scout.searchHackathonBuilds",
      "scout.getAwardRoundCoverage",
      "scout.getPeople",
      "scout.getStablecoins",
      "scout.getTokenIntegrations",
      "scout.getChanges",
      "scout.listContracts",
      "scout.getRepoTrust",
      "scout.scfPitch",
      "scout.vetIdea"
    ]) {
      expect(count((e) => e.id === id), id).toBe(1);
    }

    // Stellar Docs: 12 authored operations from specs/stellar-docs.json.
    const docs = catalog.entries.filter((e) => e.service === "stellarDocs");
    expect(docs).toHaveLength(12);
    expect(docs.every((e) => e.kind === "operation")).toBe(true);
    expect(docs.map((e) => e.id)).toContain("stellarDocs.search_docs");
    expect(docs.map((e) => e.id)).toContain("stellarDocs.search_docs_in_category");
    expect(docs.map((e) => e.id)).toContain("stellarDocs.search_meeting_notes");
    expect(docs.map((e) => e.id)).toContain("stellarDocs.get_doc_page");
    expect(docs.map((e) => e.id)).not.toContain("stellarDocs.get_doc_page_sections");
    // Every docs operation carries its Mintlify execution mapping.
    for (const op of docs) {
      expect(op.transport?.type, op.id).toBe("mintlify");
      const mintlify = (op.transport as Record<string, unknown>).mintlify as { endpoint?: string } | undefined;
      expect(mintlify, op.id).toBeDefined();
      expect(["search", "page"], op.id).toContain(mintlify!.endpoint);
      expect(op.transport as Record<string, unknown>, op.id).not.toHaveProperty("algolia");
      expect(op.inputSchema).not.toBeNull();
    }

    // Skills: the 8 official SDF skills from the single pinned source (ADR-0012).
    expect(count((e) => e.service === "skills" && e.kind === "skill")).toBe(8);
    expect(count((e) => e.service === "skills" && e.kind === "skill-section")).toBe(87);
    expect(count((e) => e.service === "skills" && !e.id.startsWith("skills.stellar-dev."))).toBe(0);
    expect(count((e) => e.id.includes("lumenloop-api-"))).toBe(0);
    expect(count((e) => e.id.includes("lumenloop-mcp-connect"))).toBe(0);

    // stellar.org: two authored operations whose adapter reads `transport.endpoint`.
    const org = catalog.entries.filter((e) => e.service === "stellarOrg");
    expect(org.map((e) => [e.id, (e.transport as Record<string, unknown>).endpoint])).toEqual([
      ["stellarOrg.get_page", "page"],
      ["stellarOrg.search_site", "search"]
    ]);

    // Grand total: 53 operations + 8 whole skills + 87 skill sections.
    expect(catalog.entries).toHaveLength(148);
  });

  it("carries exactly version/generatedAt/entries at the top level", () => {
    // No manifest-level corpus blobs; asserted on raw bytes because loadManifest strips unknown keys.
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(["entries", "generatedAt", "version"]);
  });

  it("skill sections carry compact descriptions and file transports", () => {
    const sections = catalog.entries.filter(
      (e) => e.service === "skills" && e.kind === "skill-section"
    );
    for (const section of sections) {
      expect(section.id).toMatch(/#/);
      expect(section.description.length).toBeLessThanOrEqual(201); // 200 + ellipsis
      expect(section.transport?.type).toBe("file");
      expect(section.inputSchema).toBeNull();
    }
    // Multi-file skills: extra .md files become #file:<relpath> sections.
    expect(sections.some((e) => e.id.includes("#file:"))).toBe(true);
    expect(
      sections.some((e) => e.id === "skills.stellar-dev.smart-contracts#file:development.md")
    ).toBe(true);
  });

  it("operations carry input schemas and transports", () => {
    const ops = catalog.entries.filter((e) => e.kind === "operation");
    for (const op of ops) {
      expect(op.inputSchema, op.id).not.toBeNull();
      expect(op.transport, op.id).not.toBeNull();
      expect(op.provenance.source.length).toBeGreaterThan(0);
      expect(Date.parse(op.provenance.fetchedAt), op.id).not.toBeNaN();
    }
    // Spot-check transports.
    const projectsSearch = ops.find((e) => e.id === "lumenloop.projects_search");
    expect(projectsSearch?.transport).toMatchObject({
      type: "http",
      method: "POST",
      path: "/v1/tools/projects_search"
    });
    const searchProjects = ops.find((e) => e.id === "scout.searchProjects");
    expect(searchProjects?.transport).toMatchObject({
      type: "http",
      method: "GET",
      path: "/api/projects/search"
    });
  });

  it("preserves the evidence-backed model contracts", () => {
    const byId = new Map(catalog.entries.map((entry) => [entry.id, entry]));
    const projectsSearch = byId.get("lumenloop.projects_search")!;
    const documentsSearch = byId.get("lumenloop.documents_search")!;
    const fundingSearch = byId.get("lumenloop.funding_search")!;
    const hackathon = byId.get("scout.searchHackathonBuilds")!;
    const rfps = byId.get("scout.getRfps")!;

    expect(projectsSearch.description).toContain("match.via meaning or like row is a candidate, not identity proof");
    expect(documentsSearch.description).toContain("mentions never matches a person");
    expect(documentsSearch.description).toContain("a meaning or like row is a candidate, not identity proof");
    expect(fundingSearch.description).toContain("totalAwardedUsd is null when the project is credited by name match alone");
    expect(Object.keys((hackathon.inputSchema as { properties: Record<string, unknown> }).properties).sort()).toEqual([
      "category",
      "hackathon",
      "limit",
      "mode",
      "offset",
      "package",
      "q",
      "track",
      "winnersOnly"
    ]);
    expect(rfps.description).toContain("the sponsor brief is still soliciting");
    expect(rfps.description).toContain("meta.scfRound.submissionWindow");
    expect(rfps.description).not.toContain("open briefs are fundable in the current SCF round");
    const statusDescription = (
      rfps.inputSchema as { properties: { status: { description: string } } }
    ).properties.status.description;
    expect(statusDescription).toContain("brief is still soliciting");
    expect(statusDescription).toContain("submissionWindow");
    expect(statusDescription).toContain("currentPhase");
    const rfpOutput = rfps.outputSchema as {
      properties: {
        funding: { description: string };
        meta: { properties: { scfRound: { properties: Record<string, { description?: string }> } } };
        rfps: { items: { properties: { status: { description: string } } } };
      };
    };
    expect(rfpOutput.properties.funding.description).toContain(
      "without asserting an open submission window"
    );
    expect(rfpOutput.properties.rfps.items.properties.status.description).toContain(
      "brief is still soliciting"
    );
    const round = rfpOutput.properties.meta.properties.scfRound.properties;
    expect(Object.keys(round)).toEqual(
      expect.arrayContaining(["currentPhase", "roundsInProgress", "verifyAt"])
    );
    expect(round.currentRound?.description).toContain("NOT a claim that submissions are open");
  });

  it("emits the authored object contract for the Docs page", () => {
    const page = catalog.entries.find((entry) => entry.id === "stellarDocs.get_doc_page")!;
    expect(page.description).toMatch(/Returns: .*url, path, title, and content/);
    expect(page.inputSchema).toMatchObject({ required: ["path"], properties: { path: { type: "string" } } });
    expect(Object.keys((page.inputSchema as { properties: Record<string, unknown> }).properties)).toEqual(["path"]);
    expect((page.transport as { mintlify?: unknown }).mintlify).toEqual({ endpoint: "page" });
    const output = page.outputSchema as { required: string[]; properties: Record<string, unknown> };
    expect(output.required).toEqual(["url", "path", "title", "content"]);
    expect(Object.keys(output.properties).sort()).toEqual(["content", "path", "title", "url"]);
  });

  it("declares build authority only on the exact whole-skill role map", () => {
    const roles = new Map(
      catalog.entries
        .filter((entry) => entry.buildAuthorityRoles)
        .map((entry) => [entry.id, entry.buildAuthorityRoles])
    );
    expect([...roles.entries()]).toEqual([
      ["skills.stellar-dev.dapp", ["dapp", "sdk-integration"]],
      ["skills.stellar-dev.data", ["infrastructure"]],
      ["skills.stellar-dev.smart-contracts", ["contract"]],
      ["skills.stellar-dev.standards", ["protocol"]]
    ]);
  });
});

describe("x-routing ingestion — routingKeywords and routingPhrases fields", () => {
  const expectedExposedRoutingIds = [
    "scout.analyzeEcosystem",
    "scout.compareHackathons",
    "scout.explainRepo",
    "scout.getAwardRoundCoverage",
    "scout.getBuilders",
    "scout.getChangelog",
    "scout.getChanges",
    "scout.getClusters",
    "scout.getHackathon",
    "scout.getHackathons",
    "scout.getLeaderboard",
    "scout.getPartner",
    "scout.getPartners",
    "scout.getPeople",
    "scout.getRepoTrust",
    "scout.getRfps",
    "scout.getSkill",
    "scout.getStablecoins",
    "scout.getStatus",
    "scout.getTokenIntegrations",
    "scout.hackathonBrief",
    "scout.listAudits",
    "scout.listContracts",
    "scout.listSkills",
    "scout.resolveProject",
    "scout.scfPitch",
    "scout.searchHackathonBuilds",
    "scout.searchProjects",
    "scout.searchRepos",
    "scout.searchResearch",
    "scout.vetIdea"
  ];

  function sourceExposedRoutingIds(): string[] {
    const inventory = JSON.parse(
      readFileSync(join(ROOT, "inventory", "stellar-light.json"), "utf8")
    ) as {
      openapi: {
        paths: Record<string, Record<string, {
          operationId?: string;
          "x-routing"?: unknown;
        }>>;
      };
    };
    const ids: string[] = [];
    for (const [path, pathItem] of Object.entries(inventory.openapi.paths)) {
      for (const [method, operation] of Object.entries(pathItem)) {
        if (!operation.operationId || operation["x-routing"] === undefined) continue;
        if (EXCLUDED_SCOUT_OPS.has(`${method.toUpperCase()} ${path}`)) continue;
        ids.push(`scout.${operation.operationId}`);
      }
    }
    return ids.sort();
  }

  it("attaches routingKeywords to exactly the exposed scout ops that publish x-routing", () => {
    const withField = catalog.entries.filter((entry) => (entry.routingKeywords ?? []).length > 0);
    expect(sourceExposedRoutingIds()).toEqual(expectedExposedRoutingIds);
    expect(withField.map((entry) => entry.id).sort()).toEqual(expectedExposedRoutingIds);
    for (const entry of withField) {
      expect(entry.service, entry.id).toBe("scout");
      expect(entry.kind, entry.id).toBe("operation");
    }
  });

  it("keeps routingKeywords disjoint from keywords and within the cap", () => {
    for (const entry of catalog.entries) {
      const routing = entry.routingKeywords ?? [];
      if (routing.length === 0) continue;
      expect(routing.length, entry.id).toBeLessThanOrEqual(256);
      const kw = new Set(entry.keywords ?? []);
      for (const token of routing) {
        expect(kw.has(token), `${entry.id}: token "${token}" rides both blends`).toBe(false);
      }
    }
  });

  it("preserves bounded positive source phrases only on exposed Scout operations", () => {
    const withPhrases = catalog.entries.filter((entry) => (entry.routingPhrases ?? []).length > 0);
    expect(withPhrases.map((entry) => entry.id).sort()).toEqual(expectedExposedRoutingIds);
    for (const entry of withPhrases) {
      expect(entry.service, entry.id).toBe("scout");
      expect(entry.kind, entry.id).toBe("operation");
      expect(
        entry.routingPhrases!.reduce((total, phrase) => total + phrase.tokens.length, 0),
        entry.id
      ).toBeLessThanOrEqual(256);
      for (const phrase of entry.routingPhrases!) {
        expect(phrase.tokens.length, `${entry.id}:${phrase.field}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("keeps the published multiword leaderboard keyword as one source phrase", () => {
    const leaderboard = catalog.entries.find((entry) => entry.id === "scout.getLeaderboard");
    expect(leaderboard?.routingPhrases).toContainEqual({
      field: "keywords",
      tokens: ["top", "projects"]
    });
  });

  it("drops notFor — cross-op routing clauses never become this op's vocabulary", () => {
    // getBuilders' x-routing notFor names getLeaderboard and must not enter routingKeywords.
    const builders = catalog.entries.find((e) => e.id === "scout.getBuilders");
    expect(builders?.routingKeywords ?? []).not.toContain("leaderboard");
    expect(builders?.routingPhrases ?? []).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ tokens: expect.arrayContaining(["leaderboard"]) })])
    );
  });

  it("ADR-0003 guard scans routingKeywords like any other emitted text", () => {
    const entries = catalog.entries.map((e) => ({ ...e }));
    const victim = entries.find((e) => e.id === "scout.getBuilders")!;
    victim.routingKeywords = [...(victim.routingKeywords ?? []), "scout.partnerAssistant"];
    expect(() => assertNoNonExposedRefs(entries)).toThrow(/ADR-0003 leak/);
  });

  it("ADR-0003 guard scans routingPhrases like any other emitted text", () => {
    const entries = catalog.entries.map((entry) => ({ ...entry }));
    const victim = entries.find((entry) => entry.id === "scout.getBuilders")!;
    victim.routingPhrases = [
      ...(victim.routingPhrases ?? []),
      { field: "useWhen", tokens: ["scout.partnerAssistant", "lookup"] }
    ];
    expect(() => assertNoNonExposedRefs(entries)).toThrow(/ADR-0003 leak/);
  });
});

describe("x-side-effecting exposure gate (coverage review 2026-07-12)", () => {
  const specWith = (marked: boolean) => ({
    paths: {
      "/api/new-write": { post: { operationId: "newWrite", ...(marked ? { "x-side-effecting": true } : {}) } },
      "/api/read": { get: { operationId: "read" } }
    }
  });

  it("breaks the build when an upstream-marked op is not in the exclusion data", () => {
    expect(() => assertSideEffectingOpsExcluded(specWith(true), new Set())).toThrow(
      /exposure gate: upstream marks "POST \/api\/new-write" x-side-effecting/
    );
  });

  it("passes when the marked op is excluded, and ignores unmarked ops", () => {
    expect(() =>
      assertSideEffectingOpsExcluded(specWith(true), new Set(["POST /api/new-write"]))
    ).not.toThrow();
    expect(() => assertSideEffectingOpsExcluded(specWith(false), new Set())).not.toThrow();
  });

  it("holds on the committed inventory: every live-marked scout op is excluded", () => {
    const inv = JSON.parse(readFileSync(join(ROOT, "inventory", "stellar-light.json"), "utf8"));
    expect(() => assertSideEffectingOpsExcluded(inv.openapi, EXCLUDED_SCOUT_OPS)).not.toThrow();
    // The gate is live, not vacuous: the inventory really carries marked ops.
    const marked = Object.entries(inv.openapi.paths as Record<string, Record<string, unknown>>)
      .flatMap(([p, item]) =>
        Object.entries(item).filter(([, op]) => (op as Record<string, unknown>)?.["x-side-effecting"] === true).map(() => p)
      );
    expect(marked.length).toBeGreaterThanOrEqual(3);
  });
});

describe("skills are read-only catalog entries (ADR-0012)", () => {
  it("skill and section entries carry no callable schema", () => {
    for (const entry of catalog.entries) {
      if (entry.kind !== "skill" && entry.kind !== "skill-section") continue;
      expect(entry.inputSchema, entry.id).toBeNull();
      expect(entry.outputSchema, entry.id).toBeNull();
    }
  });

  it("no committed entry carries a runnable flag", () => {
    // Asserted on raw bytes because loadManifest strips unknown keys.
    const rawEntries = JSON.parse(raw).entries as Array<Record<string, unknown>>;
    expect(rawEntries.filter((entry) => "runnable" in entry)).toEqual([]);
  });
});

describe("output schema fitting keeps what a valid response can be", () => {
  const entryOf = (id: string): CatalogEntry => {
    const entry = catalog.entries.find((candidate) => candidate.id === id);
    if (!entry) throw new Error(`missing ${id}`);
    return entry;
  };
  type Node = Record<string, any>;

  it("does not contradict an empty projects_search answer", () => {
    const entry = entryOf("lumenloop.projects_search");
    // Upstream writes the answer as a root union, and one branch is the empty page.
    const branches = (entry.outputSchema as Node).anyOf as Node[];
    expect(branches.some((branch) => branch.properties.items.maxItems === 0)).toBe(true);
    expect(branches.some((branch) => branch.properties.items.minItems >= 1)).toBe(true);

    const fitted = describeOutputSchema(entry) as Node;
    expect(fitted.properties.items.minItems ?? 0).toBe(0);
    expect(fitted.properties.items.maxItems).toBeUndefined();
    expect(validateArgs(fitted, { items: [], nextCursor: null, parts: [], total: 0 })).toEqual([]);
    // The rows keep their type: the merge widened the bounds, it did not drop the row shape.
    expect(Object.keys(fitted.properties.items.items.properties)).toContain("slug");
  });

  it("keeps the fields of every root-union branch whose shapes differ", () => {
    const withRows = (items: Node) => ({
      type: "object",
      properties: { items: { type: "array", items }, state: { type: "string" } },
      required: ["items", "state"]
    });
    const entry = {
      ...entryOf("lumenloop.projects_search"),
      id: "lumenloop.fixture_row_union",
      description: "Quokka ledger fixture rows.",
      outputSchema: {
        oneOf: [
          withRows({ type: "object", properties: { slug: { type: "string" }, name: { type: "string" } } }),
          withRows({ type: "object", properties: { slug: { type: "string" }, quokkaScore: { type: "number" } } }),
          { type: "object", properties: { state: { type: "number" } }, required: ["state"] }
        ]
      }
    } as CatalogEntry;
    const fixture = loadManifest({ ...JSON.parse(raw), entries: [...JSON.parse(raw).entries, entry] });

    const hit = searchCatalogPage(fixture, { query: "quokka ledger fixture rows", limit: 3 }).hits
      .find((candidate) => candidate.id === entry.id);
    expect(hit?.outputItemKeys).toEqual({ items: ["name", "quokkaScore", "slug"] });

    // A type over the size bound renders its root union as one object (a bound of 0 forces it).
    const fitted = fitOutputSchema(entry.outputSchema as never, "FixtureOutput", 0);
    const merged = fitted.schema as Node;
    expect(fitted.mergedUnion).toBe(true);
    // Two row shapes stay two arms, and a field typed two ways stays a union of both.
    expect(merged.properties.items.anyOf.map((arm: Node) => Object.keys(arm.items.properties))).toEqual([
      ["slug", "name"],
      ["slug", "quokkaScore"]
    ]);
    expect(merged.properties.state.anyOf).toEqual([{ type: "string" }, { type: "number" }]);
    // Only a field every branch requires stays required.
    expect(merged.required).toEqual(["state"]);
  });

  it("keeps the null arm of a collapsed object in the schema and in the rendered type", () => {
    const entry = entryOf("scout.searchProjects");
    const upstream = (entry.outputSchema as Node).properties.projects.items.properties;
    const fitted = (describeOutputSchema(entry) as Node).properties.projects.items.properties;
    const typeBlock = renderOutputBlock(describeOutputSchema(entry) as never, "Output");
    for (const field of ["onchain", "audits"]) {
      // The upstream field is an object or null, and fitting collapses the object to its field names.
      expect(upstream[field].type, field).toEqual(["object", "null"]);
      expect(fitted[field].properties, field).toBeUndefined();
      expect(fitted[field].type, field).toEqual(["object", "null"]);
      expect(typeBlock, field).toMatch(new RegExp(`${field}\\??: Record<string, unknown> \\| null;`));
    }
  });

  it("renders a tuple as a tuple unless every position has the row type", () => {
    const tuple = (prefixItems: Node[], items: Node) => ({
      type: "object",
      properties: { value: { type: "array", prefixItems, items } }
    });
    const typeOf = (schema: Node) => renderOutputBlock(schema as never, "T").replace(/\s+/g, " ");

    expect(typeOf(tuple([{ type: "string" }], { type: "number" }))).toContain("value?: [string, ...number[]];");
    // NG writes "one or more rows" as a prefix and a rest of the same type: that is a list.
    expect(typeOf(tuple([{ type: "number" }], { type: "number" }))).toContain("value?: number[];");

    // The signature a model reads is rendered the same way.
    const entry = {
      ...entryOf("lumenloop.projects_search"),
      outputSchema: tuple([{ type: "string" }], { type: "number" })
    } as CatalogEntry;
    expect(renderSignature(entry)?.replace(/\s+/g, " ")).toContain("value?: [string, ...number[]];");
  });

  it("renders Draft 2020-12 maxItems: 0 empty-array branches as [] without mutating the schema", () => {
    const typeOf = (schema: Node) => renderOutputBlock(schema as never, "T").replace(/\s+/g, " ");
    const emptyItemsFalse: Node = {
      type: "object",
      properties: { items: { type: "array", items: false, maxItems: 0 } }
    };
    const snapshot = structuredClone(emptyItemsFalse);
    expect(typeOf(emptyItemsFalse)).toContain("items?: [];");
    expect(emptyItemsFalse).toEqual(snapshot);

    expect(
      typeOf({ type: "object", properties: { items: { type: "array", maxItems: 0 } } })
    ).toContain("items?: [];");
    expect(
      typeOf({ type: "object", properties: { items: { type: ["array", "null"], items: false, maxItems: 0 } } })
    ).toContain("items?: [] | null;");
    expect(
      typeOf({
        type: "object",
        properties: {
          a: { type: "array", maxItems: 0, prefixItems: [{ type: "string" }], items: false },
          b: { type: "array", maxItems: 0, prefixItems: [{ type: "string" }], items: { type: "number" } },
          c: { type: ["array", "null"], maxItems: 0, prefixItems: [{ type: "string" }], items: false }
        }
      })
    ).toContain("a?: []; b?: []; c?: [] | null;");

    // Live Lumenloop empty-array branches omit prefixItems: [] and still render as [] rather than unknown[].
    for (const id of [
      "lumenloop.funding_search",
      "lumenloop.knowledge_search",
      "lumenloop.projects_search",
      "lumenloop.terms_list"
    ]) {
      const branches = (entryOf(id).outputSchema as Node).anyOf as Node[];
      const emptyBranch = branches.find((branch) =>
        Object.values(branch.properties ?? {}).some((prop: any) => prop?.type === "array" && prop?.maxItems === 0)
      );
      expect(emptyBranch, id).toBeDefined();
      const rendered = renderOutputBlock(emptyBranch as never, "Empty");
      expect(rendered, id).toContain(": [];");
      expect(rendered, id).not.toContain("unknown[]");
    }
  });
});

describe("loadManifest", () => {
  it("rejects malformed input", () => {
    expect(() => loadManifest(null)).toThrow();
    expect(() => loadManifest({ version: 1 })).toThrow();
    expect(() => loadManifest({ version: 1, generatedAt: "x", entries: [{}] })).toThrow();
    expect(() =>
      loadManifest({
        version: 1,
        generatedAt: "2026-07-01T00:00:00Z",
        entries: [
          {
            id: "x.y",
            service: "not-a-service",
            kind: "operation",
            description: "d",
            inputSchema: null,
            outputSchema: null,
            transport: null,
            provenance: { source: "s", fetchedAt: "t" }
          }
        ]
      })
    ).toThrow();
  });

  it("accepts a minimal well-formed catalog", () => {
    const minimal = {
      version: 1,
      generatedAt: "2026-07-01T00:00:00Z",
      entries: [
        {
          id: "scout.getStatus",
          service: "scout",
          kind: "operation",
          description: "Service health",
          inputSchema: { type: "object", properties: {} },
          outputSchema: null,
          transport: { type: "http", method: "GET", path: "/api/status" },
          provenance: { source: "https://example.com", fetchedAt: "2026-07-01T00:00:00Z" }
        }
      ]
    };
    expect(loadManifest(minimal).entries).toHaveLength(1);
  });
});
