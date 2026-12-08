/** Emitted-text exposure and budget-copy tests for src/demo/prompt.ts (ADR-0003). */
import { describe, expect, it } from "vitest";
import { assertNoNonExposedRefsInText } from "../scripts/emitted-text-guard.mjs";
import { SERVER_INSTRUCTIONS } from "../src/mcp/tools";
import { DEMO_CAPS } from "../src/demo/budget";
import { DEMO_PREAMBLE, DEMO_SYSTEM_PROMPT } from "../src/demo/prompt";

describe("demo system prompt", () => {
  it("contains the production instructions (without ownerless artifact guidance) plus the bounded preamble", () => {
    expect(DEMO_SYSTEM_PROMPT.startsWith(SERVER_INSTRUCTIONS.slice(0, 200))).toBe(true);
    expect(DEMO_SYSTEM_PROMPT).not.toContain("codemode.artifact.read");
    expect(DEMO_SYSTEM_PROMPT).not.toContain("codemode.artifact.info");
    expect(DEMO_SYSTEM_PROMPT.endsWith(DEMO_PREAMBLE)).toBe(true);
    // The demo's turn budget is stated to the model (numbers enforced in
    // src/demo/budget.ts; drift here is a lie to the model, not a crash).
    expect(DEMO_PREAMBLE).toContain(`${DEMO_CAPS.maxSteps} steps`);
    expect(DEMO_PREAMBLE).toContain(`${DEMO_CAPS.maxSearchCallsPerTurn} \`search\` calls`);
    expect(DEMO_PREAMBLE).toContain(`${DEMO_CAPS.maxExecuteCallsPerTurn} \`execute\` calls`);
  });

  it("references no non-exposed operations or retired skills (ADR-0003)", () => {
    expect(() => assertNoNonExposedRefsInText(DEMO_SYSTEM_PROMPT, "demo system prompt")).not.toThrow();
  });
});
