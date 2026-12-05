import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
// @ts-expect-error — plain .mjs script, no type declarations
import { parseFinding, renderIndex, resolveIntake, upstreamTitleError } from "../scripts/improvements-lib.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const FIXTURE_ROOT = path.join(ROOT, "tmp");
mkdirSync(FIXTURE_ROOT, { recursive: true });

describe("upstreamTitle contract (unit)", () => {
  test("errors when the title is too short or too long (trimmed)", () => {
    expect(upstreamTitleError({ status: "verified", upstreamTitle: "x".repeat(19) })).toMatch(/20-120 characters \(got 19\)/);
    expect(upstreamTitleError({ status: "verified", upstreamTitle: "x".repeat(121) })).toMatch(/20-120 characters \(got 121\)/);
    // Trimming counts: padding must not smuggle a too-short title past the cap.
    expect(upstreamTitleError({ status: "verified", upstreamTitle: `  ${"x".repeat(19)}  ` })).toMatch(/got 19/);
  });

  test("accepts the 20 and 120 boundaries after trimming", () => {
    expect(upstreamTitleError({ status: "verified", upstreamTitle: "x".repeat(20) })).toBeNull();
    expect(upstreamTitleError({ status: "verified", upstreamTitle: "x".repeat(120) })).toBeNull();
    expect(upstreamTitleError({ status: "verified", upstreamTitle: ` ${"x".repeat(20)} ` })).toBeNull();
  });

  test("errors when the title is missing at verified with no filed ref", () => {
    expect(upstreamTitleError({ status: "verified", evidence: ["live re-check note"] })).toMatch(
      /upstreamTitle is required at status 'verified'/,
    );
    // A blank title is a missing title.
    expect(upstreamTitleError({ status: "verified", upstreamTitle: "   ", evidence: [] })).toMatch(/required/);
  });

  test("does not throw when evidence is malformed (not an array)", () => {
    // The lint's own list check reports `evidence: foo`; the title rule must still return a value.
    expect(upstreamTitleError({ status: "verified", evidence: "foo" })).toMatch(/required/);
    expect(upstreamTitleError({ status: "verified", upstreamTitle: "x".repeat(30), evidence: "foo" })).toBeNull();
  });

  test("grandfathers post-proposal records whose evidence cites a filed ref", () => {
    const evidence = ["filed upstream: https://github.com/stellar/stellar-docs/issues/1234"];
    for (const status of ["reported-upstream", "declined-upstream", "fixed-upstream"]) {
      expect(upstreamTitleError({ status, evidence })).toBeNull();
    }
    // Also grandfathered at verified — that record already fails the "URL implies filed" rule,
    // but the title rule itself must not stack a second error on it.
    expect(upstreamTitleError({ status: "verified", evidence })).toBeNull();
  });

  test("keeps proposed exempt and a valid title valid", () => {
    expect(upstreamTitleError({ status: "proposed", evidence: [] })).toBeNull();
    expect(
      upstreamTitleError({
        status: "proposed",
        upstreamTitle: "Reject unknown sort values in list_documents",
        evidence: [],
      }),
    ).toBeNull();
  });
});

// The lint script derives its tree from its own location and runs at import, so the wiring is
// proven by spawning a COPY of it over a fixture tree: copied scripts, one fixture finding, an
// intake that covers every service, and an INDEX.md rendered from the same lib.
function withLintTree<T>(
  finding: string,
  body: (run: (script?: string) => ReturnType<typeof spawnSync>) => T,
  relFinding = "improvements/stellar-docs/sd-998-lint-fixture.md",
  intakeFindings: Record<string, unknown> = {},
  resolvedEntries: Record<string, unknown>[] = [],
): T {
  const dir = mkdtempSync(path.join(FIXTURE_ROOT, "improvements-lint-test-"));
  try {
    mkdirSync(path.join(dir, "scripts", "lib"), { recursive: true });
    for (const rel of ["improvements-lint.mjs", "improvements-lib.mjs", "improvements-run-probes.mjs"]) {
      cpSync(path.join(ROOT, "scripts", rel), path.join(dir, "scripts", rel));
    }
    cpSync(path.join(ROOT, "scripts", "lib", "shared.mjs"), path.join(dir, "scripts", "lib", "shared.mjs"));
    mkdirSync(path.join(dir, path.dirname(relFinding)), { recursive: true });
    writeFileSync(path.join(dir, relFinding), finding);
    writeFileSync(
      path.join(dir, "improvements", "intake.json"),
      JSON.stringify({
        services: {
          skills: { repo: "stellar/stellar-dev-skill" },
          "stellar-light-scout": { repo: "Stellar-Light/stellarlight" },
          "stellar-docs": { repo: "stellar/stellar-docs" },
          lumenloop: { repo: "lumenloop/lumenloop-backend" },
          "workers-ai-provider": { repo: "cloudflare/ai" },
          "canonical-source": { type: "mixed", rule: "Set a per-finding repo override after owner verification." },
        },
        findings: intakeFindings,
      }),
    );
    writeFileSync(path.join(dir, "improvements", "resolved.json"), JSON.stringify({ entries: resolvedEntries }));
    // INDEX.md must byte-match the rendered index or an unrelated staleness error fires first.
    writeFileSync(path.join(dir, "improvements", "INDEX.md"), renderIndex([parseFinding(path.join(dir, relFinding))]));
    const run = (script = "improvements-lint.mjs") =>
      spawnSync(process.execPath, [`scripts/${script}`], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, LUMENLOOP_API_KEY: "" },
      });
    return body(run);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FIXTURE_BODY = `## Finding

A fixture record exercising the lint rule under test.

## Evidence

A live re-check note.

## Recommendation

Fix the upstream surface.
`;

