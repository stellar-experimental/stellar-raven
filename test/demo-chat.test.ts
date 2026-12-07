import { APICallError } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";

const { createWorkersAiStub, modelStub, buildDemoToolsStub } = vi.hoisted(() => ({
  createWorkersAiStub: vi.fn(),
  modelStub: vi.fn(),
  buildDemoToolsStub: vi.fn()
}));

vi.mock("workers-ai-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("workers-ai-provider")>()),
  createWorkersAI: createWorkersAiStub
}));
vi.mock("../src/demo/tools.ts", async () => {
  const { tool } = await import("ai");
  const { z } = await import("zod");
  return {
    buildDemoTools: buildDemoToolsStub.mockImplementation(({ emit }: { emit: (frame: unknown) => void }) => ({
      tools: {
        test: tool({
          inputSchema: z.object({}),
          execute: async () => {
            emit({ type: "tool-start", id: "test-call", tool: "search", input: { query: "test" } });
            emit({ type: "tool-result", id: "test-call", tool: "search", ok: true, output: {} });
            return "test result";
          }
        })
      }
    }))
  };
});

import { handleDemoChat } from "../src/demo/chat";
import * as modelConfig from "../src/demo/model-config";
import type { DemoModelConfig } from "../src/demo/model-config";
import type { DemoToolBudget } from "../src/demo/budget";
import { DEMO_SYSTEM_PROMPT } from "../src/demo/prompt";
import { openai as openaiChat } from "workers-ai-provider/openai";

const finish = (finishReason = "stop") => ({
  type: "finish",
  finishReason: { unified: finishReason, raw: finishReason },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 0, text: 0, reasoning: 0 }
  }
});

function textAnswer(text: string): unknown[] {
  return [
    { type: "text-start", id: "text-1" },
    { type: "text-delta", id: "text-1", delta: text },
    { type: "text-end", id: "text-1" },
    finish()
  ];
}

function modelFor(parts: unknown[] | unknown[][]): MockLanguageModelV4 {
  const steps = Array.isArray(parts[0]) ? parts as unknown[][] : [parts as unknown[]];
  return new MockLanguageModelV4({
    doStream: steps.map((step) => ({ stream: convertArrayToReadableStream(step) })) as never
  });
}

const providerError = (message: string, statusCode: number) => new APICallError({
  message,
  url: "https://api.openai.com/v1/responses",
  requestBodyValues: {},
  statusCode
});

function testEnv(modelOverride?: string): Env {
  return {
    AI: {},
    DEV_ALLOW_UNAUTHENTICATED: "true",
    MCP_SERVER_SECRET: "test-only",
    DEMO_MODEL_OVERRIDE: modelOverride,
    OAUTH_KV: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined)
    }
  } as unknown as Env;
}

async function chatRequest(
  content: string | Array<{ role: "user" | "assistant"; content: string }>,
  modelOverride?: string,
  evalBudget?: string,
  envOverrides: Partial<Env> = {}
) {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    }
  } as unknown as ExecutionContext;
  const response = await handleDemoChat(
    new Request("http://localhost/demo/chat", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost",
        ...(evalBudget === undefined ? {} : { "x-raven-eval-max-budget-usd": evalBudget }) },
      body: JSON.stringify({ messages: typeof content === "string" ? [{ role: "user", content }] : content })
    }),
    { ...testEnv(modelOverride), ...envOverrides },
    ctx
  );
  return { response, pending };
}

async function runChat(streams: unknown[][], modelOverride?: string, oneModel = false, content = "hello") {
  const models: MockLanguageModelV4[] = [];
  if (oneModel) {
    const model = modelFor(streams);
    models.push(model);
    modelStub.mockReturnValueOnce(model);
  } else {
    for (const parts of streams) {
      const model = modelFor(parts);
      models.push(model);
      modelStub.mockReturnValueOnce(model);
    }
  }
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const { response, pending } = await chatRequest(content, modelOverride);
  const body = await response.text();
  await Promise.all(pending);
  const event = log.mock.calls
    .map(([line]) => JSON.parse(String(line)) as Record<string, unknown>)
    .find((item) => item.evt === "demo-chat");
  expect(event).toBeDefined();
  return { event: event!, frames: sseFrames(body), models };
}

