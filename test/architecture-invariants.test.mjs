import { readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { parse, tokenizer } from "acorn";
import { expect, it } from "vitest";
import { ravenSvg } from "../src/site.ts";

const read = path => readFileSync(path, "utf8");
function syntaxNodes(source, predicate) {
  const program = parse(stripTypeScriptTypes(source), { ecmaVersion: "latest", sourceType: "module" });
  const matches = [];
  function visit(node) {
    if (!node?.type) return;
    if (predicate(node)) matches.push(node);
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  }
  visit(program);
  return matches;
}

function filesIn(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

it("keeps Mintlify maintenance credentials outside runtime source and bindings", () => {
  const paths = [...filesIn("src"), "wrangler.jsonc"];
  expect(paths.filter(path => read(path).includes("MINTLIFY_ADMIN"))).toEqual([]);
});

it("keeps plain-Node modules independent of Cloudflare runtime imports", () => {
  const paths = ["src/catalog", "src/policy", "src/adapters", "src/skills"].flatMap(filesIn);
  for (const path of [...paths, "src/mcp/tools.ts"].filter(path => /\.[cm]?[jt]sx?$/.test(path))) {
    const source = read(path);
    if (!/cloudflare:workers|@cloudflare\/codemode/.test(source)) continue;
    // Inspect tokens before type erasure so import type and export type also count.
    const tokens = [...tokenizer(source, { ecmaVersion: "latest", sourceType: "module" })];
    for (const [i, token] of tokens.entries()) {
      if (token.type.label !== "string" || !/^(?:cloudflare:workers|@cloudflare\/codemode)(?:\/|$)/.test(token.value)) continue;
      const previous = tokens[i - 1];
      const imported = ["from", "import"].includes(previous?.value) ||
        (previous?.type.label === "(" && ["import", "require"].includes(tokens[i - 2]?.value));
      expect(imported, `${path} imports ${token.value}`).toBe(false);
    }
  }
});

it("disables global outbound access on every dynamic worker executor", () => {
  const executors = syntaxNodes(read("src/executor/run.ts"), node =>
    node.type === "NewExpression" && node.callee.name === "DynamicWorkerExecutor");
  expect(executors.length).toBeGreaterThan(0);
  for (const executor of executors) {
    const [options] = executor.arguments;
    expect(options.type).toBe("ObjectExpression");
    const outbound = options.properties.findLast(prop =>
      prop.type === "SpreadElement" || prop.computed || (prop.key.name ?? prop.key.value) === "globalOutbound");
    expect(outbound).toMatchObject({ type: "Property", computed: false, value: { type: "Literal", value: null } });
  }
});

it("keeps the QA compiler independent of the routing corpus", () => {
  expect(read("eval/qa/compile-qa.mjs")).not.toMatch(/(?:eval|\.\.)(?:\/|["'`]\s*,\s*["'`])corpus\b/);
});

it("ships only the public projection of partner inventory entries", () => {
  const inventory = JSON.parse(read("inventory/lumenloop.json"));
  for (const tool of inventory.tools.filter(tool => tool.partner_stub || tool.listed_in_public_catalog === false)) {
    expect(Object.keys(tool).sort()).toEqual(["listed_in_public_catalog", "name", "partner_stub"]);
    expect(tool).toMatchObject({ name: expect.any(String), listed_in_public_catalog: false, partner_stub: true });
  }
  for (const skill of inventory.skills.filter(skill => skill.partner_stub || skill.tier === "partner" || skill.set === "partner")) {
    expect(Object.keys(skill).sort()).toEqual(["name", "partner_stub", "set", "tier"]);
    expect(skill).toMatchObject({ name: expect.any(String), partner_stub: true, set: expect.any(String), tier: expect.any(String) });
  }
});

it("uses the site's raven mark in each public SVG", () => {
  const path = ravenSvg("icon").match(/<path\b[^>]*\bd="([^"]+)"/)?.[1];
  expect(path).toBeTruthy();
  for (const file of ["raven-icon.svg", "raven-logo-dark.svg", "raven-logo-light.svg"]) {
    expect(read(join("public", file)), file).toContain(`d="${path}"`);
  }
});

it("packages the production MCP endpoint, review cases and canonical icon for OpenAI", () => {
  const dir = "plugins/openai/stellar-raven";
  const icon = "assets/raven-icon-512.png";
  expect(filesIn(dir).sort()).toEqual([icon, "mcp.json", "plugin.json"].map(path => join(dir, path)));
  const { mcpServers } = JSON.parse(read(join(dir, "mcp.json")));
  expect(Object.keys(mcpServers)).toEqual(["stellar-raven"]);
  expect(mcpServers["stellar-raven"].url).toBe("https://raven.stellar.org/mcp");
  const { extensions } = JSON.parse(read(join(dir, "plugin.json")));
  const cases = extensions["com.openai"].review.test_cases;
  expect(cases.positive).toHaveLength(5);
  expect(cases.negative).toHaveLength(3);
  expect(readFileSync(join(dir, icon)).equals(readFileSync("assets/brand/raven-icon-512.png"))).toBe(true);
});
