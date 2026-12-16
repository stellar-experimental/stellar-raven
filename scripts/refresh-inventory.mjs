#!/usr/bin/env node
// Regenerate the four service inventory snapshots under inventory/ (lumenloop,
// stellar-light, stellar-docs + titles, stellar-org).
//   node scripts/refresh-inventory.mjs [--service SERVICE [--keyless]]
//
// Reads .env (LUMENLOOP_API_KEY, MINTLIFY_ASSISTANT_API_KEY) + process.env.
// Deterministic and idempotent (preserves existing fetchedAt when content is unchanged);
// Refuses to write if a secret `.env` or `SECRET_ENV_NAMES` value (>=6 chars) appears in output.
//
// Lumenloop public metadata is fetched keylessly. Authenticated discovery adds
// tool and skill stubs and the caller's tier/lane.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchJson, parseEnvFile, sortDeep } from "./lib/shared.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INVENTORY_DIR = join(ROOT, "inventory");

const LUMENLOOP_PRODUCTION_ORIGIN = "https://api.lumenloop.com";
const LUMENLOOP_ACTIVE_ORIGIN = LUMENLOOP_PRODUCTION_ORIGIN;
const LUMENLOOP_ORIGINS = new Set([LUMENLOOP_PRODUCTION_ORIGIN]);
const LUMENLOOP_BASE = `${LUMENLOOP_PRODUCTION_ORIGIN}/v1`;

// ---------------------------------------------------------------------------
// Stellar Docs (Mintlify) — backend identity mirrors specs/stellar-docs.json `backend`.
// ---------------------------------------------------------------------------
const STELLAR_DOCS_ORIGIN = "https://developers.stellar.org";
const MINTLIFY_API_BASE = "https://api.mintlify.com";
const MINTLIFY_SUBDOMAIN = "stellardevelopmentfoundation";
const MINTLIFY_SEARCH_PATH = `/discovery/v1/search/${MINTLIFY_SUBDOMAIN}`;
const MINTLIFY_PAGE_PATH = `/discovery/v1/page/${MINTLIFY_SUBDOMAIN}`;
const MINTLIFY_AUTH_ENV = "MINTLIFY_ASSISTANT_API_KEY";
// Fixed probe query: it only proves the search contract answers; its hits are
// not recorded, so ranking churn cannot produce drift.
const MINTLIFY_PROBE_QUERY = "glossary";
// Bound for the recursive /_llms/ index walk; reaching it means a cycle or a
// layout change, so the refresh fails instead of recording a partial corpus.
const MAX_LLMS_INDEX_FILES = 50;

// ---------------------------------------------------------------------------
// stellar.org — keyless site search and one page probe; mirrors specs/stellar-org.json `backend`.
// ---------------------------------------------------------------------------
const STELLAR_ORG_ORIGIN = "https://stellar.org";
const STELLAR_ORG_SEARCH_PATH = "/api/search";
const STELLAR_ORG_USER_AGENT = "RavenMCP/1.0";
// Fixed probes: only the response shape is recorded, so ranking and page copy cannot produce drift.
const STELLAR_ORG_PROBE_QUERY = "roadmap";
const STELLAR_ORG_PROBE_PATH = "/";

// .env parser + JSON fetch + deep key sort live in scripts/lib/shared.mjs
// (shared with scripts/check-skills-drift.mjs; this file's behavior is canonical).
const ENV = { ...parseEnvFile(join(ROOT, ".env")), ...process.env };

function requireEnv(name) {
  const value = ENV[name];
  if (!value) throw new Error(`missing required env var ${name} (set it in .env)`);
  return value;
}

// ---------------------------------------------------------------------------
// Deterministic serialization + idempotent writes + secret scrubbing
// ---------------------------------------------------------------------------
function stableStringify(value) {
  return `${JSON.stringify(sortDeep(value), null, 2)}\n`;
}

// Union .env entries and secret process.env vars so env-only runs are still scrub-checked.
const SECRET_ENV_NAMES = ["LUMENLOOP_API_KEY", "MINTLIFY_ASSISTANT_API_KEY"];