function sseFrames(body: string): Record<string, unknown>[] {
  return body
    .split("\n\n")
    .flatMap((event) => event.split("\n").filter((line) => line.startsWith("data:")))
    .map((line) => JSON.parse(line.slice(5)) as Record<string, unknown>);
}

afterEach(() => {
  createWorkersAiStub.mockClear();
  modelStub.mockReset();
  buildDemoToolsStub.mockClear();
  vi.restoreAllMocks();
});

createWorkersAiStub.mockImplementation(() => modelStub);

describe("demo chat provider failures", () => {
  it("rejects an oversized chunked body without Content-Length with 413 without blocking on deferred cancel", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const kvPut = vi.fn();
    const kv = { get: vi.fn(async () => null), put: kvPut };
    const env = {
      AI: { run: vi.fn() },
      OAUTH_KV: kv,
      DEV_ALLOW_UNAUTHENTICATED: "true",
      MCP_SERVER_SECRET: "test-secret"
    } as unknown as Env;
    const chunk = new TextEncoder().encode("a".repeat(64 * 1024));
    let pulled = 0;
    let cancelCalled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled <= 10) controller.enqueue(chunk);
        else controller.close();
      },
      cancel() {
        cancelCalled = true;
        // Intentionally never settles: 413 must not block waiting on cancel().
        return new Promise<void>(() => {});
      }
    });
    const request = new Request("http://localhost/playground/chat", {
      method: "POST",
      headers: { origin: "http://localhost", "content-type": "application/json", "content-length": "100" },
      body: stream,
      duplex: "half"
    } as RequestInit);
    const response = await handleDemoChat(request, env, {
      waitUntil: () => undefined
    } as unknown as ExecutionContext);

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: "payload_too_large" });
    expect(cancelCalled).toBe(true);
    expect(pulled).toBeLessThan(10);
    expect(kvPut).not.toHaveBeenCalled();
    expect(modelStub).not.toHaveBeenCalled();
  });

  it("enforces the byte cap on multibyte UTF-8 bodies and decodes split UTF-8 codepoints across chunks", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const kvPut = vi.fn();
    const env = {
      AI: { run: vi.fn() },
      OAUTH_KV: { get: vi.fn(async () => null), put: kvPut },
      DEV_ALLOW_UNAUTHENTICATED: "true",
      MCP_SERVER_SECRET: "test-secret"
    } as unknown as Env;

    // 100k "🚀" emojis = 200,000 JS UTF-16 chars (< 393,216) but 400,000 UTF-8 bytes (> 393,216).
    const utf8Over = new TextEncoder().encode(`{"messages":[{"role":"assistant","content":"${"🚀".repeat(100_000)}"}]}`);
    expect(utf8Over.byteLength).toBeGreaterThan(384 * 1024);
    const overRes = await handleDemoChat(
      new Request("http://localhost/playground/chat", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: utf8Over
      }),
      env,
      { waitUntil: () => undefined } as unknown as ExecutionContext
    );
    expect(overRes.status).toBe(413);
    expect(kvPut).not.toHaveBeenCalled();

    // Split a 4-byte UTF-8 emoji ("🚀") mid-sequence across two stream chunks.
    const validBytes = new TextEncoder().encode(JSON.stringify({ messages: [{ role: "user", content: "hi 🚀 ok" }] }));
    const emojiStart = validBytes.indexOf(0xf0);
    expect(emojiStart).toBeGreaterThan(0);
    const splitStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(validBytes.subarray(0, emojiStart + 2));
        controller.enqueue(validBytes.subarray(emojiStart + 2));
        controller.close();
      }
    });
    const requests: Array<{ prompt: unknown }> = [];
    modelStub.mockReturnValueOnce({
      specificationVersion: "v3",
      provider: "test",
      modelId: "test",
      supportedUrls: {},
      doGenerate: async () => { throw new Error("unused"); },
      doStream: async (req: { prompt: unknown }) => {
        requests.push(req);
        return { stream: new ReadableStream({ start(c) { c.enqueue(finish()); c.close(); } }) };
      }
    });
    const pending: Promise<unknown>[] = [];
    const splitRes = await handleDemoChat(
      new Request("http://localhost/playground/chat", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: splitStream,
        duplex: "half"
      } as RequestInit),
      env,
      { waitUntil: (p: Promise<unknown>) => pending.push(p) } as unknown as ExecutionContext
    );
    expect(splitRes.status).toBe(200);
    await splitRes.text();
    await Promise.all(pending);
    expect(JSON.stringify(requests[0]?.prompt)).toContain("hi 🚀 ok");
  });

  it("rejects an invalid evaluation cap before model execution", async () => {
    for (const cap of ["0", "-1", "NaN", "Infinity", "1e3"]) {
      const { response } = await chatRequest("hello", undefined, cap);
      expect(response.status).toBe(400);
    }
    expect(modelStub).not.toHaveBeenCalled();
  });

  it("emits a missing-cost receipt after the terminal frame when no binding cost exists", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    modelStub.mockReturnValueOnce(modelFor(textAnswer("answer")));
    const { response, pending } = await chatRequest("hello", "openai/gpt-5.6-terra", "1");
    const frames = sseFrames(await response.text());
    await Promise.all(pending);
    expect(frames.at(-2)).toEqual({ type: "done", reason: "stop" });
    expect(frames.at(-1)).toMatchObject({ type: "eval-cost", costUsd: null, calls: 0 });
  });
  it("keeps provider telemetry when a fallback finishes stop without text", async () => {
    const { event: finalEvent } = await runChat([
      [{ type: "error", error: providerError("provider unavailable", 503) }],
      [finish()]
    ]);
    expect(finalEvent).toMatchObject({
      attemptedModels: ["openai/gpt-6.1-terra", "anthropic/claude-haiku-5.5"],
      finishReason: "stop",
      stopReasonClass: "missing-final-text",
      hadFinalText: false,
      providerErrorStatus: 503,
      providerErrorAttempt: 1,
      providerErrorTerminal: true
    });
  });

  it.each([
    {
      name: "keeps the latest telemetry after two failed attempts",
      streams: () => [
        [{ type: "error", error: providerError("first unavailable", 503) }],
        [{ type: "error", error: providerError("latest rate limit", 429) }]
      ],
      expected: {
        attemptedModels: ["openai/gpt-6.1-terra", "anthropic/claude-haiku-5.5"],
        providerErrorStatus: 429,
        providerErrorAttempt: 2,
        providerErrorModel: "anthropic/claude-haiku-5.5",
        providerErrorTerminal: true
      },
      modelOverride: undefined
    },
    {
      name: "clears stale provider fields after successful final text",
      streams: () => [
        [{ type: "error", error: providerError("first unavailable", 503) }],
        textAnswer("grounded answer")
      ],
      expected: {
        finishReason: "stop",
        stopReasonClass: "complete",
        hadFinalText: true
      },
      providerFieldsAbsent: true,
      modelOverride: undefined
    },
  ])("$name", async ({ streams, modelOverride, expected, providerFieldsAbsent }) => {
    const { event: finalEvent } = await runChat(streams(), modelOverride);
    expect(finalEvent).toMatchObject(expected);
    if (providerFieldsAbsent) {
      expect(Object.keys(finalEvent).filter((key) => key.startsWith("providerError"))).toEqual([]);
    }
  });

  it("marks provider telemetry non-terminal when the client aborts a real model stream", async () => {
    let call = 0;
    const model = new MockLanguageModelV4({
      doStream: (options) => {
        call += 1;
        if (call === 1) {
          // A tool round starts the second stream. The test aborts that stream
          // after its provider-error frame arrives.
          return {
            stream: convertArrayToReadableStream([
            { type: "tool-call", toolCallId: "call-1", toolName: "test", input: "{}" },
            finish("tool-calls")
            ])
          } as never;
        }
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({
                type: "error",
                error: providerError("provider interrupted", 502)
              });
              options.abortSignal?.addEventListener("abort", () => controller.close(), { once: true });
            }
          })
        } as never;
      }
    });
    modelStub.mockReturnValueOnce(model);
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { response, pending } = await chatRequest("hello", "openai/gpt-5.4");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("expected an SSE response body");
    const decoder = new TextDecoder();
    let sawProviderError = false;
    while (!sawProviderError) {
      const part = await reader.read();
      if (part.done) break;
      sawProviderError = decoder.decode(part.value, { stream: true }).includes("provider interrupted");
    }

    expect(sawProviderError).toBe(true);
    await reader.cancel();
    await Promise.all(pending);

    const event = log.mock.calls
      .map(([line]) => JSON.parse(String(line)) as Record<string, unknown>)
      .find((item) => item.evt === "demo-chat");
    expect(event).toMatchObject({
      finishReason: "abort",
      stopReasonClass: "aborted",
      providerErrorStatus: 502,
      providerErrorTerminal: false
    });
  });
});

