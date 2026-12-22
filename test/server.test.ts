/** MCP tool registration and /docs page tests in Node via an in-memory MCP client. */
import { describe, expect, it, beforeAll, vi } from "vitest";
import { Window } from "happy-dom";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import {
  registerTools,
  SEARCH_CARD_DESCRIPTION_CHARS,
  SEARCH_DEFAULT_LIMIT,
  SEARCH_KINDS,
  SEARCH_NEXT_STEPS_MAX_CHARS,
  type RegisterToolsOptions
} from "../src/mcp/tools";
import * as catalogLoad from "../src/catalog/load";
const { loadCatalog } = catalogLoad;
import { CORROBORATION_GUARD } from "../src/policy/corroboration";
import { clipProse } from "../src/catalog/search";
import { outputSchemaProperties } from "../src/catalog/output-compaction";
import { allowDevUnauthenticated } from "../src/auth/gate";
import type { McpAccessContext } from "../src/server";
import type { ExecuteEvidenceSummary, ExecuteOperationSummary, SourceSummary } from "../src/executor/run";
import {
  DOC_CODEMODE_HELPERS,
  DOC_TRACE_EXAMPLE,
  docsPage,
  getDocCatalogCounts,
  landingPage,
  llmsTxt,
  mcpDiscoveryJson,
  sitemapXml,
  termsPage
} from "../src/site";
import { assertNoNonExposedRefs } from "../scripts/build-catalog.mjs";
import {
  CLAUDE_CODE_TOOL_DESCRIPTION_CAP_CHARS,
  EXPECTED_TOOL_METADATA
} from "./helpers/mcp-tool-metadata";

const oauthAccess: McpAccessContext = { mode: "oauth" };
const apiKeyAccess: McpAccessContext = { mode: "api-key", apiKeyName: "admin" };
const devBypassAccess: McpAccessContext = { mode: "dev-bypass" };

function executeSummaries(
  operationSummary: ExecuteOperationSummary = { total: 0, ok: 0, error: 0, softEmpty: 0 }
): { operationSummary: ExecuteOperationSummary; sourceSummary: SourceSummary; evidenceSummary: ExecuteEvidenceSummary } {
  return {
    operationSummary,
    sourceSummary: {},
    evidenceSummary: {
      kind:
        operationSummary.ok > 0
          ? "service-data"
          : operationSummary.total > 0
            ? "service-inconclusive"
            : "none",
      skillRead: false,
      buildAuthoritySkillIds: [],
      buildAuthorityRoles: [],
      artifactReads: 0
    }
  };
}

// @ts-expect-error API-key access requires a key name.
const apiKeyWithoutName: McpAccessContext = { mode: "api-key" };
// @ts-expect-error OAuth access excludes API-key data.
const oauthWithApiKeyName: McpAccessContext = { mode: "oauth", apiKeyName: "admin" };
// @ts-expect-error Dev-bypass access excludes legacy bypass flags.
const devBypassWithFlag: McpAccessContext = { mode: "dev-bypass", devBypassFired: true };

vi.mock("cloudflare:workers", () => ({
  tracing: {
    async trace<T>(_name: string, fn: () => T | Promise<T>): Promise<T> {
      return await fn();
    }
  },
  WorkerEntrypoint: class WorkerEntrypoint {}
}));
vi.mock("@cloudflare/workers-oauth-provider", () => ({
  default: class OAuthProvider {
    fetch(request: Request): Response {
      const url = new URL(request.url);
      if (url.pathname === "/mcp" && request.method === "OPTIONS") {
        return new Response(null, { status: 204 });
      }
      if (url.pathname === "/mcp") {
        return new Response(null, { status: 401 });
      }
      return new Response(null, { status: 404 });
    }
  }
}));
vi.mock("agents/mcp/server", () => ({
  createMcpHandler: vi.fn(() => () => new Response(null, { status: 404 })),
  getMcpAuthContext: vi.fn(() => undefined)
}));
vi.mock("@cloudflare/codemode", () => ({
  DynamicWorkerExecutor: class DynamicWorkerExecutor {}
}));
vi.mock("../src/executor/run", () => ({
  createExecuteRunner: vi.fn()
}));
vi.mock("../src/demo/chat", () => ({
  handleDemoChat: vi.fn()
}));

type JsonSchema = {
  type?: string;
  properties?: Record<string, JsonSchema & { enum?: string[] }>;
  required?: string[];
};

let client: Client;

async function connectedClient(options: RegisterToolsOptions = {}): Promise<Client> {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerTools(server, options);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const c = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), c.connect(clientTransport)]);
  return c;
}

beforeAll(async () => {
  client = await connectedClient();
});

describe("tool registration", () => {
  it("registers exactly the search and execute tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(["execute", "search"]);
  });

  it("search is ranked discovery plus exact-ID recovery metadata", async () => {
    const { tools } = await client.listTools();
    const search = tools.find((t) => t.name === "search");
    expect(search).toBeDefined();
    const schema = search!.inputSchema as JsonSchema;
    expect(schema.type).toBe("object");
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual([
      "kind",
      "limit",
      "query",
      "reason",
      "recoverFrom",
      "service"
    ]);
    expect(schema.required).toEqual(["query"]);
    expect(schema.properties?.query?.type).toBe("string");
    expect(schema.properties?.kind?.enum).toEqual([...SEARCH_KINDS]);
    expect(schema.properties?.service?.type).toBe("string");
    expect(schema.properties?.limit?.type).toBe("integer");
    // The page ships as compact JSON text only (no duplicate structuredContent); no output schema is advertised.
    expect(search).not.toHaveProperty("outputSchema");
    expect(search!.description!.length).toBeLessThanOrEqual(CLAUDE_CODE_TOOL_DESCRIPTION_CAP_CHARS);
  });

  it("execute has the expected input schema", async () => {
    const { tools } = await client.listTools();
    const execute = tools.find((t) => t.name === "execute");
    expect(execute).toBeDefined();
    const schema = execute!.inputSchema as JsonSchema;
    expect(schema.type).toBe("object");
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual(["code"]);
    expect(schema.required).toEqual(["code"]);
    expect(schema.properties?.code?.type).toBe("string");
  });

  it("exposes titles, annotations, and a text-only execute declaration", async () => {
    const { tools } = await client.listTools();
    const search = tools.find((tool) => tool.name === "search");
    const execute = tools.find((tool) => tool.name === "execute");

    expect(search).toMatchObject(EXPECTED_TOOL_METADATA.search);
    expect(execute).toMatchObject(EXPECTED_TOOL_METADATA.execute);
    expect(search?.annotations).not.toHaveProperty("idempotentHint");
    expect(execute?.annotations).not.toHaveProperty("idempotentHint");
    expect(execute).not.toHaveProperty("outputSchema");

    // The whole contract reaches a client that keeps 4,096 characters;
    // test/mcp-instructions.test.ts holds what it must say.
    expect(execute!.description!.length).toBeLessThanOrEqual(CLAUDE_CODE_TOOL_DESCRIPTION_CAP_CHARS);
  });
});

describe("artifact owner resolution", () => {
  it("OAuth mode passes its subject through unchanged", async () => {
    const { resolveArtifactOwner } = await import("../src/server");
    expect(resolveArtifactOwner("peppered-subject", oauthAccess)).toBe("peppered-subject");
  });

  it("dev loopback bypass gets the fixed local owner only when the gate fired", async () => {
    const { resolveArtifactOwner } = await import("../src/server");
    const gateFired = allowDevUnauthenticated(
      { DEV_ALLOW_UNAUTHENTICATED: "true" } as Env,
      "localhost"
    );
    expect(gateFired).toBe(true);
    expect(resolveArtifactOwner(undefined, devBypassAccess)).toBe("dev-local");
  });

  it("API-key bypass gets no owner even when OAuth props contain a subject", async () => {
    const { resolveArtifactOwner } = await import("../src/server");
    expect(resolveArtifactOwner("stale-oauth-subject", apiKeyAccess)).toBeUndefined();
  });

  it("prod-hostname requests get no dev owner even if the dev env var exists", async () => {
    const { resolveArtifactOwner } = await import("../src/server");
    const gateFired = allowDevUnauthenticated(
      { DEV_ALLOW_UNAUTHENTICATED: "true" } as Env,
      "stellar-raven.example"
    );
    expect(gateFired).toBe(false);
    expect(resolveArtifactOwner(undefined, oauthAccess)).toBeUndefined();
  });
});