const SECRET_VALUES = (() => {
  const byPair = new Map();
  const add = (k, v) => {
    if (typeof v === "string" && v.length >= 6) byPair.set(`${k}=${v}`, [k, v]);
  };
  for (const [k, v] of Object.entries(parseEnvFile(join(ROOT, ".env")))) {
    if (k !== "LUMENLOOP_API_BASE") add(k, v);
  }
  for (const k of SECRET_ENV_NAMES) add(k, process.env[k]);
  return [...byPair.values()];
})();

// Match src/policy/redact.ts's secret names.
// Keep this helper local so the maintenance script still runs as plain JavaScript.
const ERROR_SECRET_ENV_NAMES = [
  "LUMENLOOP_API_KEY", "MINTLIFY_ASSISTANT_API_KEY",
  "MCP_SERVER_SECRET", "WORKOS_API_KEY"
];

function redactErrorMessage(message) {
  const variants = new Set();
  for (const name of ERROR_SECRET_ENV_NAMES) {
    const value = ENV[name];
    if (typeof value !== "string" || value.length === 0) continue;
    variants.add(value);
    variants.add(encodeURIComponent(value));
    variants.add(Buffer.from(value).toString("base64"));
  }
  // Replace once, longest first: overlapping secrets cannot expose a suffix or
  // rewrite the replacement marker. Escape every regex metacharacter literally.
  const pattern = [...variants].sort((a, b) => b.length - a.length)
    .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return pattern ? String(message).replace(new RegExp(pattern, "g"), "[redacted]") : String(message);
}

function assertNoSecrets(fileName, text) {
  for (const [name, value] of SECRET_VALUES) {
    if (text.includes(value)) {
      throw new Error(`refusing to write ${fileName}: output contains the value of ${name}`);
    }
  }
}

/**
 * True when an inventory snapshot differs only by volatile fields (`fetchedAt`
 * or count-only `changelogEntryCount` bumps while `changelogCursor`, tools,
 * skills, and OpenAPI schema are unchanged). Breaking/semantic `changelogCursor`
 * changes still count as drift and trigger a write.
 */
export function inventorySemanticallyUnchanged(existing, candidate) {
  const countOnlyBump =
    typeof existing?.changelogEntryCount === "number" &&
    typeof candidate?.changelogEntryCount === "number" &&
    candidate.changelogEntryCount >= existing.changelogEntryCount;
  const existingNormalized = {
    ...existing,
    fetchedAt: candidate.fetchedAt,
    ...(countOnlyBump ? { changelogEntryCount: candidate.changelogEntryCount } : {})
  };
  return stableStringify(existingNormalized) === stableStringify(candidate);
}

function writeInventory(fileName, candidate) {
  const path = join(INVENTORY_DIR, fileName);
  const next = stableStringify(candidate);
  assertNoSecrets(fileName, next);
  if (existsSync(path)) {
    try {
      const existing = JSON.parse(readFileSync(path, "utf8"));
      if (inventorySemanticallyUnchanged(existing, candidate)) {
        console.log(`inventory/${fileName}: unchanged (kept fetchedAt ${existing.fetchedAt})`);
        return;
      }
    } catch {
      // unreadable/invalid existing file — fall through and rewrite
    }
  }
  writeFileSync(path, next);
  console.log(`inventory/${fileName}: written`);
}

// ---------------------------------------------------------------------------
// fetch helpers (fetchJson imported from ./lib/shared.mjs)
// ---------------------------------------------------------------------------
// Retry only the timed-out metadata GET, including time spent reading its body.
async function readInventoryGet(url, headers, label, read) {
  for (let attempt = 1; ; attempt++) {
    const signal = AbortSignal.timeout(30_000);
    try {
      const res = await fetch(url, { headers, redirect: "manual", signal });
      return await read(res);
    } catch (err) {
      const timedOut = err?.name === "TimeoutError" || (err?.name === "AbortError" && signal.aborted);
      if (!timedOut) {
        // A JSON parser error can contain part of an authenticated response.
        const message = err instanceof SyntaxError ? "invalid JSON" : err?.message ?? "request failed";
        const code = err?.cause?.code;
        const suffix = typeof code === "string" && /^[A-Z][A-Z0-9_]{1,39}$/.test(code) ? ` (${code})` : "";
        throw new Error(`${label}: ${message}${suffix}`);
      }
      if (attempt === 2) throw new Error(`${label}: timed out twice (30s per attempt)`);
    }
  }
}

