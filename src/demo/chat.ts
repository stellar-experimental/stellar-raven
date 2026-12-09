/**
 * POST /playground/chat serves one stateless SSE turn.
 * Validate method, same-origin headers, authorization, and the bounded body
 * before consuming the best-effort KV allowance or starting a model turn.
 * The AI binding uses the configured gateway and the production tool contract.
 *
 * Client disconnect and the whole-turn timeout share one abort signal.
 * Tools emit their start/result frames; this module maps model stream parts.
 * The discriminated TextStreamPart union makes unsupported names type errors.
 * Tests use a model stub and require no provider network access.
 *
 * Worker-only: demo/tools.ts loads the Worker executor.
 * Assembled route coverage lives in test/smoke/server.test.ts.
 */
import { stepCountIs, streamText, type ToolSet } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createWorkersAI } from "workers-ai-provider";
import { openai as openaiChat } from "workers-ai-provider/openai";
import { google as googleGemini } from "workers-ai-provider/google";
import { allowDevUnauthenticated } from "../auth/gate.ts";
import { LOOPBACK_HOSTNAMES } from "../hosts.ts";
import { logEvent } from "../observability.ts";
import { createDetailLogBudget } from "../executor/providers.ts";
import { verifyDemoCookie } from "./auth.ts";
import { DEMO_CAPS, clampHistory, createDemoToolBudget, demoThrottle } from "./budget.ts";
import { encodeFrame, type DemoFrame } from "./frames.ts";
import {
  DEMO_GATEWAY_ID_FALLBACK,
  DEMO_MODEL_OVERRIDE_VAR,
  DEMO_OPENAI_API_MODE_VAR,
  DEMO_REASONING_EFFORT_OVERRIDE_VAR,
  DEMO_TEMPERATURE,
  demoEffectiveOpenAiApiMode,
  demoAnthropicProviderOptions,
  demoGatewayOptions,
  demoOpenAiApiModeFromOverride,
  demoOpenAiProviderOptions,
  demoModelSettings,
  demoTemperatureFor,
  demoUnifiedRunBinding,
  demoUsesUnifiedRun,
  demoReasoningEffortFor,
  demoReasoningEffortOverride,
  demoModelsFromOverride,
  openAiResponses,
  demoSessionAffinity
} from "./model-config.ts";
import {
  demoInputTelemetry,
  demoFinalTextTelemetry,
  demoProviderErrorTelemetry,
  demoTerminalProviderErrorTelemetry,
  isMeaningfulDemoOutput,
  sumDemoUsage,
  type DemoProviderErrorTelemetry,
  type DemoUsage
} from "./output.ts";
import { createEvalCostBinding } from "./eval-cost.ts";
import { DEMO_SYSTEM_PROMPT } from "./prompt.ts";
import { demoOperationSummary, demoStepTelemetry, prepareDemoStep } from "./steps.ts";
import { buildDemoTools } from "./tools.ts";

declare global {
  interface Env {
    DEMO_MODEL_OVERRIDE?: string;
    DEMO_OPENAI_API_MODE?: string;
    DEMO_REASONING_EFFORT_OVERRIDE?: string;
  }
}

// Model defaults come from measured gauntlet results. The current matrix and
// provider routing constraints live in scripts/run-demo-model-gauntlet.mjs.
/** Throttle-bucket subject for loopback dev requests (no cookie, no WorkOS). */
const DEV_SUBJECT = "dev-loopback";
const TOOL_BUDGET_MESSAGE =
  "The demo hit its tool/step budget before the model produced a final answer. The trace above shows the completed tool work, but the answer may be incomplete; ask a narrower follow-up.";
/**
 * Whole-turn ceiling for model streaming and tool execution.
 * The shared abort signal also includes client disconnection.
 */
const TURN_TIMEOUT_MS = 120_000;
/**
 * Pre-parse request-body cap: well above the worst legitimate replay
 * (maxHistoryMessages × a full maxOutputTokens assistant answer at the
 * same 4-chars/token estimate used by the model-boundary cap, plus JSON
 * overhead), so JSON.parse and the per-entry validation walk are both
 * bounded before clampHistory ever runs.
 */
const MAX_BODY_CHARS = 384 * 1024;

const SSE_HEADERS: Record<string, string> = {
  "content-type": "text/event-stream",
  "cache-control": "no-store",
  // Defeats intermediary buffering/compression — SSE must flush per event.
  "content-encoding": "identity"
};

