import { env } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import { createExecuteRunner } from "../../src/executor/run";
import { SOURCE_BASIS_MANIFEST_MAX_CHARS } from "../../src/policy/source-basis";

const run = createExecuteRunner(env as unknown as Env, { modelBoundaryMaxTokens: 1000 });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("does not append a failure footer for a compact soft-empty result", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "unknown project" }, { status: 404 }));
  const outcome = await run(`async () => {
    const r = await scout.getHackathon({ slug: "unknown" });
    return { ok: r.ok, kind: r.error.kind };
  }`);
  if (!outcome.ok) throw new Error(outcome.error);
  expect(outcome.result).toBe('{"ok":false,"kind":"soft-empty"}');
  expect(outcome.truncated).toBe(false);
  expect(outcome.sourceBasis).toBeUndefined();
});

const cases = [
  { name: "one source", args: { sources: "cap" }, reason: undefined, ok: true, wire: "cap" },
  { name: "several sources", args: { sources: "cap,sep,dev-docs" }, reason: undefined, ok: true, wire: "cap,sep,dev-docs" },
  { name: "whitespace and empty parts", args: { sources: " , cap , , sep, " }, reason: undefined, ok: true, wire: "cap,sep" },
  { name: "unknown source", args: { sources: "cap,unknown" }, reason: "invalid-args: sources", ok: false },
  { name: "existing source alias", args: { source: "cap, sep" }, reason: undefined, ok: true, wire: "cap,sep" }
] as const;

it.each(cases)("executes the documented comma form: $name", async ({ args, reason, ok, ...testCase }) => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if ("wire" in testCase) expect(url.searchParams.get("sources")).toBe(testCase.wire);
    expect(url.searchParams.has("source")).toBe(false);
    return Response.json({ results: [{ id: "cap-1" }] });
  });
  vi.stubGlobal("fetch", fetchMock);
  const outcome = await run(`async () => {
    const r = await scout.searchResearch(${JSON.stringify({ q: "base reserve", ...args })});
    return { ok: r.ok, pad: "x".repeat(6000) };
  }`);
  if (!outcome.ok) throw new Error(outcome.error);
  expect(outcome.result).toContain(`"ok":${ok}`);
  expect(fetchMock).toHaveBeenCalledTimes(ok ? 1 : 0);
  expect(outcome.sourceBasis?.calls[0]?.reason).toBe(reason);
  expect(outcome.result.split("\n").find((line) => line.startsWith("calls:"))).toBe(
    ok
      ? "calls: scout.searchResearch=ok/0ms [caveat: unverified-match] (totals ok=1 (1 with caveat) error=0 soft-empty=0)"
      : `calls: scout.searchResearch=error/0ms [${reason}] (totals ok=0 error=1 soft-empty=0)`
  );
});

it("keeps a rejection reason after truncation drops its branch", async () => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  const outcome = await run(`async () => {
    const rejected = await scout.searchResearch({ q: "base reserve", sources: ["unknown"] });
    return { pad: "x".repeat(6000), rejected };
  }`);
  if (!outcome.ok) throw new Error(outcome.error);
  expect(outcome.truncated).toBe(true);
  expect(outcome.result.slice(0, 4000)).not.toContain('"rejected"');
  expect(outcome.result.split("\n").find((line) => line.startsWith("calls:"))).toBe(
    "calls: scout.searchResearch=error/0ms [invalid-args: sources] (totals ok=0 error=1 soft-empty=0)"
  );
});

