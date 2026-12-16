import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertExpectedLumenloopAccess,
  captureLumenloopInventory,
  docsPathFromLlmsUrl,
  inventorySemanticallyUnchanged,
  normalizeScoutStatus,
  normalizeTitles,
  parseLlmsIndex,
  parseServiceArg
} from "../scripts/refresh-inventory.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("refresh-inventory service selection", () => {
  it("defaults to all and accepts the four isolated refresh lanes", () => {
    expect(parseServiceArg([])).toBe("all");
    expect(parseServiceArg(["--service", "lumenloop"])).toBe("lumenloop");
    expect(parseServiceArg(["--service", "stellar-light"])).toBe("stellar-light");
    expect(parseServiceArg(["--service", "stellar-docs"])).toBe("stellar-docs");
    expect(parseServiceArg(["--service", "stellar-org"])).toBe("stellar-org");
  });

  it("rejects unknown or malformed selectors before reading service credentials", () => {
    expect(() => parseServiceArg(["--service", "nope"])).toThrow(/unknown service/);
    expect(() => parseServiceArg(["stellar-light"])).toThrow(/usage/);
  });
});

describe("Lumenloop NG inventory", () => {
  const retiredPreview = "https://api.lumenloop.dev";
  const production = "https://api.lumenloop.com";

  it("retries only the timed-out inventory read with a fresh deadline", async () => {
    const signals = [];
    const fetch = vi.fn(async (url, { signal }) => {
      const resource = new URL(url).pathname.split("/").pop();
      if (resource === "openapi.json") {
        signals.push(signal);
        if (signals.length === 1) {
          return { ok: true, json: async () => { throw new DOMException("timeout", "TimeoutError"); } };
        }
        return Response.json({ openapi: "3.1.0" });
      }
      return Response.json({ success: true, data: { [resource === "changelog" ? "entries" : resource]: [] } });
    });
    vi.stubGlobal("fetch", fetch);
    await expect(captureLumenloopInventory()).resolves.toMatchObject({ openapi: { openapi: "3.1.0" } });
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(new Set(signals).size).toBe(2);
  });

  it("names the failing GET after two timeouts and never retries an HTTP error", async () => {
    for (const timeout of [true, false]) {
      const fetch = vi.fn(async (url) => {
        if (url.endsWith("/changelog")) {
          if (timeout) throw new DOMException("timeout", "TimeoutError");
          return new Response(null, { status: 403 });
        }
        return Response.json({ success: true, data: { tools: [], skills: [] } });
      });
      vi.stubGlobal("fetch", fetch);
      await expect(captureLumenloopInventory()).rejects.toThrow(
        timeout ? "lumenloop /changelog: timed out twice" : "lumenloop /changelog: HTTP 403"
      );
      expect(fetch).toHaveBeenCalledTimes(timeout ? 5 : 4);
    }
  });

  it("keeps public bytes identical in keyed and keyless captures and retains only caller stubs", async () => {
    const name = "documents_get";
    const publicSkill = { name: "public-skill", set: "public", tier: "guest", description: "Public description." };
    const publicTool = {
      name,
      annotations: { readOnlyHint: true },
      spend: "none",
      detail: "https://docs.lumenloop.com/reference",
      anonymous_mcp: { url: "https://mcp.lumenloop.com" },
      invoke: { path: `${production}/v1/tools/${name}` },
      anonymous_invoke: { example: `${production}/v1/tools/${name}?args=%7B%7D` },
    };
    const privateSkill = { name: "partner-skill", set: "partner", tier: "partner" };
    const wrap = (data) => Response.json({ success: true, data });
    const fetch = vi.fn(async (url, options) => {
      expect(options.redirect).toBe("manual");
      const { origin, pathname } = new URL(url);
      const keyed = Object.hasOwn(options.headers, "Authorization");
      expect(options.headers).toEqual(keyed ? { Authorization: "Bearer fixture-key" } : {});
      expect(origin).toBe(production);
      switch (pathname) {
        case "/v1":
          expect(keyed).toBe(true);
          return wrap({ your_access: { tier: "partner", lane: "external", limits: "private fixture" } });
        case "/v1/tools":
          return wrap(keyed ? {
            tools: [{ name, description: "private fixture" }, { name: "account_get", input_schema: "private fixture" }],
            exclusions: [{ name: "account_keys_create", reason: "private fixture" }],
            workflows: ["private fixture"],
          } : { tools: [{ name, spend: "none" }] });
        case "/v1/skills":
          return wrap({ skills: keyed ? [
            { ...publicSkill, set: "partner", description: "private fixture" },
            { ...privateSkill, description: "private fixture", files: ["private fixture"] },
          ] : [publicSkill] });
        case `/v1/tools/${name}`:
          expect(keyed).toBe(false);
          return wrap({ ...publicTool, account_id: "private fixture", fetched_at: "volatile fixture" });
        case `/v1/skills/${publicSkill.name}`:
          expect(keyed).toBe(false);
          return wrap({ files: ["z.md", "SKILL.md"].map((path) => ({ path, content: "body fixture" })) });
        case "/v1/changelog":
          expect(keyed).toBe(false);
          return wrap({ entries: [
            { date: "2026-12-02", title: "First" },
            { date: "2026-12-03", title: "Last" },
            { date: "2026-12-03", title: "A breaking change", breaking: true },
          ] });
        case "/v1/openapi.json":
          expect(keyed).toBe(false);
          return Response.json({
            openapi: "3.1.0",
            info: { version: "1.0", description: `See ${production}/v1.` },
            servers: [{ url: `${production}/v1` }],
            paths: { [`/tools/${name}`]: { post: { "x-spend": "none" } } },
          });
        default:
          throw new Error(`Unexpected inventory request ${pathname}`);
      }
    });
    vi.stubGlobal("fetch", fetch);

    const keyless = await captureLumenloopInventory();
    expect(fetch.mock.calls.every(([, options]) => Object.keys(options.headers).length === 0)).toBe(true);
    const keyed = await captureLumenloopInventory({ apiKey: "fixture-key" });
    expect(JSON.stringify(keyed.tools.filter((tool) => tool.listed_in_public_catalog))).toBe(JSON.stringify(keyless.tools));
    expect(JSON.stringify(keyed.skills.filter((skill) => !skill.partner_stub))).toBe(JSON.stringify(keyless.skills));
    expect(keyless).toMatchObject({ access: null, publicToolCount: 1, stubToolCount: 0, toolCount: 1, skillCount: 1 });
    expect(keyed).toMatchObject({
      access: { tier: "partner", lane: "external" }, publicToolCount: 1, stubToolCount: 1, toolCount: 2, skillCount: 2,
      source: { access: `${production}/v1`, tools: `${production}/v1/tools`,
        research: "research/decisions/0013-lumenloop-ng-surface-and-grounding.md" },
      changelogCursor: { date: "2026-12-03", title: "A breaking change", breaking: true },
      changelogEntryCount: 3, openapiOperationCount: 1,
      openapi: { info: { description: `See ${production}/v1.` }, servers: [{ url: `${production}/v1` }] },
    });
    expect(keyed.tools).toEqual([
      { name: "account_get", listed_in_public_catalog: false, partner_stub: true },
      {
        name, annotations: { readOnlyHint: true }, spend: "none", listed_in_public_catalog: true,
        detail: "https://docs.lumenloop.com/reference",
      },
    ]);
    expect(keyed.skills).toEqual([
      { ...privateSkill, partner_stub: true },
      { ...publicSkill, files: ["SKILL.md", "z.md"] },
    ]);
    expect(JSON.stringify(keyed)).not.toMatch(/private fixture|volatile fixture|body fixture|api\.lumenloop\.dev/);
  });

  it("reports the failing endpoint and network code without the cause message", async () => {
    vi.stubGlobal("fetch", async (url) => {
      if (!url.endsWith("/tools")) return Response.json({ success: true, data: { skills: [], entries: [] } });
      throw new TypeError("fetch failed", { cause: { code: "ECONNRESET", message: "private fixture" } });
    });
    await expect(captureLumenloopInventory()).rejects.toThrow(/^lumenloop \/tools: fetch failed \(ECONNRESET\)$/);
  });

  it("labels malformed JSON without repeating response content or retrying", async () => {
    const fetch = vi.fn(async (url) => {
      if (url.endsWith("/openapi.json")) return new Response("private fixture");
      return Response.json({ success: true, data: { tools: [], skills: [], entries: [] } });
    });
    vi.stubGlobal("fetch", fetch);
    await expect(captureLumenloopInventory()).rejects.toThrow(/^lumenloop \/openapi\.json: invalid JSON$/);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("rejects non-guest Lumenloop access tiers by default in CLI refresh unless explicitly overridden", () => {
    expect(() => assertExpectedLumenloopAccess(null)).not.toThrow();
    expect(() => assertExpectedLumenloopAccess({ tier: "guest", lane: "external" })).not.toThrow();
    expect(() => assertExpectedLumenloopAccess({ tier: "partner", lane: "external" })).toThrow(/guest-tier/);
    expect(() =>
      assertExpectedLumenloopAccess({ tier: "partner", lane: "external" }, { allowNonGuest: true })
    ).not.toThrow();
  });

  it("rejects a retired lumenloop.dev hostname or full URL in captured inventory", async () => {
    for (const openapiPayload of [
      { info: { description: "Host: LumenLoop.Dev" } },
      { servers: [{ url: `${retiredPreview}/v1` }] },
    ]) {
      vi.stubGlobal("fetch", async (url) => {
        const { pathname } = new URL(url);
        if (pathname === "/v1/openapi.json") return Response.json(openapiPayload);
        const key = pathname.split("/").pop();
        return Response.json({ success: true, data: { [key === "changelog" ? "entries" : key]: [] } });
      });
      await expect(captureLumenloopInventory({ origin: production })).rejects.toThrow("retired lumenloop.dev URL appeared in Lumenloop inventory");
    }
  });

  it("rejects an unapproved origin before making any request and refuses redirects", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 308, headers: { Location: "https://example.test" } }));
    vi.stubGlobal("fetch", fetch);
    for (const origin of ["https://example.test", retiredPreview, `${retiredPreview}/`, `${production}/`, "", "http://api.lumenloop.com"]) {
      await expect(captureLumenloopInventory({ origin, apiKey: "fixture-key" })).rejects.toThrow(/LUMENLOOP_API_BASE/);
    }
    expect(fetch).not.toHaveBeenCalled();
    await expect(captureLumenloopInventory()).rejects.toThrow(/HTTP 308/);
    expect(fetch).toHaveBeenCalled();
    expect(new Set(fetch.mock.calls.map(([url]) => new URL(url).origin))).toEqual(new Set([production]));
    expect(fetch.mock.calls.every(([, options]) => options?.redirect === "manual")).toBe(true);
  });

  it("fails when the keyed root returns no access", async () => {
    const fetch = vi.fn(async (url) => {
      switch (new URL(url).pathname) {
        case "/v1": return Response.json({ success: true, data: { your_access: null } });
        case "/v1/tools": return Response.json({ success: true, data: { tools: [] } });
        case "/v1/skills": return Response.json({ success: true, data: { skills: [] } });
        case "/v1/changelog": return Response.json({ success: true, data: { entries: [] } });
        case "/v1/openapi.json": return Response.json({ openapi: "3.1.0" });
        default: throw new Error(`Unexpected request ${url}`);
      }
    });
    vi.stubGlobal("fetch", fetch);
    await expect(captureLumenloopInventory({ apiKey: "fixture-key" })).rejects.toThrow(/your_access tier and lane/);
  });

  it("treats count-only changelogEntryCount bumps as unchanged while flagging changelogCursor drift", () => {
    const base = {
      fetchedAt: "2026-12-06T00:00:00Z",
      changelogEntryCount: 471,
      changelogCursor: { date: "2026-12-03", title: "Breaking change", breaking: true },
      tools: []
    };
    expect(
      inventorySemanticallyUnchanged(base, {
        ...base,
        fetchedAt: "2026-12-07T00:00:00Z",
        changelogEntryCount: 474
      })
    ).toBe(true);
    expect(
      inventorySemanticallyUnchanged(base, {
        ...base,
        fetchedAt: "2026-12-07T00:00:00Z",
        changelogEntryCount: 475,
        changelogCursor: { date: "2026-12-07", title: "New breaking change", breaking: true }
      })
    ).toBe(false);
    // Drops or missing-count regressions (e.g. meta.total disappearing -> null or page-length fallback) still count as drift.
    expect(
      inventorySemanticallyUnchanged(base, {
        ...base,
        fetchedAt: "2026-12-07T00:00:00Z",
        changelogEntryCount: null
      })
    ).toBe(false);
    expect(
      inventorySemanticallyUnchanged(base, {
        ...base,
        fetchedAt: "2026-12-07T00:00:00Z",
        changelogEntryCount: 50
      })
    ).toBe(false);
  });
});