type ChatMessage = { role: "user" | "assistant"; content: string };

export async function handleDemoChat(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  if (request.method !== "POST") {
    return reject(405, "method_not_allowed", "POST only", { allow: "POST" });
  }

  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (origin !== url.origin || (secFetchSite !== null && secFetchSite !== "same-origin")) {
    return reject(403, "cross_origin", "This endpoint only accepts same-origin browser requests.");
  }

  const subject =
    (await verifyDemoCookie(env.MCP_SERVER_SECRET, request.headers.get("cookie"))) ??
    (allowDevUnauthenticated(env, url.hostname) ? DEV_SUBJECT : null);
  if (!subject) {
    return reject(401, "unauthenticated", "No valid playground session — reload /playground and sign in.");
  }

  // Body before throttle: a malformed request must not burn one of the
  // subject's hourly chats. Size-capped incrementally before JSON.parse touches it.
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > MAX_BODY_CHARS) {
    return reject(413, "payload_too_large", `Request body exceeds ${MAX_BODY_CHARS} bytes.`);
  }
  const parsed = await parseChatBody(request);
  if (!parsed) {
    return reject(
      400,
      "bad_request",
      'Body must be JSON { messages: [{ role: "user" | "assistant", content: string }, ...] } with at least one message.'
    );
  }
  if ("error" in parsed) {
    if (parsed.error === "payload_too_large") {
      return reject(413, "payload_too_large", `Request body exceeds ${MAX_BODY_CHARS} bytes.`);
    }
    return reject(
      400,
      "message_too_long",
      `Each user message must contain at most ${DEMO_CAPS.maxUserMessageChars} characters.`
    );
  }
  const history = clampHistory(parsed.messages) as ChatMessage[];
  const budgetHeader = request.headers.get("x-raven-eval-max-budget-usd");
  let evalBudgetUsd: number | undefined;
  if (budgetHeader !== null) {
    if (!LOOPBACK_HOSTNAMES.includes(url.hostname)) {
      return reject(400, "eval_budget", "Evaluation accounting requires loopback.");
    }
    evalBudgetUsd = Number(budgetHeader);
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(budgetHeader) || !Number.isFinite(evalBudgetUsd) || evalBudgetUsd <= 0) {
      return reject(400, "eval_budget", "Evaluation budget must be positive.");
    }
  }

  const throttle = await demoThrottle(env.OAUTH_KV, subject);
  if (!throttle.allowed) {
    return reject(
      429,
      "rate_limited",
      `Hourly demo limit (${DEMO_CAPS.chatsPerHour} chats) reached — try again next hour.`,
      { "retry-after": "3600" }
    );
  }

  // Response streams while the turn runs; ctx.waitUntil keeps the pump alive
  // independent of body-consumption timing. One signal bounds the turn's
  // spend: client disconnect (cancel) or the whole-turn timeout aborts the
  // model stream — and with it further tool calls — not just frame delivery.
  const clientGone = new AbortController();
  const turnSignal = AbortSignal.any([clientGone.signal, AbortSignal.timeout(TURN_TIMEOUT_MS)]);
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      open = false;
      clientGone.abort();
    }
  });
  let emittedTerminal = false;
  const emit = (frame: DemoFrame): void => {
    if (!open) return;
    if (frame.type === "done" || frame.type === "error") {
      // First terminal wins. The AI SDK can emit `finish` after an `error`,
      // and the later generic frame must not replace the provider error.
      if (emittedTerminal) return;
      emittedTerminal = true;
    }
    try {
      controller.enqueue(encoder.encode(encodeFrame(frame)));
    } catch (error) {
      open = false; // client went away — keep the turn's tool caps honest, drop frames
      clientGone.abort();
      // Record which frame failed. Client disconnects also reach this path.
      logEvent("demo-stream-drop", { frame: frame.type, error: errorText(error) });
    }
  };

  // First byte out immediately: a reasoning model can sit silent for tens of
  // seconds before fullStream yields anything — the ready frame proves the
  // turn is live (and defeats any intermediary that buffers empty responses).
  emit({ type: "ready" });

  ctx.waitUntil(runTurn(env, emit, history, subject, turnSignal, evalBudgetUsd).finally(() => {
    // Mark an unexpected non-terminal exit as incomplete. The client and
    // gauntlet treat this reason as a failure instead of a normal stop.
    if (!emittedTerminal) emit({ type: "done", reason: "incomplete" });
    open = false;
    try {
      controller.close();
    } catch {
      // already closed/errored
    }
  }));

  return new Response(stream, { headers: SSE_HEADERS });
}

