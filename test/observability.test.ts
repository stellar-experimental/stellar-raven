/** Unit tests for src/observability.ts (`logEvent` shape, error swallowing, content-free search events). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { hashPrefix, logEvent } from "../src/observability.ts";
import { searchEventFields } from "../src/observability-search.ts";
import {
  authSubjectFromProps,
  buildMcpRequestObservability,
  normalizeRayId,
  telemetryClientHash
} from "../src/observability-request.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("logEvent", () => {
  it("emits ONE JSON line with evt first, then flat fields", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logEvent("op", { id: "lumenloop.projects_search", ms: 12, outcome: "ok" });
    expect(spy).toHaveBeenCalledTimes(1);
    const line = spy.mock.calls[0]![0] as string;
    expect(typeof line).toBe("string");
    const parsed = JSON.parse(line);
    expect(parsed).toEqual({
      evt: "op",
      id: "lumenloop.projects_search",
      ms: 12,
      outcome: "ok"
    });
  });

  it.each([
    ["search", { source: "tool", queryChars: 11, top: ["a"], responseChars: 20 }],
    ["execute", { ok: true, codeChars: 9, operationSummary: { total: 2 }, sourceBasis: null }],
    ["op", { id: "a", attempts: 2, finalStatus: "200", wordsOnly: true }],
    ["mcp_request", { accessMode: "api-key", apiKeyName: "unit", requestId: "a", status: 200 }],
    ["demo-chat", { attemptedModels: ["a"], providerErrorTerminal: false, finalTextChars: 3 }],
    ["execute_logs_shaped", { clipped: 1, dropped: 0, totalLines: 2 }],
    ["execute_detail_logs_capped", { cap: 40, emitted: 40, omitted: 1525 }]
  ] as const)("keeps %s metadata and drops extra fields before logging", (evt, metadata) => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logEvent(evt, {
      ...metadata, evt: "replacement", preview: "private", query: "private", code: "private", answer: "private",
      authorization: "private", token: "private", secret: "private"
    });
    expect(JSON.parse(spy.mock.calls[0]![0])).toEqual({ evt, ...metadata });
  });

  it.each(["execute", "new_event", "constructor"])("removes sensitive keys from nested %s fields", (evt) => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const sensitive = Object.fromEntries([
      "query", "code", "answer", "payload", "secret", "token", "Authorization", "cookie", "headers",
      "body", "prompt", "apiKey", "accessToken", "refreshToken", "password"
    ].map(key => [key, "private"]));
    logEvent(evt, { ...sensitive, sourceBasis: { ...sensitive, calls: [{ ...sensitive, attempts: 1 }] } });
    expect(JSON.parse(spy.mock.calls[0]![0])).toEqual({ evt, sourceBasis: { calls: [{ attempts: 1 }] } });
  });

  it("never throws when a field is non-serializable (telemetry must not break the request path)", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => logEvent("weird", circular)).not.toThrow();
    expect(spy).not.toHaveBeenCalled();
  });

  it("swallows a console.log that itself throws", () => {
    vi.spyOn(console, "log").mockImplementation(() => {
      throw new Error("sink is down");
    });
    expect(() => logEvent("op", { id: "x" })).not.toThrow();
  });
});

describe("searchEventFields", () => {
  it("keeps only content-free query and page-shape counts", () => {
    const query = "sensitive search ".repeat(30);
    const fields = searchEventFields({
      query,
      requestedLimit: 5,
      page: {
        hits: [
          { id: "a", service: "scout", kind: "operation", score: 10, tier: "gated", description: "a" },
          { id: "b", service: "skills", kind: "skill", score: 5, tier: "backfill", description: "b" }
        ],
        total: 7,
        truncated: true,
        effectiveLimit: 5,
        widerCandidates: [],
        confidence: {
          hitCount: 2,
          topScoreGap: 5,
          topScoreTiers: { first: "gated", second: "backfill" }
        },
        recoveryMetadata: { serviceFilterExcludedSkills: [] }
      },
      summary: {
        hits: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }],
        total: 7,
        truncated: true,
        recovery: [
          { id: "recovery-a" },
          { id: "recovery-b" },
          { id: "recovery-c" },
          { id: "recovery-d" }
        ],
        widerCandidates: [
          { id: "wider-a" },
          { id: "wider-b" },
          { id: "wider-c" },
          { id: "wider-d" }
        ]
      }
    });

    expect(fields).toEqual({
      queryChars: query.length,
      requestedLimit: 5,
      effectiveLimit: 5,
      omittedCount: 5,
      gatedHits: 1,
      backfillHits: 1,
      hits: 4,
      total: 7,
      truncated: true,
      top: ["a", "b", "c"],
      recovery: 4,
      recoveryTop: ["recovery-a", "recovery-b", "recovery-c"],
      widerCandidates: 4,
      widerCandidateTop: ["wider-a", "wider-b", "wider-c"]
    });
    expect(JSON.stringify(fields)).not.toContain(query);
    expect(fields).not.toHaveProperty("query");
    expect(fields).not.toHaveProperty("queryPreview");
    expect(fields).not.toHaveProperty("queryHash");
  });

  it("represents a validation/refusal path without pretending a clamp or page ran", () => {
    const query = "docs search";
    const fields = searchEventFields({
      query,
      requestedLimit: null,
      page: null,
      summary: null
    });
    expect(fields).toMatchObject({
      requestedLimit: null,
      effectiveLimit: null,
      omittedCount: 0,
      gatedHits: 0,
      backfillHits: 0
    });
    expect(fields).not.toHaveProperty("hits");
    expect(fields).not.toHaveProperty("top");
  });
});

describe("MCP request observability", () => {
  it("normalizes Cloudflare Ray ids without guessing when absent", () => {
    expect(normalizeRayId("abc123-ATL")).toBe("abc123");
    expect(normalizeRayId("abc123")).toBe("abc123");
    expect(normalizeRayId(null)).toBeNull();
    expect(normalizeRayId("  ")).toBeNull();
  });

  it("reads only a non-empty string subject from auth props", () => {
    expect(authSubjectFromProps({ subject: "subject-a" })).toBe("subject-a");
    expect(authSubjectFromProps({ subject: "" })).toBeUndefined();
    expect(authSubjectFromProps({ subject: 7 })).toBeUndefined();
    expect(authSubjectFromProps(null)).toBeUndefined();
  });

  it("keeps subject hashes join-compatible with artifacts/playground and keys client hashes", async () => {
    const subject = "a".repeat(64);
    const serverSecret = "unit-test-secret";
    const request = await buildMcpRequestObservability({
      accessMode: "oauth",
      props: { subject, clientId: "https://client.example/metadata.json" },
      rayId: "abc123-ATL",
      serverSecret
    });

    expect(request).toEqual({
      accessMode: "oauth",
      subjectHash: await hashPrefix(subject),
      clientHash: await telemetryClientHash("https://client.example/metadata.json", serverSecret),
      rayId: "abc123"
    });
    expect(request.subjectHash).toMatch(/^[a-f0-9]{16}$/);
    expect(request.clientHash).toMatch(/^[a-f0-9]{16}$/);
    expect(JSON.stringify(request)).not.toContain(subject);
    expect(JSON.stringify(request)).not.toContain(serverSecret);
  });

  it("domain-separates client hashes and represents old grants honestly", async () => {
    const secret = "unit-test-secret";
    expect(await telemetryClientHash("client-a", secret)).not.toBe(
      await telemetryClientHash("client-b", secret)
    );
    expect(await telemetryClientHash("client-a", secret)).not.toBe(
      await telemetryClientHash("raven:mcp-client:v1:client-a", secret)
    );
    await expect(
      buildMcpRequestObservability({
        accessMode: "oauth",
        props: { subject: "old-grant-subject", scopes: ["mcp"] },
        serverSecret: secret
      })
    ).resolves.toMatchObject({ subjectHash: expect.any(String), clientHash: null });
  });
});