describe("Scout status volatility normalization", () => {
  it("strips request telemetry and corpus churn from both observed field names", () => {
    const normalized = normalizeScoutStatus({
      generatedAt: "volatile",
      usage: { requests: 42 },
      version: "1.8.28",
      sources: [{ name: "projects", count: 100, lastUpdatedAt: "today", notes: "volatile" }],
      dataSources: [{ name: "repos", count: 200, lastUpdatedAt: "today", notes: "volatile" }]
    });
    expect(normalized).toEqual({
      version: "1.8.28",
      sources: [{ name: "projects" }],
      dataSources: [{ name: "repos" }]
    });
  });
});

describe("Stellar Docs llms.txt page index", () => {
  it("maps page links to catalog paths", () => {
    expect(docsPathFromLlmsUrl("https://developers.stellar.org/docs/build/index.md")).toBe("/docs/build");
    expect(docsPathFromLlmsUrl("https://developers.stellar.org/docs/learn/glossary.md")).toBe("/docs/learn/glossary");
    expect(docsPathFromLlmsUrl("https://developers.stellar.org/index.md")).toBe("/");
    expect(docsPathFromLlmsUrl("https://stellar.org/blog")).toBeNull();
  });

  it("separates pages from nested indexes and ignores inline and external links", () => {
    const text = [
      "# Stellar Developer Docs",
      "- [Build (193 pages)](https://developers.stellar.org/_llms/build.txt): Documentation for Build.",
      "- [Glossary](https://developers.stellar.org/docs/learn/glossary.md): See [assets](https://developers.stellar.org/docs/learn/assets).",
      "- [Core Concepts](https://developers.stellar.org/docs/learn/fundamentals/index.md): Basics.",
      "- [2026-10-08](https://developers.stellar.org/meetings/2026/10/08.md)",
      "- [Blog](https://stellar.org/blog)",
      "Text with [a link](https://developers.stellar.org/docs/other.md)."
    ].join("\n");
    expect(parseLlmsIndex(text)).toEqual({
      indexes: ["https://developers.stellar.org/_llms/build.txt"],
      pages: [
        { path: "/docs/learn/glossary", title: "Glossary" },
        { path: "/docs/learn/fundamentals", title: "Core Concepts" },
        { path: "/meetings/2026/10/08", title: "2026-10-08" }
      ]
    });
  });

  it("dedupes path/title pairs and sorts by path", () => {
    expect(normalizeTitles([
      { path: "/docs/b", title: "B" },
      { path: "/docs/a", title: "A" },
      { path: "/docs/b", title: "B" }
    ])).toEqual([{ path: "/docs/a", title: "A" }, { path: "/docs/b", title: "B" }]);
  });
});
