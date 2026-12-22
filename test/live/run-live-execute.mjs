#!/usr/bin/env node
/**
 * Manual live checks against an existing local server. The script never starts or stops a server.
 * Run: node test/live/run-live-execute.mjs --base-url http://localhost:<port>
 * These checks make real service calls and require the server's configured credentials.
 * They are separate from npm test. The offline suite validates their catalog references.
 */
import { existingServerUrl, isMain, mcpCall, parseRpc } from "./client.mjs";

function trim(s, n = 900) {
  const t = typeof s === "string" ? s : JSON.stringify(s);
  return t.length > n ? `${t.slice(0, n)}… [trimmed ${t.length - n} chars]` : t;
}

export const CASES = [
  {
    label: "1. fan-out: codemode.search + scout, lumenloop, stellarDocs + skill read",
    code: `async () => {
      const discovery = await codemode.search({ query: "search stellar docs", limit: 3 });
      const [status, dir, docs, skill] = await Promise.all([
        scout.getStatus({}),
        lumenloop.projects_search({ query: "soroban", match: "words", limit: 3 }),
        stellarDocs.search_docs({ query: "soroban storage", hitsPerPage: 3 }),
        codemode.skill.read("skills.stellar-dev.stellar-standards")
      ]);
      console.log("discovery top hit:", discovery.hits[0] && discovery.hits[0].id);
      return {
        discoveryTop: discovery.hits[0]?.id ?? null,
        scoutApiVersion: status.ok ? status.data.apiVersion : status.error,
        scoutProjects: status.ok ? (status.data.sources.find(s => s.name === "projects")?.count ?? null) : null,
        lumenloopTotal: dir.ok ? dir.data.total : dir.error,
        lumenloopTop: dir.ok && dir.data.items[0] ? dir.data.items[0].slug : null,
        docsCandidates: docs.ok ? docs.data.candidates : docs.error,
        docsTopUrl: docs.ok ? (docs.data.hits[0]?.url ?? null) : null,
        skillChars: skill.ok ? skill.data.content.length : skill.error
      };
    }`,
    check: (text) => {
      try {
        const out = JSON.parse(text.split("\n", 1)[0]);
        if (typeof out.discoveryTop !== "string") return `discovery failed: ${JSON.stringify(out.discoveryTop)}`;
        if (typeof out.scoutApiVersion !== "string") return `scout failed: ${JSON.stringify(out.scoutApiVersion)}`;
        if (typeof out.lumenloopTotal !== "number") return `lumenloop failed: ${JSON.stringify(out.lumenloopTotal)}`;
        if (typeof out.docsCandidates !== "number") return `stellarDocs failed: ${JSON.stringify(out.docsCandidates)}`;
        if (typeof out.skillChars !== "number" || out.skillChars <= 0) return `skill read failed: ${JSON.stringify(out.skillChars)}`;
        return null;
      } catch (e) {
        return `unparseable fan-out result: ${e.message}`;
      }
    }
  },
  {
    label: "2. progression: broad projects_search → deeper projects_get(top slug)",
    code: `async () => {
      const dir = await lumenloop.projects_search({ query: "soroban", match: "words", limit: 3 });
      if (!dir.ok || !dir.data.items || dir.data.items.length === 0) return { step1: dir };
      const slug = dir.data.items[0].slug;
      const detail = await lumenloop.projects_get({ project: slug });
      return {
        broadTotal: dir.data.total,
        slug,
        detailOk: detail.ok && detail.data.item?.slug === slug,
        detailCategory: detail.ok ? detail.data.item?.category : detail.error,
        detailTitle: detail.ok ? detail.data.item?.title : null
      };
    }`,
    check: (text) => {
      try {
        const { detailOk, slug } = JSON.parse(text.split("\n", 1)[0]);
        if (typeof slug !== "string" || !slug.trim()) return "project search returned no slug";
        return detailOk === true ? null : "project detail did not resolve the search slug";
      } catch (e) {
        return `unparseable project detail result: ${e.message}`;
      }
    }
  },
  {
    id: "catalog-overview",
    label: "3. catalog() as data: arbitrary filtering (service/kind counts; all callable)",
    code: `async () => {
      const cat = await codemode.catalog();
      return {
        total: cat.entries.length,
        byService: cat.entries.reduce((m, e) => (m[e.service] = (m[e.service] || 0) + 1, m), {}),
        policyFieldsPresent: cat.entries.some(e => "policy" in e || "cost" in e || "auth" in e),
        operations: cat.entries.filter(e => e.kind === "operation").length
      };
    }`,
    check: (text) => {
      try {
        const out = JSON.parse(text.split("\n", 1)[0]);
        if (out.policyFieldsPresent !== false) return "catalog entries exposed internal policy/cost/auth fields";
        if (typeof out.total !== "number" || out.total <= 0) return `unexpected catalog total: ${JSON.stringify(out.total)}`;
        if (typeof out.operations !== "number" || out.operations <= 0) return `unexpected operations count: ${JSON.stringify(out.operations)}`;
        for (const svc of ["lumenloop", "scout", "stellarDocs", "stellarOrg", "skills"]) {
          if (!(out.byService?.[svc] > 0)) return `catalog missing service ${svc}`;
        }
        return null;
      } catch (e) {
        return `unparseable catalog() result: ${e.message}`;
      }
    }
  },
  {
    id: "excluded-op-absent",
    label: "4. build-excluded op does not exist in the sandbox (non-mutating own-property check)",
    expect: '"excludedPresent":false,"exposedPresent":true',
    code: `async () => ({
      excludedPresent: Object.prototype.hasOwnProperty.call(scout, "submitPartnerListing"),
      exposedPresent: Object.prototype.hasOwnProperty.call(scout, "getStatus")
    })`
  },
  {
    label: "5. fetch() throws (globalOutbound: null)",
    expect: '"threw":true',
    code: `async () => {
      try {
        await fetch("https://example.com");
        return { threw: false };
      } catch (e) {
        return { threw: true, message: String(e.message).slice(0, 120) };
      }
    }`
  },
  {
    label:
      "6. envelope guard split contract: payload reads throw a pointer; failed-call r.data is undefined + [envelope] warning; writes are write-through; raw envelope still returns",
    code: `async () => {
      const dir = await lumenloop.projects_search({ query: "soroban", match: "words", limit: 2 });
      const failed = await lumenloop.projects_search({ bogus_arg: 1 }); // unknown argument -> guard error
      const sp = await scout.searchProjects({ q: "soroban", limit: 1 });
      const out = { okGuard: null, errGuardIsUndefined: null, metaGuard: null, spOk: sp.ok, writeBack: null, viaData: dir.ok ? dir.data.total : null, raw: dir };
      try { void dir.items; out.okGuard = "NOT THROWN — guard missing"; }
      catch (e) { out.okGuard = String(e.message).slice(0, 160); }
      out.errGuardIsUndefined = typeof failed.data === "undefined";
      try { void sp.meta; out.metaGuard = "NOT THROWN — guard missing"; }
      catch (e) { out.metaGuard = String(e.message).slice(0, 160); }
      dir.total = dir.ok ? dir.data.total : -1;
      out.writeBack = dir.total;
      return out;
    }`,
    check: (text) => {
      if (!text.includes("[envelope] lumenloop.projects_search")) {
        return "console block missing the [envelope] lumenloop.projects_search warning";
      }
      // execute emits compact single-line JSON before any host-appended blocks or console output.
      const nl = text.indexOf("\n");
      const body = nl === -1 ? text : text.slice(0, nl);
      try {
        const out = JSON.parse(body);
        if (!out.raw?.ok || out.viaData === null) {
          return "precondition: lumenloop.projects_search not ok (upstream)";
        }
        if (!out.spOk) {
          return "precondition: scout.searchProjects not ok (upstream)";
        }
        if (out.errGuardIsUndefined !== true) {
          return "failed.data was not undefined (errGuardIsUndefined false)";
        }
        if (typeof out.okGuard !== "string" || !out.okGuard.includes("use r.data.items")) {
          return "dir.items did not throw a pointer at r.data.items";
        }
        if (typeof out.metaGuard !== "string" || !out.metaGuard.includes("use r.data.meta")) {
          return "sp.meta did not throw a pointer at r.data.meta";
        }
        if (typeof out.writeBack !== "number" || out.writeBack !== out.viaData) {
          return `writeBack ${out.writeBack} did not round-trip viaData ${out.viaData}`;
        }
      } catch (e) {
        return `unparseable case-6 result: ${e.message}`;
      }
      return null;
    }
  },
  {
    label: "7. search tool: build question surfaces a skill hit carrying availableSections",
    tool: "search",
    args: { query: "how do I write and deploy a soroban smart contract", limit: 10 },
    // Structured check runs on the parsed hits below (checkSearch).
    checkSearch: (hits) => {
      const skillHit = hits.find((h) => h.kind === "skill" && h.service === "skills");
      if (!skillHit) return "no skills.* skill hit in top-10";
      if (!Array.isArray(skillHit.availableSections) || skillHit.availableSections.length === 0) {
        return `skill hit ${skillHit.id} carries no availableSections`;
      }
      return null;
    }
  },
  {
    label: "8. oversized companion-file read returns the FULL body plus an advisory notice",
    code: `async () => {
      const r = await codemode.skill.read("skills.stellar-dev.stellar-standards", { sections: ["file:ecosystem.md"] });
      const content = r.ok ? r.data.sections[0].content : "";
      return {
        pass: r.ok && r.data.sections.length === 1 && content.length > 24000 && typeof r.data.notice === "string" && r.data.availableSections.length > 5,
        notice: r.ok ? (r.data.notice?.slice(0, 140) ?? null) : r.error,
        chars: content.length,
        sectionCount: r.ok ? r.data.availableSections.length : 0
      };
    }`,
    expect: '"pass":true'
  },
  {
    label: "9. section-first read of the same skill returns full section content, no notice",
    code: `async () => {
      const index = await codemode.skill.read("skills.stellar-dev.stellar-standards");
      if (!index.ok) return { pass: false, error: index.error };
      const slug = index.data.availableSections.find((s) => !s.startsWith("file:"));
      const r = await codemode.skill.read("skills.stellar-dev.stellar-standards", { sections: [slug] });
      return {
        pass: r.ok && r.data.sections.length === 1 && r.data.sections[0].content.length > 50 && r.data.notice === undefined,
        slug,
        chars: r.ok ? r.data.sections[0].content.length : 0
      };
    }`,
    expect: '"pass":true'
  },
  {
    label: "10. stellarOrg: search_site page hit → get_page reads the same-origin page",
    code: `async () => {
      const found = await stellarOrg.search_site({ query: "enterprise fund", limit: 5 });
      if (!found.ok) return { searchOk: false, error: found.error };
      const hit = found.data.hits.find((h) => typeof h.path === "string" && h.path.startsWith("/enterprise-fund"));
      if (!hit) return { searchOk: true, hitPath: null, paths: found.data.hits.map((h) => h.path ?? h.kind) };
      const page = await stellarOrg.get_page({ path: hit.path });
      return {
        searchOk: true,
        hitPath: hit.path,
        pageOk: page.ok,
        pagePath: page.ok ? page.data.path : null,
        pageUrl: page.ok ? page.data.url : null,
        contentChars: page.ok ? page.data.content.trim().length : 0,
        error: page.ok ? null : page.error
      };
    }`,
    check: (text) => {
      try {
        const out = JSON.parse(text.split("\n", 1)[0]);
        if (!out.searchOk) return `search_site failed: ${JSON.stringify(out.error)}`;
        if (!out.hitPath) return `no /enterprise-fund page hit: ${JSON.stringify(out.paths)}`;
        if (out.pageOk !== true) return `get_page failed: ${JSON.stringify(out.error)}`;
        if (typeof out.pagePath !== "string" || !out.pagePath.startsWith("/enterprise-fund")) {
          return `get_page served an unexpected path: ${JSON.stringify(out.pagePath)}`;
        }
        const url = new URL(out.pageUrl);
        if (url.origin !== "https://stellar.org") return `get_page left stellar.org: ${out.pageUrl}`;
        return out.contentChars > 0 ? null : "get_page returned empty page text";
      } catch (e) {
        return `unparseable stellarOrg result: ${e.message}`;
      }
    }
  }
];

