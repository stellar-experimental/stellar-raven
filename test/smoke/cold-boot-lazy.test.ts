/**
 * Isolated offline workerd smoke test verifying that cold routes never allocate
 * or validate `catalog/manifest.json`, and that the catalog warms only when a
 * catalog-reading tool call (`search`) actually runs.
 *
 * Intentionally lives in its own test file (Vitest default `isolate: true` gives
 * each smoke file a fresh Miniflare/workerd isolate) and never calls `loadCatalog()`.
 */
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { getCachedCatalog } from "../../src/catalog/load.ts";

const PUBLIC = "https://raven.stellar.org";
const TEST_TOKEN = "c".repeat(43);

function postRpc(
  url: string,
  method: string,
  params: Record<string, unknown>,
  id: number,
  headers: Record<string, string> = {}
): Promise<Response> {
  return SELF.fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
  });
}

describe("cold-boot catalog non-allocation in workerd", () => {
  it("keeps the runtime catalog uninitialized across public, health, auth-reject, and MCP handshake routes until search runs", async () => {
    expect(getCachedCatalog()).toBeUndefined();

    const digest = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(TEST_TOKEN))
    );
    await env.OAUTH_KV.put(
      "raven:api-key:v1:coldboot",
      [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("")
    );
    const authHeaders = { Authorization: `Bearer coldboot:${TEST_TOKEN}` };

    const health = await SELF.fetch(`${PUBLIC}/health`);
    expect(health.status).toBe(200);
    await health.text();
    expect(getCachedCatalog()).toBeUndefined();

    const healthSkills = await SELF.fetch(`${PUBLIC}/health/skills`);
    expect(healthSkills.status).toBe(503);
    await healthSkills.text();
    expect(getCachedCatalog()).toBeUndefined();

    const landing = await SELF.fetch(`${PUBLIC}/`);
    expect(landing.status).toBe(200);
    expect(await landing.text()).toContain("Stellar Raven");
    expect(getCachedCatalog()).toBeUndefined();

    const docs = await SELF.fetch(`${PUBLIC}/docs`);
    expect(docs.status).toBe(200);
    expect(await docs.text()).toContain("Stellar Raven documentation");
    expect(getCachedCatalog()).toBeUndefined();

    const playground = await SELF.fetch(`${PUBLIC}/playground`);
    expect(playground.status).toBe(200);
    await playground.text();
    expect(getCachedCatalog()).toBeUndefined();

    const unauthMcp = await postRpc(`${PUBLIC}/mcp`, "tools/list", {}, 1);
    expect(unauthMcp.status).toBe(401);
    await unauthMcp.text();
    expect(getCachedCatalog()).toBeUndefined();

    const init = await postRpc(
      `${PUBLIC}/mcp`,
      "initialize",
      {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "cold-boot-smoke", version: "0.0.0" }
      },
      2,
      authHeaders
    );
    expect(init.status).toBe(200);
    expect(await init.text()).toContain("stellar-raven-codemode");
    expect(getCachedCatalog()).toBeUndefined();

    const toolsList = await postRpc(`${PUBLIC}/mcp`, "tools/list", {}, 3, authHeaders);
    expect(toolsList.status).toBe(200);
    expect(await toolsList.text()).toContain('"search"');
    expect(getCachedCatalog()).toBeUndefined();

    const search = async (id: number) => {
      const response = await postRpc(
        `${PUBLIC}/mcp`,
        "tools/call",
        { name: "search", arguments: { query: "soroban", limit: 1 } },
        id,
        authHeaders
      );
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('\\"hits\\":[');
    };
    await search(4);
    const first = getCachedCatalog();
    expect(first).toBeDefined();
    await search(5);
    expect(getCachedCatalog()).toBe(first);
  });
});
