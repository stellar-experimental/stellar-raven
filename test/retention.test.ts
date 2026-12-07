/** Binds src/auth/retention.ts to runtime TTL constants and the usage-report rolling window. */
import { describe, expect, it } from "vitest";
import { RETENTION, USAGE_RETENTION_MONTHS } from "../src/auth/retention";
import { LOGIN_STATE_TTL_SECONDS } from "../src/auth/workos";
import { DEMO_COOKIE_TTL_SECONDS } from "../src/demo/auth";
import { ARTIFACT_TTL_MS } from "../src/artifacts/store";
// @ts-expect-error plain-JS Worker module tested directly for cross-build retention parity
import usageReportWorker, { bounds } from "../usage/report-site/cloudflare/worker.js";

describe("RETENTION leaf", () => {
  it("matches all derived runtime TTL constants", () => {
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

  it("pins usage-report Worker rolling window and live /report response to USAGE_RETENTION_MONTHS", async () => {
    const cases: Array<[string, string]> = [
      ["2026-12-31T23:59:59.000Z", "2025-12-01T00:00:00.000Z"],
      ["2027-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"],
      ["2028-02-29T12:00:00.000Z", "2027-02-01T00:00:00.000Z"],
      ["2029-02-28T12:00:00.000Z", "2028-02-01T00:00:00.000Z"]
    ];
    for (const [nowIso, expectedStartIso] of cases) {
      const now = new Date(nowIso);
      const { start, end } = bounds(now) as { start: number; end: number };
      expect(new Date(start).toISOString(), nowIso).toBe(expectedStartIso);
      expect(end, nowIso).toBe(now.getTime());
      const startDate = new Date(start);
      const inclusiveMonths =
        (now.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
        (now.getUTCMonth() - startDate.getUTCMonth()) +
        1;
      expect(inclusiveMonths, nowIso).toBe(USAGE_RETENTION_MONTHS);
    }

    const stubEnv = {
      REPORT_TOKEN: "test-report-token",
      USAGE: {
        prepare: () => ({ bind: () => ({}) }),
        batch: async (stmts: unknown[]) =>
          stmts.map((_, idx) => ({ success: true, results: idx === 3 ? [{ ok: 1 }] : [] }))
      }
    };
    const res = await usageReportWorker.fetch(
      new Request("https://usage.test/report", {
        headers: { Authorization: "Bearer test-report-token" }
      }),
      stubEnv,
      { waitUntil: () => undefined }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      generatedAt: string;
      retentionMonths: number;
      retainedFrom: string;
    };
    expect(body.retentionMonths).toBe(USAGE_RETENTION_MONTHS);
    const expectedBounds = bounds(new Date(body.generatedAt)) as { start: number };
    expect(body.retainedFrom).toBe(new Date(expectedBounds.start).toISOString());
  });
});