describe("public page metadata", () => {
  it("renders the shared navigation links on each public page", () => {
    const navOf = (page: string) => page.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    const landingNav = navOf(landingPage());
    expect(landingNav).toContain('href="/docs"');
    expect(landingNav).toContain('href="/playground"');
    for (const page of [termsPage(), docsPage()]) {
      const nav = navOf(page);
      expect(nav).toContain('href="/"');
      expect(nav).toContain('href="/playground"');
    }
  });

  it("preserves landing JSON-LD and the canonical URL", () => {
    const page = landingPage();

    expect(page).toContain('<link rel="canonical" href="https://raven.stellar.org/"/>');
    expect(page).toContain('<meta property="og:url" content="https://raven.stellar.org/"/>');
    expect(page).toContain('<script type="application/ld+json">');
  });

  it("preserves the terms canonical URL without noindex", () => {
    const page = termsPage();

    expect(page).toContain('<link rel="canonical" href="https://raven.stellar.org/terms"/>');
    expect(page).toContain('<meta property="og:url" content="https://raven.stellar.org/terms"/>');
    expect(page).not.toContain('<meta name="robots" content="noindex"/>');
  });

  it("preserves the docs canonical URL without noindex", () => {
    const page = docsPage();

    expect(page).toContain('<link rel="canonical" href="https://raven.stellar.org/docs"/>');
    expect(page).toContain('<meta property="og:url" content="https://raven.stellar.org/docs"/>');
    expect(page).not.toContain('<meta name="robots" content="noindex"/>');
  });

  it("emits TechArticle JSON-LD on /docs tied to the landing graph", () => {
    const page = docsPage();
    const raw = page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    expect(raw).toBeDefined();
    const data = JSON.parse(raw!) as Record<string, unknown>;
    expect(data["@type"]).toBe("TechArticle");
    expect(data.url).toBe("https://raven.stellar.org/docs");
    expect(data.description).toBe(
      page.match(/<meta name="description" content="([^"]*)"/)?.[1]
    );
    expect(data.isPartOf).toEqual({ "@id": "https://raven.stellar.org/#website" });
    expect(data.about).toEqual({ "@id": "https://raven.stellar.org/#app" });
    const landing = landingPage();
    expect(landing).toContain('"@id":"https://raven.stellar.org/#website"');
    expect(landing).toContain('"@id":"https://raven.stellar.org/#app"');
  });

  it("lists /docs in the sitemap next to /terms", () => {
    const sitemap = sitemapXml();

    expect(sitemap).toContain("<loc>https://raven.stellar.org/docs</loc>");
    expect(sitemap).toContain("<loc>https://raven.stellar.org/terms</loc>");
  });

  it("renders /llms.txt with live catalog counts and no non-exposed refs", () => {
    const text = llmsTxt();
    const counts = getDocCatalogCounts();

    expect(text).toContain("# Stellar Raven");
    expect(text).toContain(
      `${counts.operations} operations, ${counts.skills} skills, ${counts.sections} sections`
    );
    expect(text).toContain("https://raven.stellar.org/mcp");
    expect(text).toContain("https://raven.stellar.org/docs");
    expect(text).toContain("`search`");
    expect(text).toContain("`execute`");
    assertDocsExposureClean(text);
  });

  it("renders /.well-known/mcp.json pointing to the canonical MCP endpoint", () => {
    const data = JSON.parse(mcpDiscoveryJson()) as Record<string, unknown>;

    expect(data.name).toBe("Stellar Raven");
    expect(data.url).toBe("https://raven.stellar.org/mcp");
    expect(data.documentation).toBe("https://raven.stellar.org/docs");
    expect(data.tools).toEqual(["search", "execute"]);
  });

  it("serves GET/HEAD and rejects POST on /llms.txt and /.well-known/mcp.json", async () => {
    const { WorkOSAuthHandler } = await import("../src/auth/workos");
    const env = { OAUTH_PROVIDER: {} } as never;

    for (const [path, expectedType] of [
      ["/llms.txt", "text/plain; charset=utf-8"],
      ["/.well-known/mcp.json", "application/json; charset=utf-8"]
    ] as const) {
      const getRes = await WorkOSAuthHandler.fetch(new Request(`https://raven.stellar.org${path}`), env);
      expect(getRes.status, `GET ${path}`).toBe(200);
      expect(getRes.headers.get("content-type")).toBe(expectedType);
      expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");
      if (path === "/.well-known/mcp.json") {
        expect(getRes.headers.get("access-control-allow-origin")).toBe("*");
      }

      const headRes = await WorkOSAuthHandler.fetch(
        new Request(`https://raven.stellar.org${path}`, { method: "HEAD" }),
        env
      );
      expect(headRes.status, `HEAD ${path}`).toBe(200);
      expect(headRes.headers.get("content-type")).toBe(expectedType);

      const postRes = await WorkOSAuthHandler.fetch(
        new Request(`https://raven.stellar.org${path}`, { method: "POST" }),
        env
      );
      expect(postRes.status, `POST ${path}`).toBe(404);
    }
  });

  it("ships a valid ICO file at public/favicon.ico", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const bytes = readFileSync(join(root, "public", "favicon.ico"));
    expect(bytes.length).toBeGreaterThan(22);
    expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x00, 0x00, 0x01, 0x00]));
    expect(bytes.readUInt16LE(4)).toBeGreaterThanOrEqual(1);
  });
});

/**
 * Runs /docs text through assertNoNonExposedRefs using the manifest's exposed op IDs
 * (assertNoNonExposedRefsInText alone is allowlist-free and cannot catch non-exposed service.op tokens).
 */
function assertDocsExposureClean(pageText: string): void {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const manifest = JSON.parse(
    readFileSync(join(root, "catalog", "manifest.json"), "utf8")
  ) as { entries: { id: string; kind: string }[] };
  // Ids only: the manifest's own text is already guarded at build time and in
  // catalog.test.ts, so re-scanning it here would only slow the page check.
  const exposedOpIds = manifest.entries
    .filter((entry) => entry.kind === "operation")
    .map((entry) => ({ id: entry.id, kind: "operation" }));

  assertNoNonExposedRefs([
    ...exposedOpIds,
    { id: "GET /docs page", kind: "page", description: pageText }
  ]);
}