async function fetchLumenloopJson(base, path, apiKey) {
  const label = `lumenloop ${path || "/v1"}`;
  const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  return readInventoryGet(`${base}${path}`, headers, label, (res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  });
}

async function lumenloopGet(base, path, apiKey) {
  const body = await fetchLumenloopJson(base, path, apiKey);
  if (body.success !== true) {
    const details = apiKey ? "" : ` ${body.code ?? ""} ${body.error ?? ""}`;
    throw new Error(`lumenloop ${path || "/v1"}: envelope error${details}`);
  }
  return body.data;
}

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);

function countOperations(openapi) {
  let count = 0;
  for (const pathItem of Object.values(openapi.paths ?? {})) {
    for (const key of Object.keys(pathItem)) if (HTTP_METHODS.has(key)) count += 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Lumenloop
// ---------------------------------------------------------------------------
const PUBLIC_TOOL_FIELDS = [
  "name", "tier", "category", "description", "when_to_use", "returns", "annotations",
  "spend", "cost", "async_flow", "input_schema", "output_schema", "example_args", "detail",
];

function assertNoStagingLumenloopUrls(value) {
  if (/lumenloop\.dev\b/i.test(JSON.stringify(value))) {
    throw new Error("retired lumenloop.dev URL appeared in Lumenloop inventory");
  }
  return value;
}

function lumenloopNames(entries, kind, namePattern) {
  if (!Array.isArray(entries)) throw new Error(`lumenloop: expected a ${kind} list`);
  const names = new Set();
  for (const { name } of entries) {
    if (typeof name !== "string" || !namePattern.test(name) || names.has(name)) {
      throw new Error(`lumenloop: invalid or duplicate ${kind} name`);
    }
    names.add(name);
  }
  return names;
}

export async function captureLumenloopInventory({ origin = LUMENLOOP_ACTIVE_ORIGIN, apiKey } = {}) {
  if (!LUMENLOOP_ORIGINS.has(origin)) {
    throw new Error("LUMENLOOP_API_BASE must be https://api.lumenloop.com");
  }
  const base = `${origin}/v1`;
  const [publicTools, publicSkills, changelog, openapi] = await Promise.all([
    lumenloopGet(base, "/tools"),
    lumenloopGet(base, "/skills"),
    lumenloopGet(base, "/changelog"),
    fetchLumenloopJson(base, "/openapi.json"),
  ]);
  const toolNamePattern = /^[a-z][a-z0-9_]*$/;
  const skillNamePattern = /^[a-z0-9][a-z0-9-]*$/;
  const publicToolNames = lumenloopNames(publicTools.tools, "tool", toolNamePattern);
  const publicToolListSpend = new Map(publicTools.tools.map(({ name, spend }) => [name, spend]));
  const publicSkillNames = lumenloopNames(publicSkills.skills, "skill", skillNamePattern);
  const [tools, skills] = await Promise.all([
    Promise.all([...publicToolNames].map(async (name) => {
      const detail = await lumenloopGet(base, `/tools/${name}`);
      if (detail.name !== name) throw new Error(`lumenloop /tools/${name}: detail name mismatch`);
      const listSpend = publicToolListSpend.get(name);
      if (listSpend !== detail.spend) {
        throw new Error(
          `lumenloop /tools/${name}: list spend ${JSON.stringify(listSpend)} disagrees with detail spend ${JSON.stringify(detail.spend)}`
        );
      }
      const tool = Object.fromEntries(PUBLIC_TOOL_FIELDS.map((field) => [field, detail[field]]));
      return { ...tool, listed_in_public_catalog: true };
    })),
    Promise.all(publicSkills.skills.map(async ({ name, set, tier, description }) => {
      if (set !== "public") throw new Error(`lumenloop /skills/${name}: expected a public skill`);
      const detail = await lumenloopGet(base, `/skills/${name}`);
      const files = detail.files.map(({ path }) => path);
      if (files.some((path) => typeof path !== "string")) {
        throw new Error(`lumenloop /skills/${name}: invalid file path`);
      }
      return { name, set, tier, description, files: files.sort() };
    })),
  ]);

  let access = null;
  if (apiKey) {
    const [root, callerTools, callerSkills] = await Promise.all([
      lumenloopGet(base, "", apiKey),
      lumenloopGet(base, "/tools", apiKey),
      lumenloopGet(base, "/skills", apiKey),
    ]);
    const { tier, lane } = root.your_access ?? {};
    if (typeof tier !== "string" || typeof lane !== "string") {
      throw new Error("lumenloop /v1: authenticated discovery did not return your_access tier and lane");
    }
    access = { tier, lane };
    for (const name of lumenloopNames(callerTools.tools, "caller tool", toolNamePattern)) {
      if (!publicToolNames.has(name)) tools.push({ name, listed_in_public_catalog: false, partner_stub: true });
    }
    lumenloopNames(callerSkills.skills, "caller skill", skillNamePattern);
    for (const { name, set, tier } of callerSkills.skills) {
      if (!publicSkillNames.has(name)) {
        if (typeof set !== "string" || typeof tier !== "string") {
          throw new Error("lumenloop /skills: caller skill is missing set or tier");
        }
        skills.push({ name, set, tier, partner_stub: true });
      }
    }
  }

  const entries = changelog.entries;
  const [latest] = [...entries].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  return assertNoStagingLumenloopUrls({
    service: "lumenloop",
    fetchedAt: new Date().toISOString(),
    source: {
      base: LUMENLOOP_BASE,
      access: LUMENLOOP_BASE,
      tools: `${LUMENLOOP_BASE}/tools`,
      toolDetail: `${LUMENLOOP_BASE}/tools/{name}`,
      skills: `${LUMENLOOP_BASE}/skills`,
      skillDetail: `${LUMENLOOP_BASE}/skills/{name}`,
      changelog: `${LUMENLOOP_BASE}/changelog`,
      openapi: `${LUMENLOOP_BASE}/openapi.json`,
      authEnv: "LUMENLOOP_API_KEY",
      research: "research/decisions/0013-lumenloop-ng-surface-and-grounding.md",
    },
    access,
    publicToolCount: publicToolNames.size,
    stubToolCount: tools.length - publicToolNames.size,
    toolCount: tools.length,
    tools: tools.sort((a, b) => a.name.localeCompare(b.name)),
    skillCount: skills.length,
    skills: skills.sort((a, b) => a.name.localeCompare(b.name)),
    changelogCursor: latest ? { date: latest.date, title: latest.title, breaking: latest.breaking ?? false } : null,
    changelogEntryCount: changelog.count ?? entries.length,
    openapiVersion: openapi.info?.version ?? null,
    openapiOperationCount: countOperations(openapi),
    openapi,
  });
}

export function assertExpectedLumenloopAccess(access, { allowNonGuest = false } = {}) {
  if (access == null || allowNonGuest) return;
  if (access.tier !== "guest") {
    throw new Error(
      `lumenloop keyed refresh expected guest-tier service credential (service:raven), got tier "${access.tier}" (set ALLOW_NON_GUEST_LUMENLOOP_KEY=1 to override)`
    );
  }
}

async function refreshLumenloop({ keyless = false } = {}) {
  const inventory = await captureLumenloopInventory({
    origin: ENV.LUMENLOOP_API_BASE,
    apiKey: keyless ? undefined : requireEnv("LUMENLOOP_API_KEY"),
  });
  assertExpectedLumenloopAccess(inventory.access, {
    allowNonGuest: ENV.ALLOW_NON_GUEST_LUMENLOOP_KEY === "1",
  });
  writeInventory("lumenloop.json", inventory);
  return inventory;
}

// ---------------------------------------------------------------------------
// Stellar Light / Scout
// ---------------------------------------------------------------------------
const STELLAR_LIGHT_BASE = "https://stellarlight.xyz";

async function refreshStellarLight() {
  const [openapi, status, changelog] = await Promise.all([
    fetchJson(`${STELLAR_LIGHT_BASE}/api/openapi.json`),
    fetchJson(`${STELLAR_LIGHT_BASE}/api/status`),
    fetchJson(`${STELLAR_LIGHT_BASE}/api/changelog?limit=1`),
  ]);

  const operationCount = countOperations(openapi);

  // Strip per-request/telemetry volatility so back-to-back runs are stable and
  // diffs reflect contract changes, not traffic. dataSources row counts /
  // snapshot dates churn daily (e.g. the Electric Capital snapshot) — keep only
  // which corpora EXIST; freshness belongs to the live /api/status call, and
  // letting it into the inventory would page the drift check every day.
  const statusSnapshot = normalizeScoutStatus(status);

  writeInventory("stellar-light.json", {
    service: "stellar-light",
    fetchedAt: new Date().toISOString(),
    source: {
      base: STELLAR_LIGHT_BASE,
      openapi: `${STELLAR_LIGHT_BASE}/api/openapi.json`,
      status: `${STELLAR_LIGHT_BASE}/api/status`,
      changelog: `${STELLAR_LIGHT_BASE}/api/changelog`,
      auth: "none (keyless, read-only)",
      research: "research/services/stellar-light.md",
    },
    openapiVersion: openapi.info?.version ?? null,
    operationCount,
    openapi,
    status: statusSnapshot,
    statusNote:
      "volatile fields (generatedAt, usage, sources/dataSources counts/dates/notes) stripped by scripts/refresh-inventory.mjs",
    changelogLatest: (changelog.entries ?? [])[0] ?? null,
    changelogEntryCount: changelog.meta?.total ?? null,
  });

  return { operationCount };
}

export function normalizeScoutStatus(status) {
  const { generatedAt: _g, usage: _u, ...statusSnapshot } = status;
  for (const field of ["sources", "dataSources"]) {
    if (Array.isArray(statusSnapshot[field])) {
      statusSnapshot[field] = statusSnapshot[field].map(({ name }) => ({ name }));
    }
  }
  return statusSnapshot;
}

// ---------------------------------------------------------------------------
// Stellar Docs (Mintlify) — docs/stellar-docs.md defines the endpoint and credential boundaries.
// ---------------------------------------------------------------------------
async function fetchText(url, label = url) {
  const attempts = 3;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.status >= 500 && attempt < attempts) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw Object.assign(new Error(`${label}: HTTP ${res.status}`), { final: true });
      return await res.text();
    } catch (err) {
      if (err.final || attempt >= attempts) {
        throw new Error(`${label}: ${err.message}${err.cause ? ` (${err.cause.code ?? err.cause.message ?? err.cause})` : ""}`);
      }
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Map a same-origin llms.txt link to the catalog's page-path form: no origin,
 * no `.md`, no trailing `/index` (`/docs/build/index.md` -> `/docs/build`).
 * Returns null for any other origin.
 */
export function docsPathFromLlmsUrl(url, origin = STELLAR_DOCS_ORIGIN) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.origin !== origin) return null;
  const path = parsed.pathname.replace(/\.md$/, "").replace(/\/index$/, "").replace(/\/+$/, "");
  return path === "" ? "/" : path;
}

