import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_CAPS } from "../../src/demo/budget";
import { handleDemoChat } from "../../src/demo/chat";
import { DEMO_PRIMARY_MODEL } from "../../src/demo/model-config";
import { DEMO_SYSTEM_PROMPT } from "../../src/demo/prompt";

// Captures OpenAI Responses API requests built by the real `handleDemoChat` pipeline through an
// intercepted `env.AI.gateway(id).run` binding to detect silent wire-shape changes (`strict`,
// parameter schemas, step replay, `prepareDemoStep` advice, and final-step tool removal).

type FunctionTool = { type: string; name: string; strict?: unknown; parameters: unknown };
type RequestBody = {
  model?: unknown;
  tools?: FunctionTool[];
  tool_choice?: unknown;
  temperature?: unknown;
  max_output_tokens?: unknown;
  reasoning?: unknown;
  stream?: unknown;
  store?: unknown;
  include?: unknown;
  input?: Array<Record<string, unknown>>;
};

const FINAL_STEP_POLICY = "Final-step policy: tools are disabled now.";
const NAVIGATION_ONLY_ADVICE = "The observed search results are navigation metadata, not factual evidence.";
const EXPECTED_MODEL = DEMO_PRIMARY_MODEL.replace(/^openai\//, "");

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

async function sha256(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stable(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sse(events: unknown[]): Response {
  const text = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`;
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function functionCall(index: number, id: string, args: string) {
  const item = { type: "function_call", id: `fc_${id}`, call_id: `call_${id}`, name: "search" };
  return [
    { type: "response.output_item.added", output_index: index, item: { ...item, arguments: "" } },
    { type: "response.function_call_arguments.delta", item_id: `fc_${id}`, output_index: index, delta: args },
    { type: "response.output_item.done", output_index: index, item: { ...item, arguments: args, status: "completed" } }
  ];
}

async function captureDemoChatRequests(steps: number = DEMO_CAPS.maxSteps): Promise<RequestBody[]> {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  const bodies: RequestBody[] = [];
  const created = { type: "response.created", response: { id: "resp_1", created_at: 1, model: EXPECTED_MODEL } };
  const completed = { type: "response.completed", response: { usage: { input_tokens: 1, output_tokens: 1 } } };
  const gatewayRun = vi.fn(async (requests: AIGatewayUniversalRequest[]) => {
    bodies.push((requests[0] as unknown as { query: RequestBody }).query);
    const step = bodies.length;
    if (step < steps) {
      if (step === 1) {
        return sse([
          created,
          ...functionCall(0, "valid", JSON.stringify({ query: "soroban storage types" })),
          ...functionCall(1, "invalid", JSON.stringify({ query: "" })),
          completed
        ]);
      }
      return sse([
        created,
        ...functionCall(0, `step_${step}`, JSON.stringify({ query: "soroban" })),
        completed
      ]);
    }
    return sse([
      created,
      { type: "response.output_item.added", output_index: 0, item: { type: "message", id: "msg_1" } },
      { type: "response.output_text.delta", item_id: "msg_1", output_index: 0, delta: "answer" },
      { type: "response.output_item.done", output_index: 0, item: { type: "message", id: "msg_1" } },
      completed
    ]);
  });
  const testEnv = {
    ...env,
    AI: {
      run: vi.fn(async () => {
        throw new Error("Unexpected AI.run transport");
      }),
      gateway: vi.fn(() => ({ run: gatewayRun }))
    },
    DEV_ALLOW_UNAUTHENTICATED: "true",
    DEMO_AI_GATEWAY_ID: "wire-test",
    DEMO_MODEL_OVERRIDE: DEMO_PRIMARY_MODEL,
    DEMO_OPENAI_API_MODE: "responses",
    DEMO_REASONING_EFFORT_OVERRIDE: "none"
  } as unknown as Env;
  const pending: Promise<unknown>[] = [];
  const response = await handleDemoChat(
    new Request("http://localhost/playground/chat", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ messages: [{ role: "user", content: "capture" }] })
    }),
    testEnv,
    { waitUntil: (promise: Promise<unknown>) => { pending.push(promise); } } as ExecutionContext
  );
  expect(response.status).toBe(200);
  await response.text();
  await Promise.all(pending);
  return bodies;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Playground tools on the OpenAI Responses wire", () => {
  it("sends two function tools with strict mode off", async () => {
    const [first] = await captureDemoChatRequests(1);
    const sent = first?.tools ?? [];
    expect(sent.map((entry) => [entry.type, entry.name])).toEqual([
      ["function", "search"],
      ["function", "execute"]
    ]);
    // `strict` is a model-facing decision made in src/demo/tools.ts. Change it
    // there, measure it, and then update this test.
    for (const entry of sent) expect(entry.strict, entry.name).toBe(false);
  });

  it("sends the parameter schemas recorded here", async () => {
    const [first] = await captureDemoChatRequests(1);
    const sent = first?.tools ?? [];
    // Update a hash only for a reviewed schema change or a reviewed provider
    // normalization change. Print the new schema with `stable(entry.parameters)`.
    const hashes = Object.fromEntries(
      await Promise.all(sent.map(async (entry) => [entry.name, await sha256(entry.parameters)] as const))
    );
    expect(hashes).toEqual({
      search: "0c4cc924327e20e94824504446051e7251fc089e7ee199ec97dbb2471fa26848",
      execute: "8a2d74fec2536309aaab83458396de4e4a0fef6d1184e670f689274c194641a5"
    });
  });

  it("sends the reviewed tool-loop requests", async () => {
    const bodies = await captureDemoChatRequests();
    expect(bodies).toHaveLength(DEMO_CAPS.maxSteps);
    const first = bodies[0]!;
    const second = bodies[1]!;
    const final = bodies.at(-1)!;
    const settings = {
      model: EXPECTED_MODEL,
      temperature: 0.1,
      max_output_tokens: DEMO_CAPS.maxOutputTokens,
      reasoning: { effort: "none" },
      stream: true,
      // Zero Data Retention wire: nothing is stored, so reasoning replays via encrypted content.
      store: false,
      include: ["reasoning.encrypted_content"]
    };
    expect(Object.keys(first).sort()).toEqual(
      ["include", "input", "max_output_tokens", "model", "reasoning", "store", "stream", "temperature", "tool_choice", "tools"]
    );
    expect(first).toMatchObject({ ...settings, tool_choice: "auto" });
    expect(first.tools?.map((entry) => entry.name)).toEqual(["search", "execute"]);

    expect(Object.keys(final).sort()).toEqual(
      ["include", "input", "max_output_tokens", "model", "reasoning", "store", "stream", "temperature"]
    );
    expect(final).toMatchObject(settings);
    expect(final).not.toHaveProperty("tools");
    expect(final).not.toHaveProperty("tool_choice");

    const items = (input: RequestBody["input"]) =>
      (input ?? []).map((item) => [item.role ?? item.type, item.call_id ?? null]);
    expect(items(first.input)).toEqual([["developer", null], ["user", null]]);
    expect(items(second.input)).toEqual([
      ["developer", null],
      ["user", null],
      ["function_call", "call_valid"],
      ["function_call", "call_invalid"],
      ["function_call_output", "call_valid"],
      ["function_call_output", "call_invalid"]
    ]);
    expect(first.input?.[0]?.content).toBe(DEMO_SYSTEM_PROMPT);
    expect(String(second.input?.[0]?.content)).toContain(DEMO_SYSTEM_PROMPT);
    expect(String(second.input?.[0]?.content)).toContain(NAVIGATION_ONLY_ADVICE);
    expect(second.input?.[1]).toEqual({ role: "user", content: [{ type: "input_text", text: "capture" }] });
    expect(String(final.input?.[0]?.content)).toContain(DEMO_SYSTEM_PROMPT);
    expect(String(final.input?.[0]?.content)).toContain(FINAL_STEP_POLICY);

    const history = (second.input ?? []).slice(2);
    // A valid result is the tool's JSON output as is.
    expect(JSON.parse(String(history[2]?.output))).toHaveProperty("hits");
    // An invalid input reaches the model as an `error` object, not bare text.
    const invalid = JSON.parse(String(history[3]?.output)) as { error?: unknown };
    expect(Object.keys(invalid)).toEqual(["error"]);
    expect(String(invalid.error)).toMatch(/^AI_InvalidToolInputError: Invalid input for tool search/);
  });
});