async function runTurn(
  env: Env,
  emit: (frame: DemoFrame) => void,
  messages: ChatMessage[],
  subject: string,
  abortSignal: AbortSignal,
  evalBudgetUsd?: number
): Promise<void> {
  const t0 = Date.now();
  const accounting = evalBudgetUsd === undefined ? null : createEvalCostBinding(
    env.AI, env.DEMO_AI_GATEWAY_ID ?? DEMO_GATEWAY_ID_FALLBACK, evalBudgetUsd
  );
  const toolBudget = createDemoToolBudget();
  const detailLogBudget = createDetailLogBudget();
  const usageReports: DemoUsage[] = [];
  let finalText = "";
  let steps = 0;
  let finishReason = "none";
  const demoModels = demoModelsFromOverride(env.DEMO_MODEL_OVERRIDE);
  const requestedOpenAiApiMode = demoOpenAiApiModeFromOverride(env.DEMO_OPENAI_API_MODE);
  const openAiApiMode = demoEffectiveOpenAiApiMode(demoModels, requestedOpenAiApiMode);
  const reasoningEffortOverride = demoReasoningEffortOverride(env.DEMO_REASONING_EFFORT_OVERRIDE);
  let selectedConfig = demoModels[0];
  let reasoningEffort = demoReasoningEffortFor(selectedConfig ?? {}, reasoningEffortOverride);
  let openAiReasoningEffort = openAiApiMode === "responses"
    ? reasoningEffort : reasoningEffortOverride ?? selectedConfig?.reasoningEffort;
  const reasoningEffortSource = () => reasoningEffortOverride !== undefined
    ? "override" : selectedConfig?.reasoningEffort !== undefined ? "model" : "default";
  const inputTelemetry = await demoInputTelemetry(messages, subject);
  let selectedModel = demoModels[0]?.model ?? "unknown";
  const attemptedModels: string[] = [];
  let lastProviderError: DemoProviderErrorTelemetry | undefined;
  logEvent("demo-chat-start", {
    auth: subject === DEV_SUBJECT ? "dev-bypass" : "cookie",
    model: selectedModel,
    modelOverride: env.DEMO_MODEL_OVERRIDE ? DEMO_MODEL_OVERRIDE_VAR : undefined,
    openAiApiMode,
    openAiApiModeRequested: env.DEMO_OPENAI_API_MODE ? DEMO_OPENAI_API_MODE_VAR : undefined,
    reasoningEffort,
    reasoningEffortSource: reasoningEffortSource(),
    reasoningEffortOverride: reasoningEffortOverride ? DEMO_REASONING_EFFORT_OVERRIDE_VAR : undefined,
    ...inputTelemetry
  });
  try {
    const workersai = createWorkersAI({
      binding: accounting?.binding ?? env.AI,
      // Gateway routing is mandatory. Spend and rate limits are account-side
      // configuration; verify them live as described in ARCHITECTURE.md operating limits.
      gateway: demoGatewayOptions(env.DEMO_AI_GATEWAY_ID ?? DEMO_GATEWAY_ID_FALLBACK),
      // Register one plugin for each wire format. OpenAI-compatible vendors
      // share one plugin, while Anthropic and Google use distinct plugins.
      providers: [
        openAiApiMode === "responses" ? openAiResponses : openaiChat,
        cloudflareAnthropic,
        googleGemini
      ],
      resume: false
    });
    // The unified-run client omits `providers` for slugs that the plugin
    // registry cannot resolve. Keep it separate so other models retain their
    // provider SDK normalization.
    const unifiedRun = createWorkersAI({
      binding: demoUnifiedRunBinding(accounting?.binding ?? env.AI),
      gateway: demoGatewayOptions(env.DEMO_AI_GATEWAY_ID ?? DEMO_GATEWAY_ID_FALLBACK)
    });
    const sessionAffinity = await demoSessionAffinity(subject);
    for (let index = 0; index < demoModels.length; index += 1) {
      const config = demoModels[index];
      if (!config) continue;
      selectedConfig = config;
      selectedModel = config.model;
      reasoningEffort = demoReasoningEffortFor(config, reasoningEffortOverride);
      // Chat retains its provider default unless effort was explicitly supplied
      // by the environment or this model's configuration.
      openAiReasoningEffort = openAiApiMode === "responses"
        ? reasoningEffort : reasoningEffortOverride ?? config.reasoningEffort;
      attemptedModels.push(config.model);
      let emittedUsefulOutput = false;
      let fallbackLogged = false;
      const attemptEmit = (frame: DemoFrame): void => {
        if (isMeaningfulDemoOutput(frame)) emittedUsefulOutput = true;
        emit(frame);
      };
      // Fallback model attempts share the same demo tool budget. Tool trace
      // frames intentionally count as useful output, so a model that reached
      // tool activity does not unlock another search/execute allowance.
      const { tools } = buildDemoTools({ env, emit: attemptEmit, budget: toolBudget, detailLogBudget });
      const fallbackToNextModel = (reason: string): void => {
        if (fallbackLogged) return;
        fallbackLogged = true;
        finishReason = "empty-fallback";
        logEvent("demo-model-fallback", {
          fromModel: config.model,
          toModel: demoModels[index + 1]?.model,
          reason
        });
      };
      try {
        // Vendors the plugin registry does not know (see DEMO_UNIFIED_RUN_PREFIXES)
        // resolve through binding.run instead. Registered plugins can use either
        // binding.run or binding.gateway(id).run, according to their settings.
        // Evaluation accounting intercepts both; Gateway limits apply to both.
        const viaUnifiedRun = demoUsesUnifiedRun(config.model);
        const settings = demoModelSettings(config.model, sessionAffinity, reasoningEffort);
        const result = streamText({
          model: viaUnifiedRun ? unifiedRun(config.model, settings) : workersai(config.model, settings),
          system: DEMO_SYSTEM_PROMPT,
          messages,
          tools: tools as ToolSet,
          stopWhen: stepCountIs(DEMO_CAPS.maxSteps),
          prepareStep: ({ steps, stepNumber }) => prepareDemoStep({ steps, stepNumber, budget: toolBudget }),
          onStepFinish: (step) => {
            logEvent("demo-step", {
              model: config.model,
              ...demoStepTelemetry(step, toolBudget)
            });
          },
          // Suppress AI SDK's default console.error(error): raw provider errors can carry
          // large payloads or response text outside our allowlist; demo-chat logs bounded fields.
          onError: () => {},
          maxOutputTokens: DEMO_CAPS.maxOutputTokens,
          temperature: demoTemperatureFor(config.model),
          ...demoAnthropicProviderOptions(config.model, reasoningEffort),
          ...demoOpenAiProviderOptions(config.model, openAiReasoningEffort),
          abortSignal,
          ...(accounting ? { maxRetries: 0 } : {})
        });
        for await (const part of result.fullStream) {
          switch (part.type) {
            case "text-delta":
              finalText += part.text;
              attemptEmit({ type: "token", text: part.text });
              break;
            case "reasoning-delta":
              // Reasoning models can sit silent before answering; stream the
              // reasoning tail so the wait is visibly alive (client shows a
              // rolling tail, not a transcript).
              //
              // Empty deltas are dropped: the Claude family reports
              // `thinkingChars: 0` across whole runs while still emitting
              // reasoning parts — its thinking is signature/redacted, so the text
              // is genuinely "". Forwarding those paints the pulse "thinking · "
              // with nothing after it and costs a frame per delta.
              if (part.text) attemptEmit({ type: "thinking", text: part.text });
              break;
            case "start-step":
              // Round boundaries are telemetry only (`steps` in demo-chat) —
              // deliberately no frame: numbered step dividers taught a false
              // fixed-pipeline mental model for what is a free-form tool loop.
              steps += 1;
              break;
            case "tool-error":
              // A call that never reached our execute (e.g. invalid input) —
              // the tools' own emit didn't fire, so trace it here.
              if (part.toolName === "search" || part.toolName === "execute") {
                attemptEmit({ type: "tool-start", id: part.toolCallId, tool: part.toolName, input: part.input });
                attemptEmit({
                  type: "tool-result",
                  id: part.toolCallId,
                  tool: part.toolName,
                  ok: false,
                  output: errorText(part.error)
                });
              }
              break;
            case "abort":
              finishReason = "abort";
              if (abortSignal.aborted && !emittedUsefulOutput) throw new Error("turn aborted before useful output");
              if (!emittedUsefulOutput && index < demoModels.length - 1) throw new Error("model aborted before useful output");
              attemptEmit({ type: "error", message: "The turn was aborted before finishing." });
              break;
            case "error":
              finishReason = "error";
              lastProviderError = demoProviderErrorTelemetry(
                part.error,
                config.model,
                index + 1
              );
              if (!emittedUsefulOutput && index < demoModels.length - 1) throw part.error;
              attemptEmit({ type: "error", message: errorText(part.error) });
              break;
            case "finish":
              finishReason = part.finishReason;
              usageReports.push({
                inputTokens: part.totalUsage.inputTokens,
                cacheReadTokens: part.totalUsage.inputTokenDetails.cacheReadTokens,
                cacheWriteTokens: part.totalUsage.inputTokenDetails.cacheWriteTokens,
                outputTokens: part.totalUsage.outputTokens,
                reasoningTokens: part.totalUsage.outputTokenDetails.reasoningTokens,
                totalTokens: part.totalUsage.totalTokens
              });
              if (!emittedUsefulOutput && index < demoModels.length - 1) {
                fallbackToNextModel(`model finished (${finishReason}) before useful output`);
                break;
              }
              if (finishReason === "tool-calls") {
                attemptEmit({ type: "error", message: TOOL_BUDGET_MESSAGE });
                return;
              }
              // The SDK reports "other" when a step ends without a model
              // finish chunk. The client must label that state as incomplete.
              attemptEmit({ type: "done", reason: finishReason === "other" ? "incomplete" : finishReason });
              return;
            default:
              break; // source/raw/tool-call etc. — no frame mapping
          }
        }
        if (emittedUsefulOutput || index === demoModels.length - 1) return;
        fallbackToNextModel("model stream ended before useful output");
      } catch (error) {
        finishReason = "exception";
        lastProviderError = demoProviderErrorTelemetry(
          error,
          config.model,
          index + 1
        );
        if (abortSignal.aborted && !emittedUsefulOutput) throw error;
        if (emittedUsefulOutput || index === demoModels.length - 1) throw error;
        fallbackToNextModel("provider-error");
      }
    }
  } catch (e) {
    // fullStream only throws for stream-stopping failures (network, provider).
    finishReason = "exception";
    lastProviderError ??= demoProviderErrorTelemetry(
      e,
      selectedModel,
      attemptedModels.length
    );
    emit({ type: "error", message: errorText(e) });
  } finally {
    if (accounting) emit({ type: "eval-cost", ...(await accounting.finish()) });
    const usage = sumDemoUsage(usageReports);
    const finalTelemetry = demoFinalTextTelemetry(finalText, finishReason);
    const terminalProviderError = demoTerminalProviderErrorTelemetry(
      lastProviderError,
      finalTelemetry.stopReasonClass,
      finalTelemetry.hadFinalText,
      abortSignal.aborted
    );
    logEvent("demo-chat", {
      auth: subject === DEV_SUBJECT ? "dev-bypass" : "cookie",
      model: selectedModel,
      attemptedModels,
      modelOverride: env.DEMO_MODEL_OVERRIDE ? DEMO_MODEL_OVERRIDE_VAR : undefined,
      temperature: DEMO_TEMPERATURE,
      openAiApiMode,
      openAiApiModeRequested: env.DEMO_OPENAI_API_MODE ? DEMO_OPENAI_API_MODE_VAR : undefined,
      reasoningEffort,
      reasoningEffortSource: reasoningEffortSource(),
      reasoningEffortOverride: reasoningEffortOverride ? DEMO_REASONING_EFFORT_OVERRIDE_VAR : undefined,
      openAiReasoningEffortSent:
        selectedModel.startsWith("openai/") ||
        selectedModel.startsWith("xai/") ||
        selectedModel.startsWith("grok/")
          ? (openAiReasoningEffort ?? null)
          : undefined,
      inputTokens: usage?.inputTokens,
      cacheReadTokens: usage?.cacheReadTokens,
      cacheWriteTokens: usage?.cacheWriteTokens,
      outputTokens: usage?.outputTokens,
      reasoningTokens: usage?.reasoningTokens,
      totalTokens: usage?.totalTokens,
      messages: messages.length,
      steps,
      finishReason,
      ...finalTelemetry,
      ...terminalProviderError,
      searchCalls: toolBudget.searchCalls,
      searchTruncatedCalls: toolBudget.searchTruncatedCalls,
      executeCalls: toolBudget.executeCalls,
      searchRefusals: toolBudget.searchRefusals,
      executeRefusals: toolBudget.executeRefusals,
      unknownServiceSearches: toolBudget.unknownServiceSearches,
      executeFailures: toolBudget.executeFailures,
      executeResultTruncated: toolBudget.executeResultTruncated,
      recoveryHintedExecutes: toolBudget.recoveryHintedExecutes,
      operationSummary: demoOperationSummary(toolBudget),
      ms: Date.now() - t0
    });
  }
}