/**
 * Parse one llms.txt index file. A list item that links a same-origin `.md`
 * file is a page; one that links a same-origin `/_llms/*.txt` file is a nested
 * index the caller must follow. Inline links in descriptions are ignored.
 */
export function parseLlmsIndex(text, origin = STELLAR_DOCS_ORIGIN) {
  const pages = [];
  const indexes = [];
  for (const line of text.split("\n")) {
    const match = /^- \[(.+?)\]\((\S+?)\)(?::\s|$)/.exec(line.trim());
    if (!match) continue;
    const [, title, url] = match;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    if (parsed.origin !== origin) continue;
    if (/^\/_llms\/.+\.txt$/.test(parsed.pathname)) {
      indexes.push(`${origin}${parsed.pathname}`);
    } else if (parsed.pathname.endsWith(".md")) {
      pages.push({ path: docsPathFromLlmsUrl(url, origin), title: title.trim() });
    }
  }
  return { pages, indexes };
}

/** Deduplicate on path + title and sort by path, then title. */
export function normalizeTitles(pages) {
  const seen = new Set();
  const titles = [];
  for (const { path, title } of pages) {
    if (!path || !title) continue;
    const key = `${path} ${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    titles.push({ path, title });
  }
  return titles.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.title.localeCompare(b.title)));
}

function shapeOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return typeof value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, shapeOf(value[key])]));
}

async function mintlifyPost(path, apiKey, body, label) {
  return fetchJson(`${MINTLIFY_API_BASE}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body,
    label,
  });
}