describe("docs page truthfulness", () => {
  it("keeps the search-to-execute trace example in sync with the current scorer", async () => {
    const { searchCatalogPage } = await import("../src/catalog/search");
    const page = searchCatalogPage(await loadCatalog(), {
      query: DOC_TRACE_EXAMPLE.query,
      limit: DOC_TRACE_EXAMPLE.limit
    });

    expect(page.hits.map((hit) => hit.id)).toEqual(DOC_TRACE_EXAMPLE.hitIds);
    for (const opId of DOC_TRACE_EXAMPLE.executeOperationIds) {
      expect(DOC_TRACE_EXAMPLE.hitIds).toContain(opId);
      expect(docsPage()).toContain(opId);
    }
  });

  it("renders a runnable execute trace that composes the shortlisted operations against manifest schemas", async () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const manifest = JSON.parse(
      readFileSync(join(root, "catalog", "manifest.json"), "utf8")
    ) as {
      entries: {
        id: string;
        kind: string;
        inputSchema?: { properties?: Record<string, unknown> };
        outputSchema?: {
          properties?: Record<
            string,
            { type?: string; items?: { properties?: Record<string, unknown> } }
          >;
        };
      }[];
    };
    const entryFor = (id: string) => {
      const entry = manifest.entries.find((candidate) => candidate.id === id);
      expect(entry, `manifest has no entry for ${id}`).toBeDefined();
      return entry!;
    };

    const win = new Window();
    win.document.write(docsPage());
    const pres = [...win.document.querySelectorAll("pre")];
    expect(pres.length).toBe(2);
    const script = pres[1]!.textContent ?? "";
    win.close();
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
      ...args: string[]
    ) => (...values: unknown[]) => Promise<unknown>;
    const runTrace = new AsyncFunction("scout", "lumenloop", "stellarDocs", "stellarOrg", script);

    const [firstId] = DOC_TRACE_EXAMPLE.executeOperationIds;
    const firstSchema = entryFor(firstId!).outputSchema?.properties ?? {};

    const executeWith = async (firstResponse: unknown, secondResponse: unknown) => {
      const calls: Array<{ id: string; args: Record<string, unknown> }> = [];
      const services: Record<string, Record<string, (args: Record<string, unknown>) => Promise<unknown>>> = {
        scout: {},
        lumenloop: {},
        stellarDocs: {},
        stellarOrg: {}
      };
      for (const entry of manifest.entries) {
        if (entry.kind !== "operation") continue;
        const [svc, op] = entry.id.split(".");
        if (!svc || !op || !(svc in services)) continue;
        services[svc]![op] = async (args: Record<string, unknown>) => {
          expect(DOC_TRACE_EXAMPLE.hitIds, `called op ${entry.id} not in shortlist`).toContain(entry.id);
          const inputKeys = Object.keys(entry.inputSchema?.properties ?? {});
          for (const key of Object.keys(args ?? {})) {
            expect(inputKeys, `${entry.id} has no input field "${key}"`).toContain(key);
          }
          calls.push({ id: entry.id, args });
          return entry.id === firstId ? firstResponse : secondResponse;
        };
      }
      const result = await runTrace(services.scout, services.lumenloop, services.stellarDocs, services.stellarOrg);
      return { calls, result };
    };

    const rowProxy = (field: string, row: Record<string, unknown>) =>
      new Proxy(row, {
        get(target, prop, receiver) {
          if (typeof prop === "string") {
            const itemKeys = Object.keys(firstSchema[field]?.items?.properties ?? {});
            expect(itemKeys, `${field} row has no field "${prop}"`).toContain(prop);
          }
          return Reflect.get(target, prop, receiver);
        }
      });
    const dataProxy = new Proxy(
      { projects: [rowProxy("projects", { name: "ProbeProject" })] } as Record<string, unknown>,
      {
        get(target, prop, receiver) {
          if (typeof prop === "string") {
            expect(firstSchema[prop]?.type, `${firstId} output "${prop}" must be array`).toBe("array");
          }
          return Reflect.get(target, prop, receiver);
        }
      }
    );

    const secondResult = { ok: true, data: { results: [{ id: "res-1" }] } };
    const happy = await executeWith({ ok: true, data: dataProxy }, secondResult);
    expect(happy.calls.map((c) => c.id)).toEqual(DOC_TRACE_EXAMPLE.executeOperationIds);
    expect(JSON.stringify(happy.calls[1]!.args)).toContain("ProbeProject");
    expect(happy.result).toEqual(secondResult);

    const empty = await executeWith({ ok: true, data: { projects: [] } }, secondResult);
    expect(empty.calls.map((c) => c.id)).toEqual([firstId]);
    expect(empty.result).toBeDefined();

    const err = { kind: "error", message: "boom" };
    const failed = await executeWith({ ok: false, error: err }, secondResult);
    expect(failed.calls.map((c) => c.id)).toEqual([firstId]);
    expect(failed.result).toEqual(err);
  });

  it("renders the search block limit from DOC_TRACE_EXAMPLE.limit", () => {
    const html = docsPage();
    const pres = [...html.matchAll(/<pre class="code" tabindex="0">([\s\S]*?)<\/pre>/g)].map(
      (match) => match[1]!
    );
    expect(pres.length).toBe(2);
    const searchBlock = pres[0]!.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
    expect(searchBlock).toContain(`limit: ${DOC_TRACE_EXAMPLE.limit}`);
  });

  it("matches getDocCatalogCounts() to catalog/manifest.json by kind", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "..");
    const manifest = JSON.parse(
      readFileSync(join(root, "catalog", "manifest.json"), "utf8")
    ) as { entries: { kind: string }[] };
    const counts = { operations: 0, skills: 0, sections: 0 };
    for (const entry of manifest.entries) {
      if (entry.kind === "operation") counts.operations++;
      else if (entry.kind === "skill") counts.skills++;
      else if (entry.kind === "skill-section") counts.sections++;
    }
    expect(getDocCatalogCounts()).toEqual(counts);
  });

  it("binds the landing-page counts to the verified catalog constants", () => {
    const page = landingPage();
    const counts = getDocCatalogCounts();
    const total = counts.operations + counts.skills + counts.sections;

    expect([...page.matchAll(/<b>(\d+)<\/b> live operations/g)].map((m) => Number(m[1]))).toEqual([counts.operations]);
    expect([...page.matchAll(/<b>(\d+)<\/b> catalog entries/g)].map((m) => Number(m[1]))).toEqual([total]);
    expect([...page.matchAll(/<b>(\d+)<\/b> playbooks/g)].map((m) => Number(m[1]))).toEqual([counts.skills]);
  });

  it("binds the docs-page counts to the verified catalog constants", () => {
    const page = docsPage();
    const counts = getDocCatalogCounts();

    expect(page).toContain(`<b>${counts.operations} operations</b>`);
    expect(page).toContain(`<b>${counts.skills} skills</b>`);
    expect(page).toContain(`<b>${counts.sections} sections</b>`);
  });

  it("names every codemode helper the sandbox exposes", async () => {
    const { buildCodemodeProvider } = await import("../src/executor/providers");
    const catalog = await loadCatalog();
    const skillSource = (() => {
      throw new Error("skill source is not called when enumerating helper names");
    }) as unknown as Parameters<typeof buildCodemodeProvider>[1];

    // The flat dispatch names are the sandbox's real helper surface; the
    // prelude re-exposes skill_read/artifact_info/artifact_read as
    // the nested codemode.skill.* / codemode.artifact.* namespaces.
    const exposed = Object.keys(buildCodemodeProvider(catalog, skillSource).fns)
      .map((flat) => `codemode.${flat.replace("_", ".")}`)
      .sort();

    expect([...DOC_CODEMODE_HELPERS].sort()).toEqual(exposed);
    expect(DOC_CODEMODE_HELPERS).toHaveLength(7);

    const page = docsPage();
    expect(page).toContain("seven allowed codemode helpers");
    for (const helper of DOC_CODEMODE_HELPERS) {
      expect(page).toContain(`<code>${helper}</code>`);
    }

    expect(buildCodemodeProvider(catalog, skillSource).name).toBe("codemode");
  });

  it("emits no non-exposed operation or retired-skill reference", () => {
    expect(() => assertDocsExposureClean(docsPage())).not.toThrow();
  });

  // Non-exposed Scout ops that bypass the allowlist-free text guard and need the manifest check.
  it.each(["scout.submitFeedback", "scout.partnerAssistant", "scout.partnerOnboard"])(
    "rejects a /docs reference to non-exposed %s",
    (opId) => {
      const leaked = docsPage().replace("</main>", `<p><code>${opId}</code></p></main>`);
      expect(leaked).toContain(opId);

      expect(() => assertDocsExposureClean(leaked)).toThrow(/ADR-0003 leak/);
    }
  );

  it("names the Discord support channel and keeps vulnerability reports private", () => {
    const page = docsPage();
    // Directory review requires a named user support channel distinct from the
    // private security-report path (SECURITY.md).
    expect(page).toContain("https://discord.gg/stellardev");
    expect(page).toMatch(/Ask in <b>#raven<\/b>/);
    expect(page).toMatch(/Do not post a\s+vulnerability in Discord/);
    expect(page).toContain("mailto:frontier@stellar.org");
  });
});

function workerContext(props?: Record<string, unknown>): ExecutionContext {
  return {
    waitUntil() {},
    passThroughOnException() {},
    props
  } as unknown as ExecutionContext;
}

function serverEnv(overrides: Record<string, unknown> = {}): Env {
  const tokens = {
    admin: "a".repeat(43),
    devrel: "d".repeat(43)
  };
  const store = new Map(
    Object.entries(tokens).map(([name, token]) => [
      `raven:api-key:v1:${name}`,
      createHash("sha256").update(token).digest("hex")
    ])
  );
  return {
    MCP_SERVER_SECRET: "unit-test-server-secret",
    OAUTH_KV: {
      async get(key: string) {
        return store.get(key) ?? null;
      }
    },
    ...overrides
  } as unknown as Env;
}

function mcpRequestEvents(spy: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return spy.mock.calls
    .map((call: unknown[]) => call[0])
    .filter((line: unknown): line is string => typeof line === "string")
    .map((line: string) => JSON.parse(line) as Record<string, unknown>)
    .filter((event: Record<string, unknown>) => event.evt === "mcp_request");
}

describe("MCP request event contract", () => {
  it("emits one OAuth event from authenticated props and treats old grants as client-unknown", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { mcpHandler } = await import("../src/server");
    const subject = "a".repeat(64);
    const response = await mcpHandler.fetch(
      new Request("https://mcp.test/mcp", { headers: { "cf-ray": "abc123-ATL" } }),
      serverEnv(),
      workerContext({ subject, scopes: ["mcp"] })
    );

    expect(response.status).toBe(404);
    const events = mcpRequestEvents(spy);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      accessMode: "oauth",
      subjectHash: expect.stringMatching(/^[a-f0-9]{16}$/),
      clientHash: null,
      rayId: "abc123",
      method: "GET",
      status: 404,
      requestId: expect.any(String)
    });
    expect(JSON.stringify(events[0])).not.toContain(subject);
    spy.mockRestore();
  });

  it("emits exactly one attributed event for named API keys and dev-bypass requests", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { default: worker } = await import("../src/server");

    await worker.fetch(
      new Request("https://mcp.test/mcp", {
        headers: { authorization: `Bearer admin:${"a".repeat(43)}` }
      }),
      serverEnv(),
      workerContext()
    );
    expect(mcpRequestEvents(spy)).toHaveLength(1);
    expect(mcpRequestEvents(spy)[0]).toMatchObject({
      accessMode: "api-key",
      apiKeyName: "admin",
      subjectHash: null,
      clientHash: null
    });
    expect(JSON.stringify(mcpRequestEvents(spy)[0])).not.toContain("a".repeat(43));

    spy.mockClear();
    await worker.fetch(
      new Request("https://mcp.test/mcp", {
        headers: { authorization: `Bearer devrel:${"d".repeat(43)}` }
      }),
      serverEnv(),
      workerContext()
    );
    expect(mcpRequestEvents(spy)).toHaveLength(1);
    expect(mcpRequestEvents(spy)[0]).toMatchObject({
      accessMode: "api-key",
      apiKeyName: "devrel"
    });

    spy.mockClear();
    await worker.fetch(
      new Request("http://localhost/mcp"),
      serverEnv({ DEV_ALLOW_UNAUTHENTICATED: "true" }),
      workerContext()
    );
    expect(mcpRequestEvents(spy)).toHaveLength(1);
    expect(mcpRequestEvents(spy)[0]).toMatchObject({
      accessMode: "dev-bypass",
      subjectHash: null,
      clientHash: null
    });
    spy.mockRestore();
  });

  it("falls through to OAuth for rejected and legacy credentials without logging attempted names", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { default: worker } = await import("../src/server");

    const rejected = await worker.fetch(
      new Request("https://raven.stellar.org/mcp", {
        headers: { authorization: `Bearer guessed:${"x".repeat(43)}`, "cf-ray": "reject123-IAD" }
      }),
      serverEnv(),
      workerContext()
    );
    expect(rejected.status).toBe(401);
    const [event] = mcpRequestEvents(spy);
    expect(event).toEqual({
      evt: "mcp_request",
      accessMode: "oauth-rejected",
      method: "GET",
      status: 401,
      rayId: "reject123"
    });
    expect(event).not.toHaveProperty("subjectHash");
    expect(event).not.toHaveProperty("clientHash");
    expect(JSON.stringify(event)).not.toContain("guessed");
    expect(JSON.stringify(event)).not.toContain("x".repeat(43));

    spy.mockClear();
    for (const headers of [
      new Headers({ authorization: `Bearer ${"a".repeat(43)}` }),
      new Headers({ "x-mcp-admin-token": "a".repeat(43) })
    ]) {
      const legacy = await worker.fetch(
        new Request("https://raven.stellar.org/mcp", { headers }),
        serverEnv(),
        workerContext()
      );
      expect(legacy.status).toBe(401);
    }
    expect(mcpRequestEvents(spy)).toHaveLength(2);

    spy.mockClear();
    const preflight = await worker.fetch(
      new Request("https://raven.stellar.org/mcp", { method: "OPTIONS" }),
      serverEnv(),
      workerContext()
    );
    expect(preflight.status).toBe(204);
    expect(mcpRequestEvents(spy)).toEqual([]);
    spy.mockRestore();
  });
});