describe("demo chat user-message limit", () => {
  it.each([7999, 8000])("accepts %i-character messages without truncation", async (length) => {
    const content = "x".repeat(length);
    const { frames, models } = await runChat(
      [textAnswer("grounded answer")],
      "openai/gpt-5.6-terra",
      false,
      content
    );

    expect(modelStub).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(models[0]?.doStreamCalls[0]?.prompt)).toContain(content);
    expect(frames.at(-1)).toEqual({ type: "done", reason: "stop" });
  });

  it("rejects a bypassed 8001-character user message", async () => {
    const { response, pending } = await chatRequest("x".repeat(8001), "openai/gpt-5.6-terra");
    await Promise.all(pending);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "message_too_long",
      hint: "Each user message must contain at most 8000 characters."
    });
    expect(modelStub).not.toHaveBeenCalled();
  });
});

describe("demo chat terminal frame", () => {
  // streamText emits `finish` with reason `other` when a model stream ends
  // without its own finish chunk. The client must receive `incomplete`.
  it("emits done when the last model's stream ends without finish", async () => {
    const { event, frames } = await runChat(
      [[
        { type: "text-start", id: "text-1" },
        { type: "text-delta", id: "text-1", delta: "answer with no finish part" },
        { type: "text-end", id: "text-1" }
      ]],
      "openai/gpt-5.6-terra"
    );
    expect(frames.at(-1)).toEqual({ type: "done", reason: "incomplete" });
    expect(frames.filter((f) => f.type === "done" || f.type === "error")).toHaveLength(1);
    expect(event).toMatchObject({ finishReason: "other" });
  });

  // ai@7 treats `error` as terminal for the step but still emits `finish` from
  // its flush, so this ordering is what the real SDK produces on an errored
  // turn — not a synthetic case.
  it("keeps the provider error and drops the trailing done", async () => {
    const { frames } = await runChat(
      [[{ type: "error", error: providerError("provider exploded", 500) }, finish()]],
      "openai/gpt-5.6-terra"
    );
    expect(frames.filter((f) => f.type === "done" || f.type === "error")).toEqual([
      { type: "error", message: "provider exploded" }
    ]);
  });

  it("does not add a second terminal frame when the stream finishes normally", async () => {
    const { frames } = await runChat(
      [textAnswer("grounded answer")],
      "openai/gpt-5.6-terra"
    );
    expect(frames.filter((f) => f.type === "done" || f.type === "error")).toEqual([
      { type: "done", reason: "stop" }
    ]);
  });

  it("runs a model-stub tool call through the real AI tool loop", async () => {
    const { frames, models } = await runChat(
      [
        [{ type: "tool-call", toolCallId: "call-1", toolName: "test", input: "{}" }, finish("tool-calls")],
        textAnswer("grounded answer")
      ],
      "openai/gpt-5.6-terra",
      true
    );

    expect(modelStub).toHaveBeenCalledTimes(1);
    expect(models[0]?.doStreamCalls).toHaveLength(2);
    expect(frames).toContainEqual({ type: "token", text: "grounded answer" });
    expect(frames.at(-1)).toEqual({ type: "done", reason: "stop" });
  });
});