const cloudflareAnthropic = {
  wireFormat: "anthropic",
  create: ({
    modelId,
    fetch,
    baseURL
  }: {
    modelId: string;
    fetch: typeof globalThis.fetch;
    baseURL?: string;
  }) =>
    createAnthropic({
      apiKey: "unused",
      fetch: normalizeAnthropicFetch(fetch),
      ...(baseURL ? { baseURL } : {})
    })(modelId)
} as const;

function normalizeAnthropicFetch(fetchImpl: typeof fetch): typeof fetch {
  return (async (input, init) => {
    if (init?.body) {
      const body = JSON.parse(bodyText(init.body)) as Record<string, unknown>;
      const system = body.system;
      // Cloudflare's Anthropic Messages endpoint currently rejects Anthropic's
      // text-block array form for `system` even though @ai-sdk/anthropic emits
      // it. The same endpoint accepts stream/tools; it just wants a plain string.
      if (Array.isArray(system)) {
        body.system = system
          .map((part) =>
            typeof part === "object" &&
            part !== null &&
            (part as { type?: unknown; text?: unknown }).type === "text" &&
            typeof (part as { text?: unknown }).text === "string"
              ? (part as { text: string }).text
              : ""
          )
          .filter(Boolean)
          .join("\n\n");
      }
      return fetchImpl(input, { ...init, body: JSON.stringify(body) });
    }
    return fetchImpl(input, init);
  }) as typeof fetch;
}