function fixtureFinding(frontmatter: string, body = FIXTURE_BODY, id = "sd-998"): string {
  return `---
id: ${id}
service: stellar-docs
${frontmatter}
---

${body}`;
}

describe("authenticated improvements probe origins", { timeout: 30_000 }, () => {
  test.each([
    ["https://api.lumenloop.com", true],
    ["https://api.lumenloop.dev", true],
    ["http://api.lumenloop.dev", false],
    ["https://api.lumenloop.dev:444", false],
    ["https://api.lumenloop.dev.example.com", false],
  ])("checks %s in both lint and the probe runner", (origin, approved) => {
    withLintTree(
      fixtureFinding(`status: verified
discovered: 2026-12-05
upstreamTitle: Check authenticated probe origin
evidence:
  - live re-check note
probe:
  type: http-text
  url: ${origin}/v1/tools/terms_list
  authEnv: LUMENLOOP_API_KEY
  expect:
    status: 200`),
      (run) => {
        const lint = run();
        const probe = run("improvements-run-probes.mjs");
        expect(lint.status).toBe(approved ? 0 : 1);
        expect(probe.status).toBe(approved ? 0 : 1);
        if (approved) {
          expect(probe.stdout).toContain("missing host credential LUMENLOOP_API_KEY");
        } else {
          expect(lint.stderr).toContain("may only target https://api.lumenloop.com or https://api.lumenloop.dev");
          expect(probe.stderr).toContain("auth probe target is not approved");
        }
      },
    );
  });
});

describe("improvements lint wiring", { timeout: 30_000 }, () => {
  test("flags a verified record with no filed ref and no upstreamTitle", () => {
    withLintTree(
      fixtureFinding(`status: verified
discovered: 2026-08-28
evidence:
  - live re-check note`),
      (run) => {
        const result = run();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("upstreamTitle is required at status 'verified'");
        expect(result.stderr).toContain("improvements lint failed (1)");
      },
    );
  });

  test("flags an out-of-cap upstreamTitle", () => {
    withLintTree(
      fixtureFinding(`status: verified
discovered: 2026-08-28
upstreamTitle: ${"x".repeat(121)}
evidence:
  - live re-check note`),
      (run) => {
        const result = run();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("upstreamTitle must be 20-120 characters (got 121)");
        expect(result.stderr).toContain("improvements lint failed (1)");
      },
    );
  });

  test("grandfathers a reported-upstream record filed before the field existed", () => {
    withLintTree(
      fixtureFinding(`status: reported-upstream
discovered: 2026-07-14
evidence:
  - filed upstream: https://github.com/stellar/stellar-docs/issues/1234`),
      (run) => {
        const result = run();
        expect(result.status).toBe(0);
        expect(result.stdout).toContain("improvements lint ok (1 findings");
        expect(result.stderr).not.toContain("upstreamTitle");
      },
    );
  });
});

