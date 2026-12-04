import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifyDocsBackend,
  classifyOpenapiOperations,
  diffDocsTitles,
  readHeadJson,
  summarizeDocsAnchors,
  summarizeLumenloop
} from "../scripts/summarize-live-drift.mjs";

const spec = (operation) => ({ paths: { "/api/example": { get: operation } } });

describe("live drift OpenAPI classification", () => {
  it("classifies an x-routing-only change as routing text, not schema", () => {
    const oldSpec = spec({
      operationId: "getExample",
      summary: "Example",
      description: "Read an example",
      "x-routing": { useFor: ["old term"] }
    });
    const nextSpec = spec({
      operationId: "getExample",
      summary: "Example",
      description: "Read an example",
      "x-routing": { useFor: ["new term"] }
    });
    const result = classifyOpenapiOperations(oldSpec, nextSpec, "scout");
    expect(result.textChanged).toEqual(["scout.getExample (GET /api/example)"]);
    expect(result.schemaChanged).toEqual([]);
  });

  it("keeps schema-only changes in the schema bucket", () => {
    const oldSpec = spec({ operationId: "getExample", responses: { 200: { description: "ok" } } });
    const nextSpec = spec({ operationId: "getExample", responses: { 200: { description: "changed" } } });
    const result = classifyOpenapiOperations(oldSpec, nextSpec, "scout");
    expect(result.textChanged).toEqual([]);
    expect(result.schemaChanged).toEqual(["scout.getExample (GET /api/example)"]);
  });

  it("classifies an operationId rename as both surface and routing drift", () => {
    const oldSpec = spec({ operationId: "getExample" });
    const nextSpec = spec({ operationId: "readExample" });
    const result = classifyOpenapiOperations(oldSpec, nextSpec, "scout");
    expect(result.renamed).toEqual([
      "GET /api/example: scout.getExample -> scout.readExample"
    ]);
    expect(result.textChanged).toEqual(["scout.readExample (GET /api/example)"]);
  });
});

const docsInventory = (overrides = {}) => ({
  source: { backend: "mintlify", subdomain: "stellardevelopmentfoundation", authEnv: "MINTLIFY_ASSISTANT_API_KEY" },
  contract: { pageProbe: { resultShape: { content: "string", path: "string" } } },
  pageIndex: { pageCount: 2, indexFiles: [{ path: "/llms.txt", pageCount: 2, sha256: "a" }] },
  ...overrides
});

describe("live drift Stellar Docs classification", () => {
  it("reports changed pages, removed pages, and ambiguous anchor headings", () => {
    const oldIndex = { pages: { "/docs/a": { A: ["a"] }, "/docs/removed": {}, "/docs/held": {} } };
    const nextIndex = { pages: { "/docs/a": { A: ["a", "a-1"] }, "/docs/added": {}, "/docs/held": {} } };
    expect(summarizeDocsAnchors(oldIndex, nextIndex)).toEqual([
      "- src/adapters/stellar-docs-anchors.json: section anchor index changed.",
      "  - changed pages: 2",
      "  - removed pages: 1",
      "  - ambiguous headings: 1"
    ]);
  });

  it("reports only page-index churn when identity and contract hold", () => {
    const next = docsInventory({
      pageIndex: { pageCount: 3, indexFiles: [{ path: "/llms.txt", pageCount: 3, sha256: "b" }] }
    });
    const lines = classifyDocsBackend(docsInventory(), next);
    expect(lines.join("\n")).toContain("llms.txt page index changed (2 -> 3 pages)");
    expect(lines.join("\n")).toContain("/llms.txt: 2 -> 3 pages, content changed");
    expect(lines.join("\n")).not.toContain("backend identity changed");
    expect(lines.join("\n")).not.toContain("response shape changed");
  });

  it("flags a backend identity change and a contract shape change", () => {
    const next = docsInventory({
      source: { backend: "mintlify", subdomain: "other", authEnv: "MINTLIFY_ASSISTANT_API_KEY" },
      contract: { pageProbe: { resultShape: { markdown: "string", path: "string" } } }
    });
    const text = classifyDocsBackend(docsInventory(), next).join("\n");
    expect(text).toContain("backend identity changed");
    expect(text).toContain("response shape changed");
    expect(text).not.toContain("page index changed");
  });

  it("diffs titles as path/title pairs", () => {
    const oldInv = { titles: [{ path: "/docs/a", title: "A" }, { path: "/docs/b", title: "B" }] };
    const nextInv = { titles: [{ path: "/docs/a", title: "A" }, { path: "/docs/b", title: "B2" }] };
    expect(diffDocsTitles(oldInv, nextInv)).toEqual({ added: ["/docs/b B2"], removed: ["/docs/b B"] });
  });
});

