/** Binds src/auth/retention.ts to the three mirrored runtime TTL constants. */
import { describe, expect, it } from "vitest";
import { RETENTION } from "../src/auth/retention";
import { LOGIN_STATE_TTL_SECONDS } from "../src/auth/workos";
import { DEMO_COOKIE_TTL_SECONDS } from "../src/demo/auth";
import { ARTIFACT_TTL_MS } from "../src/artifacts/store";

describe("RETENTION leaf", () => {
  it("mirrors the constants it cannot import without owning their semantics", () => {
    expect(RETENTION.loginStateSeconds).toBe(LOGIN_STATE_TTL_SECONDS);
    expect(RETENTION.demoCookieSeconds).toBe(DEMO_COOKIE_TTL_SECONDS);
    expect(RETENTION.artifactSeconds).toBe(ARTIFACT_TTL_MS / 1000);
  });

  it("keeps every duration a whole number of seconds", () => {
    for (const [name, seconds] of Object.entries(RETENTION)) {
      expect(Number.isInteger(seconds), `${name} must be whole seconds`).toBe(true);
      expect(seconds, `${name} must be positive`).toBeGreaterThan(0);
    }
  });
});