async function main() {
  const BASE = existingServerUrl();
  const health = await fetch(`${BASE}/health`);
  if (!health.ok) throw new Error(`Server health check failed: HTTP ${health.status}`);

  let failures = 0;

  // initialize must carry the server instructions (workflow + envelope).
  const initRes = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "live-test", version: "0.0.0" }
      }
    })
  });
  if (!initRes.ok) throw new Error(`MCP initialize HTTP ${initRes.status}`);
  const initText = await initRes.text();
  const init = parseRpc(initText);
  const instructions = init.result?.instructions ?? "";
  const hasEnvelopeContract =
    instructions.includes("{ ok: true, data, asOf, asOfBasis, caveat? }") &&
    instructions.includes("{ ok: false, error: { kind, message, code?, field?, hint? } }");
  console.log(`=== initialize carries instructions (envelope contract present: ${hasEnvelopeContract})`);
  console.log(trim(instructions, 300));
  console.log();
  if (!hasEnvelopeContract) failures += 1;
  for (const { label, code, tool, args, expect, check, checkSearch } of CASES) {
    const started = Date.now();
    const r = await mcpCall(BASE, tool ?? "execute", args ?? { code });
    const ms = Date.now() - started;
    let failReason = r.isError ? "isError" : null;
    if (!failReason && expect && !r.text.includes(expect)) failReason = `missing expected ${expect}`;
    if (!failReason && check) failReason = check(r.text);
    if (!failReason && checkSearch) {
      try {
        failReason = checkSearch(JSON.parse(r.text).hits ?? []);
      } catch (e) {
        failReason = `unparseable search response: ${e.message}`;
      }
    }
    console.log(`=== ${label} (${ms} ms, ${failReason ? `FAIL: ${failReason}` : "ok"})`);
    console.log(trim(r.text));
    console.log();
    if (failReason) failures += 1;
  }

  if (failures > 0) {
    console.error(`${failures} check(s) failed`);
    process.exitCode = 1;
  } else {
    console.log("all live cases completed without tool errors.");
  }
}

if (isMain(import.meta.url)) main().catch((e) => {
  console.error(e);
  process.exit(1);
});