it.each([
  { name: "filtered HTTP failure", timeout: false, pad: true, reason: "http-404" },
  { name: "filtered timeout", timeout: true, pad: true, reason: "timeout" },
  { name: "compact filtered HTTP failure", timeout: false, pad: false, reason: "http-404" }
])("keeps the reason for $name", async ({ timeout, pad, reason }) => {
  vi.spyOn(Date, "now").mockReturnValue(1000);
  vi.stubGlobal("fetch", async () => {
    if (timeout) throw new DOMException("timeout https://example.test/?key=smoke-test-lumenloop-key", "TimeoutError");
    return Response.json({ error: "private upstream body https://example.test/?key=smoke-test-lumenloop-key" }, { status: 404 });
  });
  const outcome = await run(`async () => {
    const docs = [];
    const d = await lumenloop.get_document({ collection: "articles", id: 123 });
    if (d.ok) docs.push(d.data);
    return { docs${pad ? ', pad: "x".repeat(6000)' : ""} };
  }`);
  if (!outcome.ok) throw new Error(outcome.error);
  expect(outcome.truncated).toBe(pad);
  expect(outcome.result).toContain('"docs":[]');
  expect(outcome.result.split("\n").find((line) => line.startsWith("calls:"))).toBe(
    `calls: lumenloop.get_document=error/0ms [${reason}] (totals ok=0 error=1 soft-empty=0)`
  );
  const marker = pad ? "--- SOURCE BASIS ---" : "--- SOURCE METADATA ---";
  expect(outcome.result).toContain(marker);
  expect(outcome.result).not.toContain("private upstream body");
  expect(outcome.result).not.toContain("example.test");
  expect(outcome.result).not.toContain("smoke-test-lumenloop-key");
  const block = outcome.result.slice(outcome.result.lastIndexOf(marker));
  expect(block.length).toBeLessThanOrEqual(SOURCE_BASIS_MANIFEST_MAX_CHARS);
});

it("normalizes canonical numeric strings and exact-origin or slash-less docs paths inside execute", async () => {
  const seenBodies: unknown[] = [];
  const opEvents: Record<string, unknown>[] = [];
  const origLog = console.log;
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    try {
      const parsed = JSON.parse(String(args[0]));
      if (parsed?.evt === "op") opEvents.push(parsed);
    } catch {
      // non-telemetry line
    }
    origLog(...args);
  });
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    seenBodies.push(body);
    if (new URL(url).hostname === "api.mintlify.com") {
      return Response.json({ path: "docs/build/smart-contracts", content: "# Smart Contracts\nBody" });
    }
    return Response.json({ success: true, data: { id: 12345, title: "Doc" } });
  });
  vi.stubGlobal("fetch", fetchMock);

  const outcome = await run(`async () => {
    const okNum = await lumenloop.get_document({ collection: "articles", id: "12345" });
    const badNum = await lumenloop.get_document({ collection: "articles", id: "05" });
    const okSlashless = await stellarDocs.get_doc_page({ path: "docs/build/smart-contracts" });
    const okOrigin = await stellarDocs.get_doc_page({ path: "https://developers.stellar.org/docs/build/smart-contracts" });
    const badOrigin = await stellarDocs.get_doc_page({ path: "https://evil.example/docs/build/smart-contracts" });
    return {
      okNum: okNum.ok,
      badNum: badNum.ok,
      okSlashless: okSlashless.ok,
      okOrigin: okOrigin.ok,
      badOrigin: badOrigin.ok
    };
  }`);
  if (!outcome.ok) throw new Error(outcome.error);
  expect(outcome.result).toContain('{"okNum":true,"badNum":false,"okSlashless":true,"okOrigin":true,"badOrigin":false}');
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(seenBodies).toEqual([
    { collection: "articles", id: 12345 },
    { path: "docs/build/smart-contracts" },
    { path: "docs/build/smart-contracts" }
  ]);
  expect(opEvents).toHaveLength(5);
  expect(opEvents[0]).toMatchObject({ id: "lumenloop.get_document", outcome: "ok" });
  expect(opEvents[0]).not.toHaveProperty("reason");
  expect(opEvents[1]).toMatchObject({ id: "lumenloop.get_document", outcome: "error", reason: "invalid-args: id" });
  expect(opEvents[2]).toMatchObject({ id: "stellarDocs.get_doc_page", outcome: "ok" });
  expect(opEvents[2]).not.toHaveProperty("reason");
  expect(opEvents[3]).toMatchObject({ id: "stellarDocs.get_doc_page", outcome: "ok" });
  expect(opEvents[3]).not.toHaveProperty("reason");
  expect(opEvents[4]).toMatchObject({ id: "stellarDocs.get_doc_page", outcome: "error", reason: "invalid-args: path" });
});