async function refreshStellarDocs() {
  const apiKey = requireEnv(MINTLIFY_AUTH_ENV);

  // Page index: keyless llms.txt plus every nested /_llms/ index it links.
  const rootUrl = `${STELLAR_DOCS_ORIGIN}/llms.txt`;
  const queue = [rootUrl];
  const visited = new Set();
  const indexFiles = [];
  const pages = [];
  while (queue.length > 0) {
    const url = queue.shift();
    if (visited.has(url)) continue;
    if (visited.size >= MAX_LLMS_INDEX_FILES) {
      throw new Error(`llms.txt index walk exceeded ${MAX_LLMS_INDEX_FILES} files; refusing to record a partial page index`);
    }
    visited.add(url);
    const text = await fetchText(url, `stellar docs ${new URL(url).pathname}`);
    const parsed = parseLlmsIndex(text);
    indexFiles.push({ path: new URL(url).pathname, pageCount: parsed.pages.length, sha256: sha256(text) });
    pages.push(...parsed.pages);
    queue.push(...parsed.indexes);
  }
  const titles = normalizeTitles(pages);
  if (titles.length === 0) {
    throw new Error("stellar docs llms.txt: no page entries parsed; refusing to record an empty page index");
  }
  indexFiles.sort((a, b) => a.path.localeCompare(b.path));

  // Authenticated contract probes. Only the response shape is recorded.
  const searchRes = await mintlifyPost(MINTLIFY_SEARCH_PATH, apiKey, { query: MINTLIFY_PROBE_QUERY, pageSize: 1 }, "mintlify search");
  if (!Array.isArray(searchRes) || searchRes.length === 0 || typeof searchRes[0]?.path !== "string") {
    throw new Error("mintlify search: expected a non-empty array of { path, content, metadata }");
  }
  const pageRes = await mintlifyPost(MINTLIFY_PAGE_PATH, apiKey, { path: searchRes[0].path }, "mintlify page");
  if (typeof pageRes?.content !== "string") {
    throw new Error("mintlify page: expected { path, content }");
  }

  writeInventory("stellar-docs.json", {
    service: "stellar-docs",
    fetchedAt: new Date().toISOString(),
    source: {
      backend: "mintlify",
      apiBase: MINTLIFY_API_BASE,
      searchPath: MINTLIFY_SEARCH_PATH,
      pagePath: MINTLIFY_PAGE_PATH,
      subdomain: MINTLIFY_SUBDOMAIN,
      siteOrigin: STELLAR_DOCS_ORIGIN,
      authEnv: MINTLIFY_AUTH_ENV,
      llmsTxt: rootUrl,
      research: "research/services/stellar-docs-mintlify.md",
    },
    contract: {
      searchProbe: { body: { pageSize: 1, query: MINTLIFY_PROBE_QUERY }, resultShape: shapeOf(searchRes[0]) },
      pageProbe: { resultShape: shapeOf(pageRes) },
    },
    pageIndex: {
      pageCount: titles.length,
      indexFiles,
    },
  });

  // Page-title snapshot from the llms.txt page index: the specific concept
  // vocabulary ("Muxed Accounts", "Sponsored Reserves") that neither the op
  // descriptions nor the coarse taxonomy topic slugs carry. build-catalog.mjs
  // scopes these per docs operation by path prefix and distills them into the
  // low-weight `keywords` field the scorer blends in.
  writeInventory("stellar-docs-titles.json", {
    service: "stellar-docs",
    fetchedAt: new Date().toISOString(),
    source: {
      llmsTxt: rootUrl,
      auth: "none (keyless)",
      method:
        "llms.txt plus every nested /_llms/*.txt index; one list item per page; title = link text, path = same-origin URL without origin, .md, or trailing /index; deduped, sorted by path then title",
    },
    total: titles.length,
    titles,
  });

  return { pageTitleCount: titles.length, indexFileCount: indexFiles.length };
}