function bodyText(body: BodyInit): string {
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return new TextDecoder().decode(body);
  if (body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  // Refuse unknown body types. Replacing a request with empty JSON would hide
  // an incompatible SDK change, while a throw activates the normal fallback.
  throw new TypeError(`Unsupported Anthropic request body type: ${Object.prototype.toString.call(body)}`);
}

/**
 * Stream the request body up to `maxBytes` without buffering an unbounded payload
 * into memory when `Content-Length` is omitted or understated.
 */
async function readBoundedBodyText(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; error: "payload_too_large" }> {
  if (!request.body) return { ok: true, text: "" };
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        // Best-effort cancel: do not block the 413 response on a stalled client stream.
        void reader.cancel().catch(() => {});
        return { ok: false, error: "payload_too_large" };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, text };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Lock cannot be released while a best-effort cancel() is still pending.
    }
  }
}

/**
 * null = malformed (caller answers 400). Oversized bodies return `payload_too_large`
 * (413) before JSON.parse touches them, and oversized user messages return
 * `message_too_long` (400). Within MAX_BODY_CHARS the walk is a few thousand entries
 * at worst, so no separate messages.length rejection is needed pre-clamp.
 */
async function parseChatBody(request: Request): Promise<
  | { messages: ChatMessage[] }
  | { error: "message_too_long" | "payload_too_large" }
  | null
> {
  let body: unknown;
  try {
    const raw = await readBoundedBodyText(request, MAX_BODY_CHARS);
    if (!raw.ok) return { error: raw.error };
    body = JSON.parse(raw.text);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) return null;
  const { messages } = body as { messages?: unknown };
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const out: ChatMessage[] = [];
  for (const entry of messages) {
    if (typeof entry !== "object" || entry === null) return null;
    const { role, content } = entry as { role?: unknown; content?: unknown };
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string") return null;
    // Apply the per-message cap only to user input. Replayed assistant answers
    // can exceed it, while aggregate history remains bounded separately.
    if (role === "user" && content.length > DEMO_CAPS.maxUserMessageChars) {
      return { error: "message_too_long" };
    }
    out.push({ role, content });
  }
  return { messages: out };
}

/** Message text only — never a stack, never a serialized error object. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reject(
  status: number,
  error: string,
  hint: string,
  headers: Record<string, string> = {}
): Response {
  logEvent("demo-chat-rejected", { status, error });
  return Response.json(
    { error, hint },
    { status, headers: { "cache-control": "no-store", ...headers } }
  );
}