describe("demo chat per-model configuration", () => {
  const history = [
    { role: "user", content: "earlier question" },
    { role: "assistant", content: "earlier answer" },
    { role: "user", content: "follow-up question" }
  ] satisfies Array<{ role: "user" | "assistant"; content: string }>;

  async function captureAttemptRequests(
    configs: readonly DemoModelConfig[] | undefined,
    modelOverride?: string,
    envOverrides: Partial<Env> = {}
  ) {
    createWorkersAiStub.mockClear();
    modelStub.mockReset();
    const configSpy = configs ? vi.spyOn(modelConfig, "demoModelsFromOverride").mockReturnValue(configs) : undefined;
    const models = (configs ?? modelConfig.demoModelsFromOverride(modelOverride)).map((_, index, all) => {
      const model = modelFor(index === all.length - 1
        ? textAnswer("answer")
        : [{ type: "error", error: providerError("unavailable", 503) }]);
      modelStub.mockReturnValueOnce(model);
      return model;
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    log.mockClear();
    const { response, pending } = await chatRequest(history, modelOverride, undefined, envOverrides);
    const frames = sseFrames(await response.text());
    await Promise.all(pending);
    const plugins = createWorkersAiStub.mock.calls[0]?.[0].providers as Array<{ wireFormat: string }>;
    const requests = models.map((model, index) => {
      const [slug, settings] = modelStub.mock.calls[index]!;
      const call = model.doStreamCalls[0]!;
      // Compare the model-boundary inputs from real streamText, including its
      // system/user/assistant prompt conversion, rather than helper outputs.
      return {
        slug, settings,
        plugin: plugins.find((plugin) => plugin.wireFormat === (slug.startsWith("anthropic/") ? "anthropic" : "openai")),
        prompt: call.prompt,
        providerOptions: call.providerOptions,
        temperature: call.temperature,
        maxOutputTokens: call.maxOutputTokens
      };
    });
    const events = log.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    configSpy?.mockRestore();
    return { requests, events, frames };
  }

  it.each([
    ["openai/gpt-6.1-sol", "low", "anthropic/claude-haiku-5.5", "none"],
    ["anthropic/claude-sonnet-5.5", "none", "openai/gpt-6-astra", "low"],
    ["openai/gpt-6.1-sol", "low", "openai/gpt-5.6-luna", "none"],
    ["openai/gpt-5.6-luna", "none", "openai/gpt-6.1-sol", "low"]
  ] as const)("preserves single-model request inputs for %s/%s then %s/%s", async (primary, primaryEffort, fallback, fallbackEffort) => {
    const pair = await captureAttemptRequests([
      { model: primary, role: "primary", reasoningEffort: primaryEffort },
      { model: fallback, role: "fallback", reasoningEffort: fallbackEffort }
    ]);
    const first = await captureAttemptRequests(undefined, primary, { DEMO_REASONING_EFFORT_OVERRIDE: primaryEffort });
    const second = await captureAttemptRequests(undefined, fallback, { DEMO_REASONING_EFFORT_OVERRIDE: fallbackEffort });
    expect(pair.requests).toEqual([first.requests[0], second.requests[0]]);
    for (const request of pair.requests) {
      expect(request.prompt[0]).toMatchObject({ role: "system", content: DEMO_SYSTEM_PROMPT });
      if (request.slug.startsWith("openai/")) {
        expect(request.plugin).toBe(modelConfig.openAiResponses);
        expect(request.providerOptions).toEqual({ openai: {
          reasoningEffort: request.slug === primary ? primaryEffort : fallbackEffort, store: false
        } });
      } else {
        expect(request.plugin?.wireFormat).toBe("anthropic");
        expect(request.providerOptions).toEqual({ anthropic: { thinking: { type: "adaptive" }, effort: "low" } });
      }
    }
    expect(pair.events.find((event) => event.evt === "demo-chat-start")).toMatchObject({
      model: primary, openAiApiMode: "responses", reasoningEffort: primaryEffort, reasoningEffortSource: "model"
    });
    expect(pair.events.find((event) => event.evt === "demo-chat")).toMatchObject({
      model: fallback, reasoningEffort: fallbackEffort, reasoningEffortSource: "model",
      ...(fallback.startsWith("openai/") ? { openAiReasoningEffortSent: fallbackEffort } : {})
    });
  });

  it.each(["none", "low"] as const)("gives explicit %s priority over each model's effort", async (effort) => {
    const { requests, events } = await captureAttemptRequests([
      { model: "openai/gpt-6.1-sol", role: "primary", reasoningEffort: "low" },
      { model: "openai/gpt-5.6-luna", role: "fallback", reasoningEffort: "none" }
    ], undefined, { DEMO_REASONING_EFFORT_OVERRIDE: effort });
    expect(requests.map((request) => request.providerOptions)).toEqual([
      { openai: { reasoningEffort: effort, store: false } },
      { openai: { reasoningEffort: effort, store: false } }
    ]);
    for (const event of events.filter((event) => event.evt === "demo-chat-start" || event.evt === "demo-chat")) {
      expect(event).toMatchObject({ reasoningEffort: effort, reasoningEffortSource: "override" });
    }
  });

  it("preserves each measured request in the shipped mixed tuple and honors explicit chat effort", async () => {
    const defaults = await captureAttemptRequests(undefined);
    expect(defaults.requests.map((request) => request.slug)).toEqual(["openai/gpt-6.1-terra", "anthropic/claude-haiku-5.5"]);
    expect(defaults.requests.map((request) => request.providerOptions)).toEqual([
      { openai: { reasoningEffort: "none", store: false } },
      { anthropic: { thinking: { type: "adaptive" }, effort: "low" } }
    ]);
    for (const event of defaults.events.filter((event) => event.evt === "demo-chat-start" || event.evt === "demo-chat")) {
      expect(event).toMatchObject({ reasoningEffort: "none", reasoningEffortSource: "default" });
    }
    const measuredPrimary = await captureAttemptRequests(undefined, "openai/gpt-6.1-terra", { DEMO_REASONING_EFFORT_OVERRIDE: "none" });
    const measuredFallback = await captureAttemptRequests(undefined, "anthropic/claude-haiku-5.5", { DEMO_REASONING_EFFORT_OVERRIDE: "none" });
    expect(defaults.requests).toEqual([measuredPrimary.requests[0], measuredFallback.requests[0]]);
    expect(defaults.requests[0]?.plugin).toBe(modelConfig.openAiResponses);
    const chat = await captureAttemptRequests(undefined, "openai/gpt-6.1-terra", { DEMO_OPENAI_API_MODE: "chat" });
    expect(chat.requests[0]?.plugin).toBe(openaiChat);
    expect(chat.requests[0]?.providerOptions).toEqual({ openai: { store: false } });
    const explicit = await captureAttemptRequests(undefined, "openai/gpt-6.1-terra", {
      DEMO_OPENAI_API_MODE: "chat", DEMO_REASONING_EFFORT_OVERRIDE: "low"
    });
    expect(explicit.requests[0]?.providerOptions).toEqual({ openai: { reasoningEffort: "low", store: false } });
  });

  it("falls back with original history and the same budget exactly once", async () => {
    const budgets: DemoToolBudget[] = [];
    const build = buildDemoToolsStub.getMockImplementation()!;
    buildDemoToolsStub.mockImplementationOnce((args) => {
      budgets.push(args.budget);
      // Seed consumed allowance before a provider failure with no useful
      // output; real emitted tool activity must suppress fallback (next test).
      args.budget.searchCalls = 2;
      args.budget.executeCalls = 1;
      args.budget.recoveryAdviceDelivered = true;
      return build(args);
    }).mockImplementationOnce((args) => {
      budgets.push(args.budget);
      expect(args.budget).toMatchObject({ searchCalls: 2, executeCalls: 1, recoveryAdviceDelivered: true });
      return build(args);
    });
    const { requests, events, frames } = await captureAttemptRequests([
      { model: "openai/gpt-6.1-sol", role: "primary", reasoningEffort: "low" },
      { model: "anthropic/claude-haiku-5.5", role: "fallback", reasoningEffort: "none" }
    ]);
    expect(budgets).toHaveLength(2);
    expect(budgets[1]).toBe(budgets[0]);
    expect(requests[1]?.prompt).toEqual(requests[0]?.prompt);
    expect(requests[1]?.prompt).toHaveLength(history.length + 1);
    expect(events.filter((event) => event.evt === "demo-model-fallback")).toEqual([
      expect.objectContaining({ fromModel: "openai/gpt-6.1-sol", toModel: "anthropic/claude-haiku-5.5", reason: "provider-error" })
    ]);
    expect(events.find((event) => event.evt === "demo-chat")).toMatchObject({
      searchCalls: 2, executeCalls: 1
    });
    expect(frames.filter((frame) => frame.type === "token")).toEqual([{ type: "token", text: "answer" }]);
  });

  it.each(["text", "tool"])("does not fallback after useful %s output", async (kind) => {
    const streams = kind === "tool" ? [
      [{ type: "tool-call", toolCallId: "call-1", toolName: "test", input: "{}" }, finish("tool-calls")],
      [{ type: "error", error: providerError("unavailable", 503) }]
    ] : [[
      { type: "text-start", id: "text-1" }, { type: "text-delta", id: "text-1", delta: "partial answer" },
      { type: "error", error: providerError("unavailable", 503) }
    ]];
    const { event } = await runChat(streams, "openai/gpt-6.1-sol,anthropic/claude-haiku-5.5", true);
    expect(modelStub).toHaveBeenCalledTimes(1);
    expect(event.attemptedModels).toEqual(["openai/gpt-6.1-sol"]);
  });
});