// ---------------------------------------------------------------------------
// stellar.org — research/services/stellar-org-site.md records the contract.
// ---------------------------------------------------------------------------
async function refreshStellarOrg() {
  const search = await fetchJson(
    `${STELLAR_ORG_ORIGIN}${STELLAR_ORG_SEARCH_PATH}?${new URLSearchParams({ q: STELLAR_ORG_PROBE_QUERY, locale: "en" })}`,
    { headers: { "User-Agent": STELLAR_ORG_USER_AGENT }, label: "stellar.org search" },
  );
  if (!Array.isArray(search?.results) || search.results.length === 0) {
    throw new Error("stellar.org search: expected a non-empty results array");
  }
  const rowKeys = [...new Set(search.results.flatMap((row) => Object.keys(row ?? {})))].sort();
  const { res, html } = await readInventoryGet(
    `${STELLAR_ORG_ORIGIN}${STELLAR_ORG_PROBE_PATH}`,
    { "User-Agent": STELLAR_ORG_USER_AGENT },
    "stellar.org page",
    async (res) => ({ res, html: await res.text() }),
  );
  writeInventory("stellar-org.json", {
    service: "stellar-org",
    fetchedAt: new Date().toISOString(),
    source: {
      origin: STELLAR_ORG_ORIGIN,
      searchPath: STELLAR_ORG_SEARCH_PATH,
      auth: "none (keyless)",
      spec: "specs/stellar-org.json",
      research: "research/services/stellar-org-site.md",
    },
    contract: {
      searchProbe: {
        query: STELLAR_ORG_PROBE_QUERY,
        responseKeys: Object.keys(search).sort(),
        rowKeys,
      },
      pageProbe: {
        path: STELLAR_ORG_PROBE_PATH,
        status: res.status,
        contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim(),
        hasMain: /<main\b/i.test(html),
      },
    },
  });
  return { rowKeyCount: rowKeys.length };
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------
export function parseServiceArg(args) {
  if (args.length === 0) return "all";
  if (args.length !== 2 || args[0] !== "--service") {
    throw new Error("usage: node scripts/refresh-inventory.mjs [--service SERVICE [--keyless]]");
  }
  const service = args[1];
  if (!["lumenloop", "stellar-light", "stellar-docs", "stellar-org"].includes(service)) {
    throw new Error(`unknown service "${service}" (expected lumenloop, stellar-light, stellar-docs, or stellar-org)`);
  }
  return service;
}

async function main() {
  mkdirSync(INVENTORY_DIR, { recursive: true });
  const args = process.argv.slice(2);
  const keyless = args.at(-1) === "--keyless";
  const service = parseServiceArg(keyless ? args.slice(0, -1) : args);
  if (keyless && service !== "lumenloop") throw new Error("--keyless requires --service lumenloop");
  if (service === "lumenloop") {
    const result = await refreshLumenloop({ keyless });
    console.log(`done: lumenloop ${result.toolCount} tools (${result.publicToolCount} public, ${result.stubToolCount} stubs) + ${result.skillCount} skills + openapi (${result.openapiOperationCount} ops)`);
  } else if (service === "stellar-light") {
    const result = await refreshStellarLight();
    console.log(`done: stellar-light ${result.operationCount} ops`);
  } else if (service === "stellar-docs") {
    const result = await refreshStellarDocs();
    console.log(`done: stellar-docs Mintlify contract + ${result.pageTitleCount} page titles from ${result.indexFileCount} llms.txt files`);
  } else if (service === "stellar-org") {
    await refreshStellarOrg();
    console.log("done: stellar-org site search and page contract");
  } else {
    const [lumenloop, stellarLight, stellarDocs] = await Promise.all([
      refreshLumenloop(),
      refreshStellarLight(),
      refreshStellarDocs(),
      refreshStellarOrg(),
    ]);
    console.log(
      `done: lumenloop ${lumenloop.toolCount} tools (${lumenloop.publicToolCount} public, ${lumenloop.stubToolCount} stubs) + ${lumenloop.skillCount} skills + openapi (${lumenloop.openapiOperationCount} ops); ` +
        `stellar-light ${stellarLight.operationCount} ops; stellar-docs Mintlify contract + ${stellarDocs.pageTitleCount} page titles; stellar-org site contract`,
    );
  }
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`refresh-inventory failed: ${redactErrorMessage(err.message)}`);
    process.exit(1);
  });
}
