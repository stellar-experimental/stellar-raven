/**
 * Pure-function contracts for withScriptHint (global interpolation, prefix
 * preservation, and passthrough). Real workerd failure messages for every hint
 * rule are covered end-to-end in test/smoke/executor.test.ts.
 */
import { describe, expect, it } from "vitest";
import { withScriptHint } from "../src/executor/script-hints";

describe("withScriptHint", () => {
  it("preserves the original error prefix and interpolates the supplied globals", () => {
    const hinted = withScriptHint("nope is not defined", ["alpha", "beta"]);
    expect(hinted.startsWith("nope is not defined")).toBe(true);
    expect(hinted).toContain("the only globals available in the sandbox are: alpha, beta, and standard JavaScript");
  });

  it("leaves a script's own error unchanged", () => {
    expect(withScriptHint("plain-boom", ["alpha", "beta"])).toBe("plain-boom");
  });
});