describe("search behavior (host-side ranked)", () => {
  const parseSearchPayload = <T>(res: Awaited<ReturnType<typeof client.callTool>>): T => {
    expect(res).not.toHaveProperty("structuredContent");
    const block = (res.content as Array<{ type: string; text?: string }>)[0];
    return JSON.parse(block?.text ?? "{}") as T;
  };

  it("returns real ranked hits + a nextSteps hint", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "projects search" }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: Array<{ id: string; score: number; description: string; signature?: string; outputKeys?: string[] }>;
      nextSteps: string;
    }>(result);
    expect(structured.hits.length).toBeGreaterThan(0);
    expect(structured.hits.length).toBeLessThanOrEqual(SEARCH_DEFAULT_LIMIT);
    expect(structured.hits[0]?.id).toBe("lumenloop.projects_search");
    expect(structured.nextSteps).toMatch(/execute/i);
    // The envelope rule lives in the execute description, not on every page.
    expect(structured.nextSteps).not.toContain("ok: true");
  });

  it("a search with no limit returns the default page of seven cards, and the schema says so", async () => {
    const { tools } = await client.listTools();
    const limit = (tools.find((t) => t.name === "search")!.inputSchema as JsonSchema).properties!.limit as { description?: string };
    expect(limit.description).toContain("default 7, max 50");
    const page = async (args: Record<string, unknown>) =>
      parseSearchPayload<{ hits: unknown[]; total: number }>(await client.callTool({ name: "search", arguments: args }));
    const unlimited = await page({ query: "stellar soroban contract documentation" });
    expect(unlimited.total).toBeGreaterThan(SEARCH_DEFAULT_LIMIT);
    expect(unlimited.hits).toHaveLength(7);
    // An explicit limit still governs, and raises or lowers the page.
    expect((await page({ query: "stellar soroban contract documentation", limit: 3 })).hits).toHaveLength(3);
    expect((await page({ query: "stellar soroban contract documentation", limit: 10 })).hits).toHaveLength(10);
  });

  it("renders each hit as a compact card that is still callable", async () => {
    const result = await client.callTool({ name: "search", arguments: { query: "search directory" } });
    const { hits } = parseSearchPayload<{
      hits: Array<{ id: string; kind: string; description: string; signature?: string; outputKeys?: string[] }>;
    }>(result);
    const catalog = await loadCatalog();
    for (const hit of hits) {
      expect(hit.description.length, hit.id).toBeLessThanOrEqual(SEARCH_CARD_DESCRIPTION_CHARS);
      if (hit.kind !== "operation") continue;
      const entry = catalog.entries.find((candidate) => candidate.id === hit.id)!;
      const inputSchema = entry.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
      // Every input field survives, required ones unmarked as optional.
      for (const field of Object.keys(inputSchema.properties ?? {})) {
        const required = inputSchema.required?.includes(field) ?? false;
        expect(hit.signature, `${hit.id} ${field}`).toContain(`${field}${required ? "" : "?"}:`);
      }
      // No output type: the payload fields are named by outputKeys, and the
      // call line still shows both arms of the envelope.
      expect(hit.signature, hit.id).not.toMatch(/^type \w+Output\b/m);
      expect(hit.signature!.split("\n").at(-1), hit.id).toBe(
        `${hit.id}(input: ${/^type (\w+Input)\b/.exec(hit.signature!)![1]}): Promise<{ ok: true, data } | { ok: false, error }>`
      );
      // An operation without an upstream output schema carries no outputKeys at all.
      const outputKeys = Object.keys(outputSchemaProperties(entry.outputSchema)).sort();
      expect(hit.outputKeys, hit.id).toEqual(outputKeys.length > 0 ? outputKeys : undefined);
    }
  });

  it("keeps an operation's protected caveat whole inside the card budget", async () => {
    const protectedEntries = (await loadCatalog()).entries.filter((entry) => entry.cardCaveat !== undefined);
    expect(protectedEntries.map((entry) => entry.id)).toContain("lumenloop.documents_search");
    for (const entry of protectedEntries) {
      const name = entry.id.split(".")[1]!.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
      const result = await client.callTool({
        name: "search",
        arguments: { query: name, service: entry.service, kind: "operation", limit: 50 }
      });
      const { hits } = parseSearchPayload<{ hits: Array<{ id: string; description: string }> }>(result);
      const card = hits.find((hit) => hit.id === entry.id);
      expect(card, entry.id).toBeDefined();
      expect(card!.description.endsWith(` ${entry.cardCaveat}`), entry.id).toBe(true);
      expect(card!.description.length, entry.id).toBeLessThanOrEqual(SEARCH_CARD_DESCRIPTION_CHARS);
      // The card still opens with the description's own prefix; the caveat only follows it.
      expect(card!.description.slice(0, 40), entry.id).toBe(entry.description.slice(0, 40));
    }
  });

  it("clips to whole code points when reserving caveat room forces a cut", async () => {
    // 140 UTF-16 units with no word boundary: whole at the card budget, cut once a caveat reserves room.
    const emoji = "😀".repeat(70);
    const caveat = (await loadCatalog()).entries.find((entry) => entry.id === "scout.listAudits")!.cardCaveat!;
    expect(clipProse(emoji, SEARCH_CARD_DESCRIPTION_CHARS)).toBe(emoji);
    const clipped = clipProse(emoji, SEARCH_CARD_DESCRIPTION_CHARS - caveat.length - 1);
    expect(clipped).toBe("😀…");
    expect(() => encodeURIComponent(clipped)).not.toThrow();
    // A word boundary still wins, and a cut that lands inside a pair backs off to it.
    expect(clipProse(`ab ${"😀".repeat(5)}`, 6)).toBe("ab…");
    expect(clipProse("one two three", 9)).toBe("one two…");
  });

  it("states the prior-art pass once, on a page that shows a build playbook", async () => {
    const hint = async (args: Record<string, unknown>) =>
      parseSearchPayload<{ nextSteps: string }>(await client.callTool({ name: "search", arguments: args })).nextSteps;
    const build = await hint({ query: "soroban smart contract development", kind: "skill" });
    expect(build.match(/prior-art pass/g)).toEqual(["prior-art pass"]);
    expect(build).toContain("`scout.searchRepos`, `scout.searchProjects`");
    expect(build.length).toBeLessThanOrEqual(SEARCH_NEXT_STEPS_MAX_CHARS);
    expect(await hint({ query: "search directory" })).not.toContain("prior-art");
  });

  // Successful pages only: an unknown `service` or `recoverFrom` id is an error
  // response whose `nextSteps` echoes the caller's value and is not capped.
  it("keeps nextSteps inside its bound on every kind of successful page", async () => {
    const queries = [
      { query: "search directory" }, // gated hits
      { query: "freighter" }, // short-name directory advice
      { query: "hypertron" }, // zero hits: directory advice in the hint, broad candidates in the page
      { query: "zzzzqqqq zzqqzzqq" }, // zero hits plus broad advice
      { query: "Tomer Weller", kind: "operation", service: "lumenloop" }, // lexical-only hits
      { query: "stellar soroban contract", limit: 1 } // truncated
    ];
    const seen = new Set<string>();
    for (const args of queries) {
      const result = await client.callTool({ name: "search", arguments: args });
      const { nextSteps } = parseSearchPayload<{ nextSteps: string }>(result);
      expect(nextSteps.length, args.query).toBeGreaterThan(0);
      expect(nextSteps.length, args.query).toBeLessThanOrEqual(SEARCH_NEXT_STEPS_MAX_CHARS);
      seen.add(nextSteps);
    }
    // The pages differ, so the hint does: it is about this page.
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });

  it("returns short-name directory advice without adding it to ranked hits", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "freighter", limit: 5 }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: Array<{ id: string; score: number; tier: string }>;
      total: number;
      truncated: boolean;
      widerCandidates: Array<{ id: string; lane: string; basis: string }>;
      nextSteps: string;
    }>(result);
    expect(structured.hits.map(({ id, score, tier }) => ({ id, score, tier }))).toEqual([
      { id: "skills.stellar-dev.stellar-dapp", score: 75, tier: "gated" },
      { id: "stellarDocs.search_wallet_dapp_docs", score: 75, tier: "gated" }
    ]);
    expect(structured.total).toBe(2);
    expect(structured.truncated).toBe(false);
    expect(structured.widerCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "scout.searchProjects",
          lane: "directory",
          basis: "short-query-directory"
        })
      ])
    );
    expect(structured.nextSteps).toContain("directory operation in `widerCandidates`");
  });

  it("points a zero-hit name lookup at the directory and keeps bounded broad candidates", async () => {
    const result = await client.callTool({ name: "search", arguments: { query: "hypertron", limit: 5 } });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: unknown[];
      widerCandidates: Array<{ id: string; lane: string; basis: string }>;
      nextSteps: string;
    }>(result);
    expect(structured.hits).toEqual([]);
    // The hint names the directory lookup only.
    expect(structured.nextSteps).toMatch(/no hits/i);
    expect(structured.nextSteps).toContain("directory operation in `widerCandidates`");
    // The broad candidates ride in the page, after the directory one, at most three in all.
    expect(structured.widerCandidates.map(({ id, lane, basis }) => ({ id, lane, basis }))).toEqual([
      { id: "scout.searchProjects", lane: "directory", basis: "short-query-directory" },
      { id: "scout.searchResearch", lane: "research", basis: "catalog-anchor" },
      { id: "lumenloop.documents_search", lane: "semantic", basis: "catalog-anchor" }
    ]);
  });

  it("returns bounded exact-ID recovery separately from ranked hits", async () => {
    const baseline = await client.callTool({
      name: "search",
      arguments: { query: "builder directory", limit: 5 }
    });
    const recovered = await client.callTool({
      name: "search",
      arguments: {
        query: "builder directory",
        limit: 5,
        recoverFrom: ["scout.getBuilders"],
        reason: "empty"
      }
    });
    const before = parseSearchPayload<{ hits: Array<{ id: string }> }>(baseline);
    const after = parseSearchPayload<{
      hits: Array<{ id: string }>;
      recovery: Array<{ from: string; id: string }>;
    }>(recovered);
    expect(after.hits).toEqual(before.hits);
    expect(after.recovery.map((candidate) => candidate.id)).toEqual([
      "lumenloop.documents_search",
      "scout.searchResearch"
    ]);
    expect(after.recovery.every((candidate) => candidate.from === "scout.getBuilders")).toBe(true);
  });

  it("projects structural wider candidates separately from ranked hits", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "justin rice history", kind: "operation", limit: 10 }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: Array<{ id: string; tier: string }>;
      widerCandidates: Array<{ id: string; lane: string; basis: string }>;
      confidence: { hitCount: number; topScoreGap: number | null; topScoreTiers: unknown };
      recoveryMetadata: { serviceFilterExcludedSkills: unknown[] };
      nextSteps: string;
    }>(result);
    expect(structured.hits[0]).toMatchObject({ id: "scout.getPeople", tier: "gated" });
    expect(structured.widerCandidates).toEqual([]);
    expect(structured.confidence.hitCount).toBe(structured.hits.length);
    expect(structured.confidence.topScoreGap === null || structured.confidence.topScoreGap >= 0).toBe(true);
    expect(structured.recoveryMetadata.serviceFilterExcludedSkills).toEqual([]);
  });

  it("surfaces service-filter recovery metadata through the MCP search response", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "agentic payments MPP", service: "lumenloop", limit: 5 }
    });
    const structured = parseSearchPayload<{
      recoveryMetadata: { serviceFilterExcludedSkills: Array<{ id: string; basis: string }> };
    }>(result);
    expect(structured.recoveryMetadata.serviceFilterExcludedSkills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "skills.stellar-dev.stellar-agentic-payments",
          basis: "service-filter-excluded-skill"
        })
      ])
    );
  });

  it("keeps hit-aware guidance on all-backfill pages with wider candidates", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: {
        query: "Tomer Weller",
        kind: "operation",
        service: "lumenloop",
        limit: 5
      }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: Array<{ tier: string }>;
      widerCandidates: unknown[];
      nextSteps: string;
    }>(result);
    expect(structured.hits.length).toBeGreaterThan(0);
    expect(structured.hits.every((hit) => hit.tier === "backfill")).toBe(true);
    expect(structured.widerCandidates.length).toBeGreaterThan(0);
    expect(structured.nextSteps).toContain("prefer the leading hit");
  });

  it("does not infer recovery from ranking or a reason without explicit attempted ids", async () => {
    const baseline = await client.callTool({
      name: "search",
      arguments: { query: "builder directory", limit: 5 }
    });
    const reasonOnly = await client.callTool({
      name: "search",
      arguments: { query: "builder directory", limit: 5, reason: "empty" }
    });
    const before = parseSearchPayload<{ hits: Array<{ id: string }>; recovery: unknown[] }>(baseline);
    const after = parseSearchPayload<{ hits: Array<{ id: string }>; recovery: unknown[] }>(reasonOnly);
    expect(before.recovery).toEqual([]);
    expect(after.hits).toEqual(before.hits);
    expect(after.recovery).toEqual([]);
  });

  it("rejects unknown recoverFrom ids without fuzzy resolution", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "builder directory", recoverFrom: ["scout.getBuilder"] }
    });
    expect(result.isError).toBe(true);
    const structured = parseSearchPayload<{
      hits: unknown[];
      recovery: unknown[];
      widerCandidates: unknown[];
      nextSteps: string;
    }>(result);
    expect(structured.hits).toEqual([]);
    expect(structured.recovery).toEqual([]);
    expect(structured.widerCandidates).toEqual([]);
    expect(structured.nextSteps).toContain("scout.getBuilder");
    expect(structured.nextSteps).toContain("exact-match");
  });

  it("skill hits cross the tool boundary with availableSections", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "skills.stellar-dev.stellar-assets", kind: "skill" }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: Array<{ id: string; kind: string; availableSections?: string[] }>;
    }>(result);
    const hit = structured.hits.find((h) => h.id === "skills.stellar-dev.stellar-assets");
    expect(hit).toBeDefined();
    expect(hit!.kind).toBe("skill");
    expect(hit!.availableSections!.length).toBeGreaterThan(0);
  });

  it("returns an empty-hits result with guidance for a no-match query", async () => {
    // Zero-overlap tokens so tier-2 backfill does not fill the page.
    const result = await client.callTool({
      name: "search",
      arguments: { query: "zzzzqqqq zzqqzzqq" }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: unknown[];
      widerCandidates: unknown[];
      nextSteps: string;
    }>(result);
    expect(structured.hits).toEqual([]);
    expect(structured.widerCandidates.length).toBeGreaterThan(0);
    expect(structured.nextSteps).toMatch(/no hits/i);
    expect(structured.nextSteps).toContain("one bounded pass over the broad operations in `widerCandidates`");
    expect(structured.nextSteps).toContain("does not show that a capability is missing");
    expect(structured.nextSteps).not.toContain("prefer the leading hit");
  });

  it("keeps a valid service-scoped zero-hit search successful", async () => {
    // Zero-overlap tokens so tier-2 backfill does not fill the page.
    const result = await client.callTool({
      name: "search",
      arguments: { query: "zzzzqqqq zzqqzzqq", service: "stellarDocs" }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: unknown[];
      widerCandidates: unknown[];
      nextSteps: string;
    }>(result);
    expect(structured.hits).toEqual([]);
    expect(structured.widerCandidates.length).toBeGreaterThan(0);
    expect(structured.nextSteps).toMatch(/no hits/i);
    expect(structured.nextSteps).toContain("one bounded pass over the broad operations in `widerCandidates`");
    expect(structured.nextSteps).toContain("does not show that a capability is missing");
    expect(structured.nextSteps).not.toContain("prefer the leading hit");
  });

  it("rejects an invalid kind value", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "test", kind: "nonsense" }
    });
    // SDK surfaces input validation failures as isError results.
    expect(result.isError).toBe(true);
  });

  it("carries tier on every hit plus total/truncated pagination facts", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "stellar soroban contract", limit: 5 }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: Array<{ tier: string }>;
      total: number;
      truncated: boolean;
      nextSteps: string;
    }>(result);
    expect(structured.hits).toHaveLength(5);
    expect(structured.hits.every((h) => h.tier === "gated" || h.tier === "backfill")).toBe(true);
    expect(structured.total).toBeGreaterThan(structured.hits.length);
    expect(structured.truncated).toBe(true);
    // The truncation-retry hint rides along on truncated pages.
    expect(structured.nextSteps).toContain("More entries matched than shown");
  });

  it("logs privacy-bounded search page facts and honest invalid-filter semantics", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const validRes = await client.callTool({
        name: "search",
        arguments: {
          query: "Tomer Weller",
          kind: "operation",
          service: "lumenloop",
          limit: 4,
          recoverFrom: ["scout.getBuilders"],
          reason: "empty"
        }
      });
      const structured = parseSearchPayload<{
        recovery: Array<{ id: string }>;
        widerCandidates: Array<{ id: string }>;
      }>(validRes);
      expect(structured.recovery.length).toBeGreaterThan(0);
      expect(structured.widerCandidates.length).toBeGreaterThan(0);
      await client.callTool({
        name: "search",
        arguments: { query: "docs search", service: "stellardocs", limit: 3 }
      });
      const events = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .filter((event): event is Record<string, unknown> => event?.evt === "search");
      const valid = events.find((event) => event.requestedLimit === 4 && event.effectiveLimit === 4);
      const invalid = events.find((event) => event.requestedLimit === 3 && event.effectiveLimit === null);

      expect(valid).toMatchObject({
        source: "tool",
        queryChars: 12,
        requestedLimit: 4,
        effectiveLimit: 4,
        truncated: true,
        recovery: structured.recovery.length,
        recoveryTop: structured.recovery.slice(0, 3).map((c) => c.id),
        widerCandidates: structured.widerCandidates.length,
        widerCandidateTop: structured.widerCandidates.slice(0, 3).map((c) => c.id)
      });
      expect(valid).not.toHaveProperty("query");
      expect(valid).not.toHaveProperty("queryPreview");
      expect(valid).not.toHaveProperty("queryHash");
      expect(Number(valid?.gatedHits) + Number(valid?.backfillHits)).toBe(valid?.hits);
      expect(invalid).toMatchObject({
        requestedLimit: 3,
        effectiveLimit: null,
        omittedCount: 0,
        gatedHits: 0,
        backfillHits: 0,
        hits: 0,
        total: 0,
        truncated: false
      });
      expect(invalid).not.toHaveProperty("query");
      expect(JSON.stringify(events)).not.toContain("Tomer Weller");
      expect(JSON.stringify(events)).not.toContain("docs search");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("a VALID service filter flows through validation to service-scoped hits", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "docs search", service: "stellarDocs", limit: 20 }
    });
    expect(result.isError).toBeFalsy();
    const structured = parseSearchPayload<{
      hits: Array<{ service: string }>;
      total: number;
      truncated: boolean;
      nextSteps: string;
    }>(result);
    expect(structured.hits.length).toBeGreaterThan(0);
    expect(structured.hits.every((h) => h.service === "stellarDocs")).toBe(true);
    // limit 20 covers every stellarDocs entry: an un-truncated page must NOT
    // carry the truncation-retry hint.
    expect(structured.truncated).toBe(false);
    expect(structured.nextSteps).not.toContain("More entries matched than shown");
  });

  it("an unknown service filter returns zero hits with the valid names, not a silent empty page", async () => {
    const result = await client.callTool({
      name: "search",
      arguments: { query: "docs search", service: "stellardocs" }
    });
    expect(result.isError).toBe(true);
    const structured = parseSearchPayload<{
      hits: unknown[];
      total: number;
      truncated: boolean;
      nextSteps: string;
    }>(result);
    expect(structured.hits).toEqual([]);
    expect(structured.total).toBe(0);
    expect(structured.truncated).toBe(false);
    expect(structured.nextSteps).toContain('"stellardocs"');
    expect(structured.nextSteps).toContain("stellarDocs");
    expect(structured.nextSteps).toContain("lumenloop");
    expect(structured.nextSteps).toContain("scout");
  });
});