describe("live drift Lumenloop classification", () => {
  it("shows Lumenloop stub churn without flagging a public tool contract change", () => {
    const tool = { name: "projects_get", listed_in_public_catalog: true, annotations: { readOnlyHint: true } };
    const stub = (name) => ({ name, listed_in_public_catalog: false, partner_stub: true });
    const oldInv = { publicToolCount: 1, stubToolCount: 1, tools: [tool, stub("account_webhook_get")], skills: [] };
    const nextInv = { ...oldInv, tools: [tool, stub("account_usage_get")] };
    const summary = summarizeLumenloop("inventory/lumenloop.json", oldInv, nextInv).join("\n");
    expect(summary).toContain("public tools added: 0");
    expect(summary).toContain("public tools removed: 0");
    expect(summary).toContain("public policy changes (annotations/spend/async_flow): 0");
    expect(summary).toContain("non-public tool stubs added: 1\n  - account_usage_get");
    expect(summary).toContain("non-public tool stubs removed: 1\n  - account_webhook_get");
  });

  it("reports changes to Lumenloop access tier and lane, including a keyless snapshot", () => {
    const inventory = { tools: [], skills: [], publicToolCount: 0, stubToolCount: 0 };
    const previous = { ...inventory, access: { tier: "guest", lane: "public" } };
    const next = { ...inventory, access: { tier: "partner", lane: "external" } };
    const summary = summarizeLumenloop("inventory/lumenloop.json", previous, next);
    expect(summary).toContain("  - access tier: guest → partner");
    expect(summary).toContain("  - access lane: public → external");
    expect(summarizeLumenloop("inventory/lumenloop.json", next, { ...inventory, access: null }))
      .toContain("  - access tier: partner → none");
  });

  it("reports Lumenloop policy, schema, and text changes together and shows a breaking cursor", () => {
    const oldInv = {
      publicToolCount: 1,
      stubToolCount: 0,
      tools: [{ name: "projects_get", listed_in_public_catalog: true, annotations: { readOnlyHint: true }, spend: "none" }],
      skills: [],
      changelogCursor: { date: "2026-12-02", title: "Earlier change", breaking: false }
    };
    const nextInv = {
      ...oldInv,
      tools: [{ ...oldInv.tools[0], description: "Updated text.", input_schema: {}, spend: "allowance", async_flow: {} }],
      changelogCursor: { date: "2026-12-03", title: "Changed behavior", breaking: true }
    };
    const summary = summarizeLumenloop("inventory/lumenloop.json", oldInv, nextInv).join("\n");
    expect(summary).toContain("public routing text changes (description/when_to_use/returns): 1\n  - lumenloop.projects_get");
    expect(summary).toContain("public schema changes: 1\n  - lumenloop.projects_get");
    expect(summary).toContain("public policy changes (annotations/spend/async_flow): 1\n  - lumenloop.projects_get");
    expect(summary).toContain("Changed behavior (breaking: true)");

    for (const policyChange of [{ annotations: { readOnlyHint: false } }, { spend: "allowance" }, { async_flow: {} }]) {
      const single = summarizeLumenloop("inventory/lumenloop.json", oldInv, {
        ...oldInv,
        tools: [{ ...oldInv.tools[0], ...policyChange }]
      }).join("\n");
      expect(single).toContain("public policy changes (annotations/spend/async_flow): 1\n  - lumenloop.projects_get");
      expect(single).toContain("public routing text changes (description/when_to_use/returns): 0");
      expect(single).toContain("public schema changes: 0");
    }

    const openApiOnlyOld = {
      ...oldInv,
      openapi: { paths: { "/tools/projects_get": { post: { "x-spend": "none" } } } }
    };
    const openApiOnlyNext = {
      ...oldInv,
      openapi: { paths: { "/tools/projects_get": { post: { "x-spend": "budget" } } } }
    };
    expect(summarizeLumenloop("inventory/lumenloop.json", openApiOnlyOld, openApiOnlyNext).join("\n"))
      .toContain("public policy changes (annotations/spend/async_flow): 1\n  - lumenloop.projects_get");
  });
});

describe("live drift HEAD snapshot reads", () => {
  it("reads an inventory larger than the 1 MiB exec buffer default", () => {
    const bytes = Number(
      execFileSync("git", ["cat-file", "-s", "HEAD:inventory/stellar-light.json"], {
        cwd: resolve(import.meta.dirname, ".."),
        encoding: "utf8"
      }).trim()
    );
    expect(bytes).toBeGreaterThan(1024 * 1024);
    const inv = readHeadJson("inventory/stellar-light.json");
    expect(inv?.openapi?.paths).toBeTruthy();
  });

  it("returns null only for a path absent at HEAD", () => {
    expect(readHeadJson("inventory/does-not-exist.json")).toBeNull();
  });
});
