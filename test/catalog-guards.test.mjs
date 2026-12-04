/**
 * Builder drift-guard tests for exposure and emitted-text guards (scripts/build-catalog.mjs).
 * Plain .test.mjs because tsconfig excludes plain JS scripts; build-catalog.mjs is main-guarded.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertNoNonExposedRefs,
  assertBuildAuthorityIdsResolve,
  assertLumenloopExposureResolves,
  assertScoutExclusionsResolve,
  assertSideEffectingOpsExcluded,
  buildScout,
  guardedExtractKeywords
} from "../scripts/build-catalog.mjs";
import { extractRoutingExclusions, extractRoutingPhrases } from "../src/catalog/extract-routing-phrases.ts";
import { extractKeywords } from "../src/catalog/extract-keywords.ts";
import {
  SCORED_DESCRIPTION_SOURCE_MAX_CHARS,
  operationDescriptions,
  rewriteScoutRefs,
  scoutRefRewrites
} from "../scripts/description-notes.mjs";
import { EXCLUDED_LUMENLOOP_OPS, NON_EXPOSED_SCOUT_OP_NAMES, scrubNonExposedRefs } from "../scripts/exposure.mjs";
import { assertNoNonExposedRefsInText } from "../scripts/emitted-text-guard.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_ENTRIES = JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8")).entries;
const SCOUT_INVENTORY = JSON.parse(readFileSync(join(ROOT, "inventory", "stellar-light.json"), "utf8"));
const LUMENLOOP_INVENTORY = JSON.parse(readFileSync(join(ROOT, "inventory", "lumenloop.json"), "utf8"));
const ORIGINAL_SCOUT = buildScout(SCOUT_INVENTORY);

describe("Lumenloop exposure lists cover every inventoried tool name", () => {
  const withTool = (tool) => ({ ...LUMENLOOP_INVENTORY, tools: [...LUMENLOOP_INVENTORY.tools, tool] });
  // A keyed-only tool reaches the inventory as a name with no schema or prose.
  const privateStub = (name) => ({ name, partner_stub: true });

  it("accepts the committed inventory", () => {
    expect(() => assertLumenloopExposureResolves(LUMENLOOP_INVENTORY)).not.toThrow();
  });

  it("stops the build on a private stub that no list names, so the text guard cannot miss its name", () => {
    const name = "projects_ledger_list";
    expect(EXCLUDED_LUMENLOOP_OPS.has(name)).toBe(false);
    // Unlisted, the guard lets the bare name through emitted prose.
    expect(() => assertNoNonExposedRefsInText(`Use ${name} for this.`, "fixture")).not.toThrow();
    expect(() => assertLumenloopExposureResolves(withTool(privateStub(name)))).toThrow(
      new RegExp(`neither admitted nor excluded: ${name}`)
    );
  });

  it("accepts a private stub whose name the text guard already scans for", () => {
    const [name] = EXCLUDED_LUMENLOOP_OPS;
    expect(() => assertNoNonExposedRefsInText(`Use ${name} for this.`, "fixture")).toThrow(/ADR-0003 leak/);
    const withoutIt = LUMENLOOP_INVENTORY.tools.filter((tool) => tool.name !== name);
    expect(() =>
      assertLumenloopExposureResolves({ ...LUMENLOOP_INVENTORY, tools: [...withoutIt, privateStub(name)] })
    ).not.toThrow();
  });

  it("rejects budget, missing, unknown, or mismatched spend on admitted tools", () => {
    const withSpend = (name, spend) => ({
      ...LUMENLOOP_INVENTORY,
      tools: LUMENLOOP_INVENTORY.tools.map((tool) =>
        tool.name === name ? { ...tool, spend } : tool
      )
    });
    for (const badSpend of ["budget", undefined, "paid", "none"]) {
      expect(() => assertLumenloopExposureResolves(withSpend("projects_search", badSpend)))
        .toThrow(/declares spend .* \(expected "allowance" per LUMENLOOP_ALLOWANCE_READ_OPS\)/);
    }
    for (const badSpend of ["budget", undefined, "paid", "allowance"]) {
      expect(() => assertLumenloopExposureResolves(withSpend("projects_get", badSpend)))
        .toThrow(/declares spend .* \(expected "none" per LUMENLOOP_ALLOWANCE_READ_OPS\)/);
    }
    const withOpenApiSpend = (name, xSpend) => ({
      ...LUMENLOOP_INVENTORY,
      openapi: {
        ...LUMENLOOP_INVENTORY.openapi,
        paths: {
          ...LUMENLOOP_INVENTORY.openapi.paths,
          [`/tools/${name}`]: {
            ...LUMENLOOP_INVENTORY.openapi.paths[`/tools/${name}`],
            post: { ...LUMENLOOP_INVENTORY.openapi.paths[`/tools/${name}`].post, "x-spend": xSpend }
          }
        }
      }
    });
    for (const badSpend of ["budget", undefined, "paid", "none"]) {
      expect(() => assertLumenloopExposureResolves(withOpenApiSpend("funding_search", badSpend)))
        .toThrow(/declares OpenAPI x-spend .* \(expected "allowance" per LUMENLOOP_ALLOWANCE_READ_OPS\)/);
    }
  });
});

describe("operationDescriptions — one scored-versus-full rule for every service", () => {
  const TAIL = "Quokka settlement ledgers reconcile the zymurgy corridor.";
  const longDescription = (lead) => {
    const filler = "This sentence only makes the upstream text long enough to count as reference prose. ";
    return `${lead} ${filler.repeat(Math.ceil(SCORED_DESCRIPTION_SOURCE_MAX_CHARS / filler.length))}${TAIL}`;
  };

  it("scores a long Scout description by its opening sentence and keeps all of it for describe", () => {
    const changed = structuredClone(SCOUT_INVENTORY);
    const operation = changed.openapi.paths["/api/hackathons"].get;
    operation.description = longDescription("Lists hackathon events.");
    const entry = buildScout(changed).entries.find((entry) => entry.id === "scout.getHackathons");
    const original = ORIGINAL_SCOUT.entries.find((entry) => entry.id === "scout.getHackathons");

    expect(entry.fullDescription).toContain(TAIL);
    expect(entry.description).not.toContain("Quokka");
    expect(entry.description).not.toContain("zymurgy");
    expect(entry.description.length).toBeLessThan(entry.fullDescription.length);
    // The summary is the opening sentence, and scored text still starts with it.
    expect(entry.description.startsWith(operation.summary)).toBe(true);
    // Only the changed operation is split; its schemas and every other entry are untouched.
    expect({ ...entry, description: original.description, fullDescription: undefined }).toEqual({
      ...original,
      fullDescription: undefined
    });
    expect(buildScout(changed).entries.filter((other) => other.id !== entry.id))
      .toEqual(ORIGINAL_SCOUT.entries.filter((other) => other.id !== entry.id));
    expect(() => assertNoNonExposedRefs([entry])).not.toThrow();
  });

  it("keeps a catalog note in both texts of a long Scout description", () => {
    const changed = structuredClone(SCOUT_INVENTORY);
    changed.openapi.paths["/api/partners"].get.description = longDescription("Lists partner records.");
    const entry = buildScout(changed).entries.find((entry) => entry.id === "scout.getPartners");
    const note = "Catalog note: this is the partner and service-provider DIRECTORY";
    expect(entry.description).toContain(note);
    expect(entry.fullDescription).toContain(note);
    expect(entry.fullDescription).toContain(TAIL);
    expect(entry.description).not.toContain("zymurgy");
  });

  it("leaves a short description as one text unless a reference note needs the second", () => {
    expect(operationDescriptions({ description: "Short.", note: "Catalog note: n." })).toEqual({
      description: "Short.\n\nCatalog note: n."
    });
    // A reference note is for describe alone: it never joins the scored text.
    expect(operationDescriptions({ description: "Short.", note: "Catalog note: n.", reference: "Follow-up call: x." }))
      .toEqual({
        description: "Short.\n\nCatalog note: n.",
        fullDescription: "Short.\n\nCatalog note: n.\n\nFollow-up call: x."
      });
    const long = operationDescriptions({ description: longDescription("Lead."), reference: "Follow-up call: x." });
    expect(long.description).toBe("Lead.");
    expect(long.fullDescription.endsWith(`${TAIL}\n\nFollow-up call: x.`)).toBe(true);
  });
});

describe("Scout exposure data matches the source contract", () => {
  const inventory = SCOUT_INVENTORY;

  it("accepts the current contract and still rejects a removed excluded operation", () => {
    expect(() => assertScoutExclusionsResolve(inventory.openapi)).not.toThrow();
    const changed = structuredClone(inventory.openapi);
    delete changed.paths["/api/feedback"].post;
    expect(() => assertScoutExclusionsResolve(changed)).toThrow("no longer present");
  });

  it("requires an exposure decision when a skill-only collection enters OpenAPI", () => {
    const changed = structuredClone(inventory.openapi);
    changed.paths["/api/repos"] = { get: { operationId: "listRepos" } };
    expect(() => assertScoutExclusionsResolve(changed)).toThrow("Previously unlisted Scout paths");
  });

  it("rejects a renamed excluded operation even when its path stays the same", () => {
    const changed = structuredClone(inventory.openapi);
    changed.paths["/api/quality"].get.operationId = "renamedQualityReport";
    expect(() => assertScoutExclusionsResolve(changed)).toThrow("operation names changed");
  });

  function withReviewOperation() {
    const changed = structuredClone(inventory.openapi);
    changed.paths["/api/hackathons/review"] = {
      get: {
        operationId: "reviewSubmission",
        summary: "Review a hackathon project from its GitHub or DoraHacks link",
        parameters: [{ name: "link", in: "query", required: true, schema: { type: "string" } }],
        "x-routing": { purpose: "Review my hackathon submission before I apply to SCF." }
      }
    };
    return changed;
  }

  it("accepts the reviewed submission operation when listed but never emits it", () => {
    const changed = withReviewOperation();
    expect(() => assertScoutExclusionsResolve(changed)).not.toThrow();
    const built = buildScout({ ...inventory, openapi: changed });
    expect(built.entries).toEqual(ORIGINAL_SCOUT.entries);
    expect([...built.routingPhraseExtras]).toEqual([...ORIGINAL_SCOUT.routingPhraseExtras]);
    expect([...built.routingExtras]).toEqual([...ORIGINAL_SCOUT.routingExtras]);
    expect(scoutRefRewrites(changed).some(([from]) => from.includes("/api/hackathons/review")))
      .toBe(false);
  });

  it("rejects a renamed review operation", () => {
    const changed = withReviewOperation();
    changed.paths["/api/hackathons/review"].get.operationId = "renamedReviewSubmission";
    expect(() => assertScoutExclusionsResolve(changed)).toThrow("operation names changed");
  });

  it("rejects a review operation without an operationId", () => {
    const changed = withReviewOperation();
    delete changed.paths["/api/hackathons/review"].get.operationId;
    expect(() => assertScoutExclusionsResolve(changed)).toThrow("operation names changed");
  });

  it("keeps review excluded even if upstream marks it side-effecting", () => {
    const changed = withReviewOperation();
    changed.paths["/api/hackathons/review"].get["x-side-effecting"] = true;
    expect(() => assertSideEffectingOpsExcluded(changed)).not.toThrow();
    expect(buildScout({ ...inventory, openapi: changed }).entries).toEqual(ORIGINAL_SCOUT.entries);
  });

  it.each(["post", "put", "delete", "patch", "head", "options", "trace"])(
    "rejects an unreviewed %s method at the review path, with or without GET",
    (method) => {
      for (const keepGet of [true, false]) {
        const changed = withReviewOperation();
        if (!keepGet) delete changed.paths["/api/hackathons/review"].get;
        changed.paths["/api/hackathons/review"][method] = { operationId: "reviewSubmission" };
        expect(() => assertScoutExclusionsResolve(changed)).toThrow("Unreviewed Scout operation");
      }
    }
  );

  it("rejects an unreviewed method at any excluded path", () => {
    const changed = structuredClone(inventory.openapi);
    changed.paths["/api/partners/onboard"].get = { operationId: "getPartnerOnboarding" };
    expect(() => assertScoutExclusionsResolve(changed)).toThrow("Unreviewed Scout operation");
  });

  it("accepts path metadata without treating it as a newly listed operation", () => {
    const changed = withReviewOperation();
    Object.assign(changed.paths["/api/hackathons/review"], { parameters: [], summary: "Review" });
    expect(() => assertScoutExclusionsResolve(changed)).not.toThrow();
  });
});

describe("assertNoNonExposedRefs — all emitted schema JSON follows ADR-0003", () => {
  const textFields = {
    description: (text) => text,
    knownAliases: (text) => [text],
    knownAliasTriggers: (text) => [text],
    inputSchema: (text) => ({ type: "object", properties: { value: { description: text } } }),
    outputSchema: (text) => ({ type: "object", properties: { value: { description: text } } })
  };

  for (const [field, value] of Object.entries(textFields)) {
    it.each(["reviewSubmission", "getRwaAssets"])(`rejects bare %s in ${field}`, (name) => {
      const entry = MANIFEST_ENTRIES.find((entry) => entry.id === "scout.searchProjects");
      expect(() => assertNoNonExposedRefs([{ ...entry, [field]: value(`Use ${name} here.`) }]))
        .toThrow(/ADR-0003 leak/);
    });
  }

  it("rejects an excluded child path after the Scout rewrite", () => {
    const text = "See GET /api/hackathons/review before you apply.";
    const description = rewriteScoutRefs(text, scoutRefRewrites(SCOUT_INVENTORY.openapi));
    expect(description).toBe(text);
    const entry = MANIFEST_ENTRIES.find((entry) => entry.id === "scout.getHackathons");
    expect(() => assertNoNonExposedRefs([{ ...entry, description }])).toThrow(/ADR-0003 leak/);
  });

  it("passes on the committed entries (the build's own steady state)", () => {
    expect(() => assertNoNonExposedRefs(MANIFEST_ENTRIES)).not.toThrow();
  });

  it("a planted non-exposed op inside an operation inputSchema trips the build", () => {
    const planted = MANIFEST_ENTRIES.map((entry) =>
      entry.id === "scout.searchProjects"
        ? {
            ...entry,
            inputSchema: {
              ...entry.inputSchema,
              description: "submit corrections with scout.submitFeedback"
            }
          }
        : entry
    );
    expect(() => assertNoNonExposedRefs(planted)).toThrow(/ADR-0003 leak/);
  });

  it("a planted excluded path inside an operation outputSchema trips the build", () => {
    const planted = MANIFEST_ENTRIES.map((entry) =>
      entry.id === "scout.searchProjects"
        ? {
            ...entry,
            outputSchema: {
              ...entry.outputSchema,
              description: "aggregated from POST /api/feedback"
            }
          }
        : entry
    );
    expect(() => assertNoNonExposedRefs(planted)).toThrow(/ADR-0003 leak/);
  });

  it("scrubs excluded endpoint prose from the generated operation schemas", () => {
    const projects = MANIFEST_ENTRIES.find((entry) => entry.id === "scout.searchProjects");
    const schema = JSON.stringify(projects.outputSchema);
    expect(schema).not.toContain("POST /api/feedback");
    expect(schema).toContain("Aggregated nightly from upstream feedback vote kinds.");
  });
});

describe("retired qualified skill ids are non-exposed references on every guard path (ADR-0012)", () => {
  // The twelve skills that left the catalog when Raven pinned only the SDF skills.
  const RETIRED_QUALIFIED_SKILL_IDS = [
    "skills.lumenloop.scf-submission-radar",
    "skills.lumenloop.stellar-builder-quickstart",
    "skills.lumenloop.stellar-content-auditor",
    "skills.lumenloop.stellar-ecosystem-digest",
    "skills.lumenloop.stellar-ecosystem-scout",
    "skills.lumenloop.stellar-integration-finder",
    "skills.lumenloop.stellar-project-dossier",
    "skills.openzeppelin-stellar.develop-secure-contracts",
    "skills.openzeppelin-stellar.setup-stellar-contracts",
    "skills.openzeppelin-stellar.upgrade-stellar-contracts",
    "skills.stellar-light.stellar-scout",
    "skills.trustless-work.trustless-work-dev"
  ];
  const skillEntry = MANIFEST_ENTRIES.find((entry) => entry.kind === "skill");

  it.each(
    RETIRED_QUALIFIED_SKILL_IDS.flatMap((id) => [id, `${id}#when-to-use-this-skill`, `${id}#file:reference/api.md`])
  )("rejects and scrubs %s", (reference) => {
    expect(() =>
      assertNoNonExposedRefs([{ ...skillEntry, description: `Read ${reference} first.` }])
    ).toThrow(/retired-skill reference/);
    expect(() => assertNoNonExposedRefsInText(`Read \`${reference}\` first.`, "emitted prose"))
      .toThrow(/retired-skill reference/);
    expect(
      scrubNonExposedRefs(["- Keep this item.", `- Read \`${reference}\` first.`, "- Keep the last item."].join("\n"), "list fixture")
    ).toBe(["- Keep this item.", "- Keep the last item."].join("\n"));
    // Outside a list item the scrub cannot remove the reference, so the read or build stops.
    expect(() => scrubNonExposedRefs(`Read ${reference} first.`, "prose fixture"))
      .toThrow(/Non-exposed skill reference survives/);
  });

  it("leaves a publisher name and every exposed skill id alone", () => {
    const prose =
      "OpenZeppelin, Lumenloop, Stellar Light, and Trustless Work publish skills. " +
      "See openzeppelin-stellar releases, lumenloop.com, and ecosystem-skills/skills/lumenloop/.";
    const exposedIds = MANIFEST_ENTRIES.filter((entry) => entry.kind !== "operation").map((entry) => entry.id);
    expect(exposedIds.length).toBeGreaterThan(0);
    for (const text of [prose, ...exposedIds]) {
      expect(() => assertNoNonExposedRefsInText(text, "emitted prose"), text).not.toThrow();
      expect(scrubNonExposedRefs(`- ${text}`, "list fixture"), text).toBe(`- ${text}`);
    }
    expect(() => assertNoNonExposedRefs([{ ...skillEntry, description: prose }])).not.toThrow();
  });
});

describe("assertBuildAuthorityIdsResolve — role ids are pinned to skills that churn upstream", () => {
  it("passes on the real catalog", () => {
    expect(() => assertBuildAuthorityIdsResolve(MANIFEST_ENTRIES)).not.toThrow();
  });

  it("throws when an upstream rename orphans a role id, instead of dropping the role", () => {
    const entries = MANIFEST_ENTRIES.filter((e) => e.id !== "skills.stellar-dev.dapp");
    expect(() => assertBuildAuthorityIdsResolve(entries)).toThrow(
      /BUILD_AUTHORITY_SKILL_ROLES names skills that no longer exist: skills\.stellar-dev\.dapp/
    );
  });
});


describe("Scout upstream prose follows ADR-0003 before extraction", () => {
  const inventory = SCOUT_INVENTORY;
  const { "/api/hackathons": hackathonsPathItem, ...otherScoutPaths } = inventory.openapi.paths;
  // Place `/api/hackathons` first via structural sharing: avoids cloning the full OpenAPI document
  // on every case and lets throwing guard checks fail on the first path without altering semantics.
  const withHackathonsRouting = (xRouting) => ({
    ...inventory,
    openapi: {
      ...inventory.openapi,
      paths: {
        "/api/hackathons": {
          ...hackathonsPathItem,
          get: { ...hackathonsPathItem.get, "x-routing": xRouting }
        },
        ...otherScoutPaths
      }
    }
  });

  it("drops excluded-name vocabulary from the live 1.9.116 compareHackathons description", () => {
    const changed = structuredClone(inventory);
    const operation = changed.openapi.paths["/api/hackathons/compare"].get;
    operation.description =
      "Side-by-side comparison of 2-5 hackathons by slug: prize pool, submissions, winners, prize per winner and, " +
      "for every event with stored submissions, a `profile` (top categories, Stellar packages, repo activity after " +
      "the event) counted like analyzeHackathonSubmissions. `deltas.facetShifts` names the category and package " +
      "shares that moved most between the events. Curated events add cohort durability. Unresolved slugs return " +
      "source:'not-found'; resolve slugs via getHackathons. Ecosystem-wide totals → use analyzeEcosystem.";
    const entry = buildScout(changed).entries.find((entry) => entry.id === "scout.compareHackathons");
    expect(entry.description).toContain("resolve slugs via getHackathons.");
    const cleanSource = [operation.summary, operation.description.replace("analyzeHackathonSubmissions", "")].join(". ");
    const nameOnlyTokens = extractKeywords("analyzeHackathonSubmissions", { exclude: [cleanSource] });
    expect(nameOnlyTokens).toEqual(["hackathon"]);
    const extracted = guardedExtractKeywords(entry.description);
    expect(extracted).not.toContain("upstream");
    expect(extracted.filter((token) => nameOnlyTokens.includes(token))).toEqual([]);
    expect(() => guardedExtractKeywords("event profile", { exclude: [entry.description] })).not.toThrow();
    expect(() => assertNoNonExposedRefs([entry])).not.toThrow();
  });

  const tokenFields = {
    routingKeywords: { sourceField: "keywords", extract: (text) => extractKeywords(text) },
    routingPhrases: { sourceField: "purpose", extract: (text) => extractRoutingPhrases({ purpose: [text] }) },
    routingExclusions: { sourceField: "notFor", extract: (text) => extractRoutingExclusions([text]) }
  };
  for (const [field, { sourceField, extract }] of Object.entries(tokenFields)) {
    it.each([...NON_EXPOSED_SCOUT_OP_NAMES, "/api/hackathons/review"])(
      `rejects real extracted tokens for %s in ${field} at the raw source`, (reference) => {
        const text = `Use ${reference} here.`;
        expect(extract(text).length).toBeGreaterThan(0);
        const changed = withHackathonsRouting({
          [sourceField]: sourceField === "purpose" ? text : [text]
        });
        expect(() => buildScout(changed)).toThrow(new RegExp(`x-routing\\.${sourceField}`));
      }
    );
  }

  for (const field of ["purpose", "useWhen", "exampleQuestions", "keywords", "notFor"]) {
    it.each(["reviewSubmission", "get_rwa_assets", "/api/hackathons%2Freview", "lumenloop.request_research", "lumenloop.research_request"])(
      `rejects an unhandled reference %s in x-routing.${field}`, (reference) => {
        const text = `Use ${reference} here.`;
        const changed = withHackathonsRouting({
          [field]: field === "purpose" ? text : [text]
        });
        expect(() => buildScout(changed)).toThrow(new RegExp(`x-routing\\.${field}`));
      }
    );
  }

  it("drops excluded notFor targets before scanning emitted tokens", () => {
    const cases = [
      ["reviewSubmission", "judging a single entry", ["judging", "single", "entry"]],
      ["getQualityReport", "reading quality diagnostics", ["reading", "quality", "diagnostics"]],
      ["getRwaAssets", "listing tokenized assets", ["listing", "tokenized", "assets"]]
    ];
    const changed = withHackathonsRouting({
      notFor: cases.map(([target, clause]) => `${clause} -> scout.${target}`)
    });
    const source = buildScout(changed).routingPhraseExtras.get("scout.getHackathons");
    expect(extractRoutingExclusions(source.notFor)).toEqual(
      cases.map(([, , tokens]) => ({ tokens }))
    );
  });

  it.each(["purpose", "useWhen", "exampleQuestions", "keywords"])(
    "scans the full positive x-routing.%s string", (field) => {
      const text = "judging a single entry -> scout.reviewSubmission";
      const changed = withHackathonsRouting({
        [field]: field === "purpose" ? text : [text]
      });
      expect(() => buildScout(changed)).toThrow(new RegExp(`x-routing\\.${field}`));
    }
  );

  it.each([
    "post-submission review", "review submission scoring", "quality report", "RWA assets", "api feedback loop"
  ])("accepts legitimate prose %s across all five x-routing fields", (text) => {
    const changed = withHackathonsRouting({
      purpose: text,
      useWhen: [text],
      exampleQuestions: [text],
      keywords: [text],
      notFor: [text]
    });
    const built = buildScout(changed);
    const entry = built.entries.find((entry) => entry.id === "scout.getHackathons");
    const source = built.routingPhraseExtras.get(entry.id);
    expect(source).toEqual({
      purpose: [text],
      useWhen: [text],
      exampleQuestions: [text],
      keywords: [text],
      notFor: [text]
    });
    expect(() => assertNoNonExposedRefs([{
      ...entry,
      routingKeywords: extractKeywords((built.routingExtras.get(entry.id) ?? []).join("\n")),
      routingPhrases: extractRoutingPhrases(source),
      routingExclusions: extractRoutingExclusions(source.notFor)
    }])).not.toThrow();
  });

  it("preserves a source with only clean notFor strings", () => {
    const notFor = ["historical account balances -> stellarDocs.searchApiRpc"];
    const changed = withHackathonsRouting({ notFor });
    expect(buildScout(changed).routingPhraseExtras.get("scout.getHackathons")).toEqual({
      purpose: [], useWhen: [], exampleQuestions: [], keywords: [], notFor
    });
  });
});

describe("Keyword raw sources follow ADR-0003 before extraction", () => {
  it.each(["reviewSubmission", "getRwaAssets", "/api/hackathons/review"])(
    "rejects real extracted tokens for %s in keywords at the raw source", (reference) => {
      const text = `Use ${reference} here.`;
      expect(extractKeywords(text).length).toBeGreaterThan(0);
      expect(() => guardedExtractKeywords(text)).toThrow(/keyword source/);
      expect(() => guardedExtractKeywords("clean section body", { exclude: [text] }))
        .toThrow(/keyword exclusion source/);
    }
  );

  it.each([
    "post-submission review", "review submission scoring", "quality report", "RWA assets", "api feedback loop"
  ])("accepts legitimate prose %s in keywords", (text) => {
    const keywords = guardedExtractKeywords(text);
    expect(keywords.length).toBeGreaterThan(0);
    const entry = MANIFEST_ENTRIES.find((entry) => entry.id === "scout.searchProjects");
    expect(() => assertNoNonExposedRefs([{ ...entry, keywords }])).not.toThrow();
  });
});