describe("improvements lint body sections and reported-upstream refs", { timeout: 30_000 }, () => {
  const verified = `status: verified
discovered: 2026-08-28
upstreamTitle: A fixture title long enough for the cap
evidence:
  - live re-check note`;

  test.each(["Finding", "Evidence", "Recommendation"])("flags a missing '## %s' section", (heading) => {
    const body = FIXTURE_BODY.replace(new RegExp(`## ${heading}\\n\\n[^\\n]+\\n\\n?`), "");
    expect(body).not.toContain(`## ${heading}`);
    withLintTree(fixtureFinding(verified, body), (run) => {
      const result = run();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`body needs a non-empty '## ${heading}' section`);
      expect(result.stderr).toContain("improvements lint failed (1)");
    });
  });

  test("flags an empty section", () => {
    const body = FIXTURE_BODY.replace("A live re-check note.\n", "");
    withLintTree(fixtureFinding(verified, body), (run) => {
      const result = run();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("body needs a non-empty '## Evidence' section");
    });
  });

  test("flags duplicate required sections", () => {
    const body = `${FIXTURE_BODY.replace("A live re-check note.\n", "")}\n## Evidence\n\nSecond copy.\n`;
    withLintTree(fixtureFinding(verified, body), (run) => {
      const result = run();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("duplicate '## Evidence' section");
    });
  });

  test("passes a verified record with all three sections", () => {
    withLintTree(fixtureFinding(verified), (run) => {
      const result = run();
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
    });
  });

  test("flags reported-upstream with no GitHub issue or PR URL in evidence", () => {
    withLintTree(
      fixtureFinding(`status: reported-upstream
discovered: 2026-07-14
upstreamTitle: A fixture title long enough for the cap
evidence:
  - reported upstream in a chat thread`),
      (run) => {
        const result = run();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("reported-upstream requires a GitHub issue/PR URL in evidence");
        expect(result.stderr).toContain("improvements lint failed (1)");
      },
    );
  });

  test("allows a private reported-upstream record when intake marks the owner unclear", () => {
    withLintTree(
      `---
id: cs-997
service: canonical-source
status: reported-upstream
discovered: 2026-07-14
upstreamTitle: A fixture title long enough for the cap
evidence:
  - forwarded privately; the owner has no public tracker
---

${FIXTURE_BODY}`,
      (run) => {
        const result = run();
        expect(result.stderr).toBe("");
        expect(result.status).toBe(0);
      },
      "improvements/canonical-source/cs-997-lint-fixture.md",
      { "cs-997": { intake: "unclear", reason: "The owner has no public tracker." } },
    );
  });

  test("rejects a verified live finding whose id already exists in resolved.json", () => {
    const resolvedEntry = {
      id: "sd-998",
      title: "Previously resolved docs finding",
      service: "stellar-docs",
      discovered: "2026-07-01",
      resolved: "2026-07-10",
      repo: "stellar/stellar-docs",
      upstreamRefs: ["https://github.com/stellar/stellar-docs/issues/1"],
      resolvingRefs: ["https://github.com/stellar/stellar-docs/pull/2"],
      liveRecheck: "Verified live after merge",
      reviewEvidence: "Independent reviewer confirmed fix",
      sourceCommit: "0123456789abcdef0123456789abcdef01234567",
      sourceUrl: "https://github.com/stellar-experimental/stellar-raven/blob/0123456789abcdef0123456789abcdef01234567/improvements/stellar-docs/sd-998.md",
    };
    withLintTree(
      fixtureFinding(verified),
      (run) => {
        const result = run();
        expect(result.status).toBe(1);
        expect(result.stderr).toBe(
          "improvements lint failed (1):\n- improvements/resolved.json: entries[0]: id 'sd-998' also exists as a live finding\n",
        );
      },
      "improvements/stellar-docs/sd-998-lint-fixture.md",
      {},
      [resolvedEntry],
    );
  });
});

describe("canonical-source collection", { timeout: 30_000 }, () => {
  const csFinding = (id: string) => `---
id: ${id}
service: canonical-source
status: proposed
discovered: 2026-09-17
evidence:
  - live re-check note
---

## Finding

A fixture record for a primary dependency or product source.

## Evidence

A live re-check note.

## Recommendation

Fix the owning repository.
`;

  test("accepts a cs- record in canonical-source/", () => {
    withLintTree(
      csFinding("cs-998"),
      (run) => {
        const result = run();
        expect(result.stderr).toBe("");
        expect(result.status).toBe(0);
      },
      "improvements/canonical-source/cs-998-lint-fixture.md",
    );
  });

  test("rejects a canonical-source record without the cs- prefix", () => {
    withLintTree(
      csFinding("sd-998"),
      (run) => {
        const result = run();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("id 'sd-998' does not match service 'canonical-source'");
      },
      "improvements/canonical-source/sd-998-lint-fixture.md",
    );
  });

  test("resolves only per-finding overrides to a filing repository", () => {
    const intake = {
      services: { "canonical-source": { type: "mixed", rule: "Verify each source owner." } },
      findings: {
        "cs-901": { repo: "example/library" },
        "cs-902": { repo: "example/product-docs" },
      },
    };
    const resolve = (id: string) => resolveIntake({ frontmatter: { id, service: "canonical-source" } }, intake);
    expect(resolve("cs-901")).toMatchObject({ kind: "repo", repo: "example/library" });
    expect(resolve("cs-902")).toMatchObject({ kind: "repo", repo: "example/product-docs" });
    // Without a verified owner override, the mixed rule makes the filer refuse the record.
    expect(resolve("cs-999")).toMatchObject({ kind: "mixed", repos: [] });
  });
});
