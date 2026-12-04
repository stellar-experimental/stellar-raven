import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  MANIFEST_PATH,
  assertLoopbackMcpUrl,
  executeCodeForOperation,
  forwardOperation,
  loadPlainOperationSurface,
  operationIdFromPlainTool,
  parseMcpHttpResponse,
  plainToolName
} from "../eval/qa/plain-operation-harness.mjs";

const runGenerated = (code, bindings) =>
  new Function(...Object.keys(bindings), `return (${code})();`)(...Object.values(bindings));

describe("plain operation eval harness", () => {
  it("derives exactly the exposed operation manifest surface", () => {
    const surface = loadPlainOperationSurface();
    const manifestOpIds = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"))
      .entries.filter((entry) => entry.kind === "operation")
      .map((entry) => entry.id)
      .sort();
    expect(surface.tools.map((tool) => operationIdFromPlainTool(tool.name))).toEqual(manifestOpIds);
    expect(surface.metrics.toolCount).toBe(surface.tools.length);
    expect(surface.metrics.serializedToolsChars).toBeGreaterThan(surface.metrics.descriptionsChars);
    expect(surface.metrics.metricMeaning).toMatch(/not consumed model context/);
    expect(surface.metrics.surfaceSha256).toMatch(/^[a-f0-9]{64}$/);
    for (const tool of surface.tools) {
      const id = operationIdFromPlainTool(tool.name);
      expect(plainToolName(id)).toBe(tool.name);
      expect(surface.byName.get(tool.name)?.id).toBe(id);
    }
  });

  it("generates a fixed operation call with JSON-only model arguments", async () => {
    const entry = { id: "scout.searchProjects" };
    const args = { query: "x\"); throw new Error('no') //" };
    const code = executeCodeForOperation(entry, args);
    const searchProjects = vi.fn(async () => ({ ok: true }));
    await runGenerated(code, { scout: { searchProjects } });
    expect(searchProjects).toHaveBeenCalledOnce();
    expect(searchProjects).toHaveBeenCalledWith(args);
  });

  it("rejects double-underscore operation names instead of relying on parsing convention", () => {
    expect(() => plainToolName("scout.bad__name")).toThrow(/double underscores/);
    expect(operationIdFromPlainTool("scout_bad__name")).toBeNull();
  });

  it("preserves __proto__ as an own argument key", async () => {
    const args = JSON.parse('{"__proto__":{"polluted":true},"query":"safe"}');
    const code = executeCodeForOperation({ id: "scout.searchProjects" }, args);
    let received;
    await runGenerated(code, {
      scout: {
        searchProjects: async (input) => {
          received = input;
          return { ok: true };
        }
      }
    });
    expect(Object.hasOwn(received, "__proto__")).toBe(true);
    expect(Object.getOwnPropertyDescriptor(received, "__proto__")?.value).toEqual({ polluted: true });
    expect(Object.getPrototypeOf(received)).toBe(Object.prototype);
    expect(received.query).toBe("safe");
  });

  it("accepts only a loopback MCP upstream", () => {
    expect(assertLoopbackMcpUrl("http://localhost:8787/mcp")).toBe("http://localhost:8787/mcp");
    expect(assertLoopbackMcpUrl("http://127.0.0.1:8787/mcp")).toBe("http://127.0.0.1:8787/mcp");
    expect(() => assertLoopbackMcpUrl("https://raven.stellar.org/mcp")).toThrow(/loopback/);
    expect(() => assertLoopbackMcpUrl("http://localhost:8787/not-mcp")).toThrow(/loopback/);
  });

  it("parses JSON and SSE MCP responses", () => {
    expect(parseMcpHttpResponse('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}').result.ok).toBe(true);
    expect(
      parseMcpHttpResponse('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n').result.ok
    ).toBe(true);
  });

  it("forwards one plain tool through the shipped execute surface", async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const request = JSON.parse(init.body);
      expect(request.params.name).toBe("execute");
      const search_docs = vi.fn(async () => ({ ok: true }));
      await runGenerated(request.params.arguments.code, { stellarDocs: { search_docs } });
      expect(search_docs).toHaveBeenCalledOnce();
      expect(search_docs).toHaveBeenCalledWith({ query: "fees" });
      return new Response(
        'event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"content":[{"type":"text","text":"{\\"ok\\":true}"}]}}\n\n',
        { status: 200 }
      );
    });
    const result = await forwardOperation({
      upstreamUrl: "http://localhost:8787/mcp",
      entry: { id: "stellarDocs.search_docs" },
      args: { query: "fees" },
      requestId: 7,
      fetchImpl
    });
    expect(result.content[0].text).toBe('{"ok":true}');
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