describe("execute behavior", () => {
  it("without an injected runner returns unavailable as data (isError), never a throw", async () => {
    const result = await client.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    expect(result.isError).toBe(true);
    const content = result.content as Array<{ type: string; text?: string }>;
    expect(content).toHaveLength(1);
    expect(content[0]?.type).toBe("text");
    expect(content[0]?.text).toMatch(/sandbox runner is not wired/i);
    expect(result).not.toHaveProperty("structuredContent");
  });

  it("delegates to the injected runner and renders result + logs", async () => {
    let seenCode: string | undefined;
    let seenOwner: string | undefined;
    const execClient = await connectedClient({
      executeContext: () => ({ artifactOwner: "owner-a", requestId: "req-a", rayId: "ray-a" }),
      runExecute: async (code, context) => {
        seenCode = code;
        seenOwner = context?.artifactOwner;
        return {
          ok: true,
          result: JSON.stringify({ echoed: code.length }),
          truncated: false,
          logs: ["hello from sandbox"],
          ...executeSummaries()
        };
      }
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    expect(result.isError).toBeFalsy();
    expect(seenCode).toBe("async () => 1");
    expect(seenOwner).toBe("owner-a");
    const content = result.content as Array<{ type: string; text: string }>;
    expect(content).toHaveLength(1);
    expect(content[0]?.type).toBe("text");
    expect(result).not.toHaveProperty("structuredContent");
    const text = content[0]?.text ?? "";
    expect(text).toContain('{"echoed":13}');
    expect(text).toContain("--- console (1 lines) ---");
    expect(text).toContain("hello from sandbox");
  });

  it("preserves error, soft-empty, mixed, data, and no-call evidence outcomes in the footer", async () => {
    for (const [summary, expectedHeader] of [
      [{ total: 2, ok: 0, error: 2, softEmpty: 0 }, "--- SERVICE ERRORS ---"],
      [{ total: 2, ok: 0, error: 0, softEmpty: 2 }, "--- EVIDENCE RECOVERY ---"],
      [{ total: 2, ok: 0, error: 1, softEmpty: 1 }, "--- INCONCLUSIVE SERVICE OUTCOMES ---"],
      [{ total: 2, ok: 1, error: 1, softEmpty: 0 }, ""],
      [{ total: 0, ok: 0, error: 0, softEmpty: 0 }, ""]
    ] as const) {
      const execClient = await connectedClient({
        runExecute: async () => ({
          ok: true,
          result: '{"answer":"scoped"}',
          truncated: false,
          logs: [],
          ...executeSummaries(summary)
        })
      });
      const result = await execClient.callTool({
        name: "execute",
        arguments: { code: "async () => 1" }
      });
      const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
      for (const header of [
        "--- SERVICE ERRORS ---",
        "--- EVIDENCE RECOVERY ---",
        "--- INCONCLUSIVE SERVICE OUTCOMES ---"
      ]) {
        expect(text.includes(header)).toBe(header === expectedHeader);
      }
      if (expectedHeader) expect(text).toContain("open-world negative");
    }
  });

  it("adds recovery for structurally empty successful service calls", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"projects":[],"meta":{"total":0}}',
        truncated: false,
        logs: [],
        sourceSummary: {},
        operationSummary: { total: 1, ok: 1, error: 0, softEmpty: 0 },
        evidenceSummary: {
          kind: "service-inconclusive",
          skillRead: false,
          artifactReads: 0
        },
        recoveryHint: {
          mode: "narrow-only",
          sourceOperations: ["scout.getBuilders"],
          candidates: [
            {
              id: "scout.searchResearch",
              relation: "broader-research",
              reasons: ["empty"]
            }
          ]
        }
      })
    });
    const result = await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("--- EVIDENCE RECOVERY ---");
    expect(text).toContain("structurally empty collections");
    expect(text).toContain('Each carries `caveat: "no-rows"`; they do not ground an open-world negative');
    expect(text).toContain("--- EVIDENCE CHECKPOINT ---");
    expect(text).toContain("scout.searchResearch (broader-research");
  });

  it("does not promise exact guidance for an unprofiled empty success", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"changes":[]}',
        truncated: false,
        logs: [],
        sourceSummary: {},
        operationSummary: { total: 1, ok: 1, error: 0, softEmpty: 0 },
        evidenceSummary: {
          kind: "service-inconclusive",
          skillRead: false,
          artifactReads: 0
        }
      })
    });
    const result = await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("Make one broad pass before making an open-world negative.");
    expect(text).not.toContain("Use the exact recovery guidance below.");
  });

  it("adds a provenance reminder for candidate-evidence operations without forcing recovery", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"rows":[{"title":"nearby"}]}',
        truncated: false,
        logs: [],
        ...executeSummaries({ total: 2, ok: 2, error: 0, softEmpty: 0, candidateEvidence: 1 })
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("--- CANDIDATE EVIDENCE ---");
    expect(text).toContain("exact identity or canonical slug plus source and date");
    expect(text).toContain("date current or mutable claims by observation time");
    expect(text).toContain("These rows are candidates, not identity or absence proof");
    expect(text).toContain("closed-world directory answer");
    expect(text).not.toContain("--- EVIDENCE RECOVERY ---");
  });

  it("ends the candidate block with the corroboration guard, once, before any exception", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"rows":[{"title":"nearby"}]}',
        truncated: false,
        logs: [],
        ...executeSummaries({
          total: 1,
          ok: 1,
          error: 0,
          softEmpty: 0,
          candidateEvidence: 1,
          uncorroboratedEvidence: 1,
          exactEvidence: 1
        }),
        exactEvidence: [{ op: "scout.searchResearch", rows: [{ key: "sep-0043" }] }]
      })
    });
    const text = (
      (await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } })).content as Array<{ text: string }>
    )[0]?.text ?? "";
    expect(text.split(CORROBORATION_GUARD)).toHaveLength(2);
    expect(text.indexOf(CORROBORATION_GUARD)).toBeGreaterThan(text.indexOf("report only that source's exact result."));
    expect(text.indexOf(CORROBORATION_GUARD)).toBeLessThan(text.indexOf("Exception:"));
  });

  it("renders the guard as its own line after a call that never carries the candidate block", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"audits":[{"name":"x"}]}',
        truncated: false,
        logs: [],
        ...executeSummaries({ total: 1, ok: 1, error: 0, softEmpty: 0, evidenceData: 1, uncorroboratedEvidence: 1 })
      })
    });
    const text = (
      (await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } })).content as Array<{ text: string }>
    )[0]?.text ?? "";
    expect(text).toBe(`{"audits":[{"name":"x"}]}\n\n${CORROBORATION_GUARD}`);
  });

  it("adds no guard when every call came from a corroborating family", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"hits":[]}',
        truncated: false,
        logs: [],
        ...executeSummaries({ total: 1, ok: 1, error: 0, softEmpty: 0, evidenceData: 1 })
      })
    });
    const text = (
      (await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } })).content as Array<{ text: string }>
    )[0]?.text ?? "";
    expect(text).not.toContain(CORROBORATION_GUARD);
  });

  it("adds the exact-row exception to the candidate block only when the host marked a row", async () => {
    const marked = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"rows":[{"title":"the named document"}]}',
        truncated: false,
        logs: [],
        ...executeSummaries({ total: 1, ok: 1, error: 0, softEmpty: 0, candidateEvidence: 1, exactEvidence: 1 }),
        exactEvidence: [{ op: "scout.searchResearch", rows: [{ key: "sep-0043", url: "https://example.org/sep-0043.md" }] }]
      })
    });
    const withExact = (
      (await marked.callTool({ name: "execute", arguments: { code: "async () => 1" } })).content as Array<{ text: string }>
    )[0]?.text ?? "";
    expect(withExact).toContain("--- CANDIDATE EVIDENCE ---");
    expect(withExact).toContain("These rows are candidates, not identity or absence proof");
    expect(withExact).toContain(
      "Exception: `scout.searchResearch` returned the document the query names by identifier (`sep-0043`, `https://example.org/sep-0043.md`)."
    );
    expect(withExact).toContain("A status or version line that is not in the returned text is unverified.");

    const unmarked = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"rows":[{"title":"nearby"}]}',
        truncated: false,
        logs: [],
        ...executeSummaries({ total: 1, ok: 1, error: 0, softEmpty: 0, candidateEvidence: 1 })
      })
    });
    const without = (
      (await unmarked.callTool({ name: "execute", arguments: { code: "async () => 1" } })).content as Array<{ text: string }>
    )[0]?.text ?? "";
    expect(without).toContain("--- CANDIDATE EVIDENCE ---");
    expect(without).not.toContain("Exception:");
  });

  it("adds conditional exact-id recovery advice after successful narrow-only lookups", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"matchedBuilders":[],"matchedContent":[]}',
        truncated: false,
        logs: [],
        ...executeSummaries({ total: 2, ok: 2, error: 0, softEmpty: 0 }),
        recoveryHint: {
          mode: "narrow-only",
          sourceOperations: ["scout.getBuilders", "lumenloop.projects_search"],
          candidates: [
            {
              id: "lumenloop.documents_search",
              relation: "broader-semantic",
              reasons: ["empty", "weak", "adjacent", "ambiguous"]
            }
          ]
        }
      })
    });
    const result = await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("--- EVIDENCE CHECKPOINT ---");
    expect(text).toContain("successful narrow, operation-scoped lookup");
    expect(text).toContain("closed-world question about the named source");
    expect(text).toContain("lumenloop.documents_search (broader-semantic");
    expect(text).not.toContain("--- EVIDENCE RECOVERY ---");
  });

  it("renders docs-only broad alternatives through the standalone checkpoint", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"hits":[{"url":"https://developers.stellar.org/docs/example"}]}',
        truncated: false,
        logs: [],
        ...executeSummaries({ total: 1, ok: 1, error: 0, softEmpty: 0 }),
        recoveryHint: {
          mode: "conditional-alternatives",
          sourceOperations: ["stellarDocs.search_docs"],
          candidates: [
            {
              id: "lumenloop.documents_search",
              relation: "cross-family",
              reasons: ["weak", "adjacent", "ambiguous"]
            }
          ]
        }
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).not.toContain("--- CANDIDATE EVIDENCE ---");
    expect(text).toContain("--- EVIDENCE CHECKPOINT ---");
    expect(text).toContain("successful broad operation class(es) (stellarDocs.search_docs)");
    expect(text).toContain("did not inspect or judge the returned rows");
    expect(text).toContain("at most one bounded alternative pass");
  });

  it("adds bounded reuse caveats after Scout prior-art operations", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"repos":[{"name":"example"}]}',
        truncated: false,
        logs: [],
        sourceSummary: {},
        operationSummary: {
          total: 2,
          ok: 2,
          error: 0,
          softEmpty: 0,
          priorArtCandidates: 1
        },
        evidenceSummary: {
          kind: "skill-content",
          skillRead: true,
          buildAuthoritySkillIds: ["skills.stellar-dev.stellar-smart-contracts"],
          buildAuthorityRoles: ["contract"],
          artifactReads: 0
        }
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("--- PRIOR-ART CANDIDATES ---");
    expect(text).toContain("no more than three directly relevant candidates");
    expect(text).toContain("exact URL, role/applicability, freshness/provenance, and limitations");
    expect(text).toMatch(/License, audit, deployment, compatibility.*remain unknown/i);
    expect(text).toContain("rank, stars, funding, directory status, and public source do not");
    expect(text).not.toContain("--- EVIDENCE RECOVERY ---");
  });

  it("does not apply build-stage caps to ordinary Scout project discovery", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"projects":[{"name":"example"}]}',
        truncated: false,
        logs: [],
        sourceSummary: {},
        operationSummary: {
          total: 1,
          ok: 1,
          error: 0,
          softEmpty: 0,
          candidateEvidence: 1,
          priorArtCandidates: 1
        },
        evidenceSummary: {
          kind: "service-data",
          skillRead: false,
          artifactReads: 0
        }
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("--- CANDIDATE EVIDENCE ---");
    expect(text).not.toContain("--- PRIOR-ART CANDIDATES ---");
  });

  it.each([
    ["skills.stellar-dev.stellar-dapp", "dapp"],
    ["skills.stellar-dev.stellar-dapp", "sdk-integration"],
    ["skills.stellar-dev.stellar-standards", "protocol"],
    ["skills.stellar-dev.stellar-data", "infrastructure"]
  ] as const)("recognizes the exact %s build-authority role %s", async (skillId, role) => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"repos":[{"name":"example"}]}',
        truncated: false,
        logs: [],
        sourceSummary: {},
        operationSummary: { total: 1, ok: 1, error: 0, softEmpty: 0, priorArtCandidates: 1 },
        evidenceSummary: {
          kind: "skill-content",
          skillRead: true,
          buildAuthoritySkillIds: [skillId],
          buildAuthorityRoles: [role],
          artifactReads: 0
        }
      })
    });
    const result = await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
    expect((result.content as Array<{ text: string }>)[0]?.text).toContain("--- PRIOR-ART CANDIDATES ---");
  });

  it("does not treat a landscape skill as build authority", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"repos":[{"name":"example"}]}',
        truncated: false,
        logs: [],
        sourceSummary: {},
        operationSummary: { total: 1, ok: 1, error: 0, softEmpty: 0, priorArtCandidates: 1 },
        evidenceSummary: {
          kind: "skill-content",
          skillRead: true,
          buildAuthoritySkillIds: [],
          buildAuthorityRoles: [],
          artifactReads: 0
        }
      })
    });
    const result = await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
    expect((result.content as Array<{ text: string }>)[0]?.text).not.toContain("--- PRIOR-ART CANDIDATES ---");
  });

  it("threads fresh execute context per call so a cached runner cannot capture one owner", async () => {
    const seenOwners: Array<string | undefined> = [];
    let owner = "owner-a";
    const execClient = await connectedClient({
      executeContext: () => ({ artifactOwner: owner }),
      runExecute: async (_code, context) => {
        seenOwners.push(context?.artifactOwner);
        return {
          ok: true,
          result: JSON.stringify({ owner: context?.artifactOwner ?? null }),
          truncated: false,
          logs: [],
          ...executeSummaries()
        };
      }
    });

    await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
    owner = "owner-b";
    await execClient.callTool({ name: "execute", arguments: { code: "async () => 2" } });

    expect(seenOwners).toEqual(["owner-a", "owner-b"]);
  });

  it("budgets the logs block so console output cannot bypass the result cap", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: true,
        result: '{"fine":true}',
        truncated: false,
        logs: Array.from({ length: 100 }, () => "x".repeat(2_000)),
        ...executeSummaries()
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain('{"fine":true}');
    expect(text).toContain("--- console (100 lines) ---");
    expect(text.length).toBeLessThan(30_000); // result + clipped logs, not ~200k
    expect(text).toContain("log counts and previews");
  });

  it("uses one configured model-boundary cap for result metadata and logs", async () => {
    const execClient = await connectedClient({
      modelBoundaryMaxTokens: 1000,
      runExecute: async () => {
        const result = `${"r".repeat(4_000)}\n--- SOURCE BASIS ---\nshape: object; 100000 chars; ~25000 tokens`;
        return {
          ok: true,
          result,
          truncated: true,
          resultOriginalChars: 100_000,
          resultReturnedChars: result.length,
          resultMaxTokens: 1000,
          resultMaxChars: 4_000,
          resultApproxOriginalTokens: 25_000,
          logs: Array.from({ length: 100 }, () => "x".repeat(2_000)),
          ...executeSummaries()
        };
      }
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => 1" }
    });
    expect(result.isError).toBeFalsy();
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("--- SOURCE BASIS ---");
    expect(text).not.toContain("--- TRUNCATED --- Result was");
    expect(text).toContain("console output was");
    expect(text).toContain("limit: 1000");
    expect(text.length).toBeLessThan(11_000);
  });

  it("caps structured sourceBasis calls and excludes execute content from telemetry", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const execClient = await connectedClient({
        runExecute: async () => ({
          ok: true,
          result: "ok",
          truncated: true,
          logs: [],
          ...executeSummaries({ total: 30, ok: 10, error: 10, softEmpty: 10 }),
          sourceSummary: {
            scout: { calls: 2, attempts: 3, ok: 1, error: 1, softEmpty: 0, finalStatus: { "2xx": 1, "5xx": 1 } }
          },
          sourceBasis: {
            shape: { kind: "array", serializedChars: 100_000, approxTokens: 25_000, totalItems: 30 },
            calls: Array.from({ length: 30 }, (_, i) => {
              const outcomes = ["ok", "error", "soft-empty"] as const;
              return {
                op: `service.op_${i}`,
                outcome: outcomes[i % outcomes.length]!,
                ms: i
              };
            }),
            canonicalUrls: ["https://sensitive.example/private-result"],
            artifact: { state: "absent", reason: "unavailable" }
          },
          codemodeHelpers: { spec: 1, catalogFull: 0, catalogCompact: 1, describe: 2, search: 1 }
        })
      });
      await execClient.callTool({ name: "execute", arguments: { code: "async () => []" } });
      const executeEvent = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as {
              evt?: string;
              sources?: unknown;
              errorName?: unknown;
              codemodeHelpers?: unknown;
              sourceBasis?: { calls?: { first?: unknown[]; total?: number; omitted?: number; totals?: unknown } };
            };
          } catch {
            return null;
          }
        })
        .find((event) => event?.evt === "execute");

      expect(executeEvent?.sourceBasis?.calls?.first).toHaveLength(12);
      expect(executeEvent?.sourceBasis?.calls?.total).toBe(30);
      expect(executeEvent?.sourceBasis?.calls?.omitted).toBe(18);
      expect(executeEvent?.sourceBasis?.calls?.totals).toEqual({
        ok: 10,
        error: 10,
        "soft-empty": 10
      });
      expect(executeEvent?.sourceBasis).toMatchObject({ canonicalUrlCount: 1 });
      expect(executeEvent?.codemodeHelpers).toEqual({
        spec: 1,
        catalogFull: 0,
        catalogCompact: 1,
        describe: 2,
        search: 1
      });
      // Per-source status rides the event as fixed buckets; an ok run has no error class.
      expect(executeEvent?.sources).toEqual({
        scout: { calls: 2, attempts: 3, ok: 1, error: 1, softEmpty: 0, finalStatus: { "2xx": 1, "5xx": 1 } }
      });
      expect(executeEvent?.errorName).toBeNull();
      expect(executeEvent).not.toHaveProperty("code");
      expect(executeEvent).not.toHaveProperty("resultPreview");
      expect(executeEvent).not.toHaveProperty("error");
      expect(JSON.stringify(executeEvent)).not.toContain("sensitive.example");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("logs the bounded error class, never the message, on a failed execute", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const execClient = await connectedClient({
        runExecute: async () => ({
          ok: false,
          errorName: "TypeError",
          error: "private-payload-in-message",
          logs: [],
          ...executeSummaries()
        })
      });
      await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
      const event = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .find((e) => e?.evt === "execute");
      expect(event).toMatchObject({ ok: false, errorName: "TypeError", sources: {} });
      expect(JSON.stringify(event)).not.toContain("private-payload");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("logs codemodeHelpers: null when runExecute throws unexpectedly", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const execClient = await connectedClient({
        runExecute: async () => {
          throw new Error("unexpected-runner-boom");
        }
      });
      const result = await execClient.callTool({ name: "execute", arguments: { code: "async () => 1" } });
      expect(result.isError).toBe(true);
      const event = logSpy.mock.calls
        .map((call) => {
          try {
            return JSON.parse(String(call[0])) as Record<string, unknown>;
          } catch {
            return null;
          }
        })
        .find((e) => e?.evt === "execute");
      expect(event).toMatchObject({ ok: false, errorName: "other", codemodeHelpers: null });
    } finally {
      logSpy.mockRestore();
    }
  });

  it("does not recommend raising limit when MCP search is already at the schema maximum (50)", async () => {
    const { loadManifest } = await import("../src/catalog/search");
    const rawManifest = JSON.parse(readFileSync("catalog/manifest.json", "utf8")) as {
      entries: Array<Record<string, unknown>>;
    };
    const baseOp = rawManifest.entries.find(
      (entry) => entry.kind === "operation" && entry.searchable !== false
    )!;
    const syntheticEntries = Array.from({ length: 55 }, (_, i) => ({
      ...baseOp,
      id: `scout.syntheticOp${i}`,
      service: "scout",
      name: `syntheticOp${i}`,
      title: `Synthetic op ${i}`,
      description: `Synthetic stellar search operation number ${i} for ceiling test`,
      keywords: ["synthetic", "ceiling", `op${i}`],
      retrieval: undefined
    }));
    const loadSpy = vi
      .spyOn(catalogLoad, "loadCatalog")
      .mockResolvedValue(
        loadManifest({ ...rawManifest, entries: [...rawManifest.entries, ...syntheticEntries] })
      );
    try {
      const searchClient = await connectedClient();
      const atMax = await searchClient.callTool({
        name: "search",
        arguments: { query: "synthetic ceiling", limit: 50 }
      });
      expect(loadSpy).toHaveBeenCalled();
      expect(atMax.isError).not.toBe(true);
      const maxPayload = JSON.parse(
        (atMax.content as Array<{ type: string; text?: string }>)[0]?.text ?? ""
      ) as { truncated: boolean; nextSteps: string; total: number };
      expect(maxPayload.total).toBe(55);
      expect(maxPayload.truncated).toBe(true);
      expect(maxPayload.nextSteps).not.toContain("raise `limit`");
      expect(maxPayload.nextSteps).toContain("vary the query");

      const belowMax = await searchClient.callTool({
        name: "search",
        arguments: { query: "synthetic ceiling", limit: 7 }
      });
      const belowPayload = JSON.parse(
        (belowMax.content as Array<{ type: string; text?: string }>)[0]?.text ?? ""
      ) as { truncated: boolean; nextSteps: string };
      expect(belowPayload.truncated).toBe(true);
      expect(belowPayload.nextSteps).toContain("raise `limit`");
    } finally {
      loadSpy.mockRestore();
    }
  });

  it("budgets error text so a thrown payload cannot bypass the result cap", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: false,
        errorName: "other",
        error: "x".repeat(100_000),
        logs: [],
        ...executeSummaries()
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => { throw new Error('big') }" }
    });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text.length).toBeLessThan(30_000); // not ~100k
    expect(text).toContain("--- TRUNCATED ---");
  });

  it("uses the configured model-boundary cap for error text", async () => {
    const execClient = await connectedClient({
      modelBoundaryMaxTokens: 1000,
      runExecute: async () => ({
        ok: false,
        errorName: "other",
        error: "x".repeat(100_000),
        logs: [],
        ...executeSummaries()
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => { throw new Error('big') }" }
    });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("--- TRUNCATED ---");
    expect(text).toContain("limit: 1000");
    expect(text.length).toBeLessThan(7_000);
  });

  it("renders runner errors as isError data with logs", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: false,
        errorName: "other",
        error: "fetch is not allowed",
        logs: ["[error] boom"],
        ...executeSummaries()
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => fetch('https://x')" }
    });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("Execution failed: fetch is not allowed");
    expect(text).toContain("[error] boom");
  });

  it("keeps combined multibyte error, untrusted-data guidance, and logs under the 11,000-char error cut", async () => {
    const execClient = await connectedClient({
      runExecute: async () => ({
        ok: false,
        errorName: "other",
        error: "星".repeat(8_000),
        logs: ["光".repeat(1_800), "光".repeat(1_800), "光".repeat(1_800)],
        untrustedData: true,
        ...executeSummaries()
      })
    });
    const result = await execClient.callTool({
      name: "execute",
      arguments: { code: "async () => { throw new Error('multibyte') }" }
    });
    expect(result.isError).toBe(true);
    const text = (result.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("error message was");
    expect(text).toContain("console output was");
    expect(text.length).toBeLessThan(11_000);
  });
});
