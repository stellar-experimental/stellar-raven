/**
 * Direct unit tests for `resolveSpecRefs` (src/executor/spec-sandbox.ts), which backs
 * `execute`'s `codemode.spec()`. The Dynamic Worker transport is covered in test/smoke/demo-tools.test.ts.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveSpecRefs } from "../src/executor/spec-sandbox.ts";

const FIXTURE_SPEC = {
  openapi: "3.1.0",
  info: { title: "fixture", version: "1.0.0" },
  paths: {
    "/scout/getThing": {
      get: {
        operationId: "scout.getThing",
        parameters: [{ $ref: "#/components/parameters/q" }],
        responses: {
          200: {
            content: { "application/json": { schema: { $ref: "#/components/schemas/Thing" } } }
          }
        }
      }
    }
  },
  components: {
    parameters: { q: { name: "q", in: "query", schema: { type: "string" } } },
    schemas: {
      Thing: {
        type: "object",
        properties: {
          name: { type: "string" },
          // cycle: Thing → Thing
          parent: { $ref: "#/components/schemas/Thing" },
          // external ref: must pass through untouched
          ext: { $ref: "https://example.com/other.json#/Foo" }
        }
      }
    }
  }
};

type Resolved = {
  paths: Record<string, { get: { parameters: unknown[]; responses: Record<string, any> } }>;
};

function resolveFixture(): Resolved {
  return resolveSpecRefs(FIXTURE_SPEC) as Resolved;
}

describe("resolveSpecRefs", () => {
  it("resolves internal $refs inline", () => {
    const resolved = resolveFixture();
    expect(resolved.paths["/scout/getThing"]!.get.parameters[0]).toEqual({
      name: "q",
      in: "query",
      schema: { type: "string" }
    });
  });

  it("marks circular refs with $circular and leaves external refs untouched", () => {
    const resolved = resolveFixture();
    const thing = resolved.paths["/scout/getThing"]!.get.responses["200"].content["application/json"].schema;
    expect(thing.properties.parent).toEqual({ $circular: "#/components/schemas/Thing" });
    expect(thing.properties.ext).toEqual({ $ref: "https://example.com/other.json#/Foo" });
  });

  it("returns independent clones for repeated refs, not shared cached objects", () => {
    const spec = {
      a: { $ref: "#/defs/x" },
      b: { $ref: "#/defs/x" },
      defs: { x: { n: 1 } }
    };
    const resolved = resolveSpecRefs(spec) as { a: { n: number }; b: { n: number } };
    expect(resolved.a).toEqual({ n: 1 });
    expect(resolved.a).not.toBe(resolved.b);
    resolved.a.n = 2;
    expect(resolved.b.n).toBe(1);
  });

  it("decodes JSON-pointer escapes (~0, ~1) in ref segments", () => {
    const spec = {
      ref: { $ref: "#/paths/~1a~1b/til~0de" },
      paths: { "/a/b": { "til~de": "found" } }
    };
    expect((resolveSpecRefs(spec) as { ref: string }).ref).toBe("found");
  });

  it("passes through primitives and does not mutate its input", () => {
    expect(resolveSpecRefs(null)).toBeNull();
    expect(resolveSpecRefs(7)).toBe(7);
    const before = JSON.stringify(FIXTURE_SPEC);
    resolveFixture();
    expect(JSON.stringify(FIXTURE_SPEC)).toBe(before);
  });

  it("resolves the REAL super spec: services and a known operation", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const superSpec = JSON.parse(readFileSync(join(here, "..", "specs", "super-spec.json"), "utf8"));
    const manifest = JSON.parse(readFileSync(join(here, "..", "catalog", "manifest.json"), "utf8")) as {
      entries: Array<{ kind: string }>;
    };
    const spec = resolveSpecRefs(superSpec) as {
      paths: Record<string, Record<string, any>>;
    };
    const services = new Set<string>();
    for (const item of Object.values(spec.paths)) {
      for (const op of Object.values(item)) services.add(op["x-service"]);
    }
    expect([...services].sort()).toEqual(["lumenloop", "scout", "skills", "stellarDocs", "stellarOrg"]);
    const qParam = spec.paths["/scout/searchProjects"]!.get.parameters.find((p: { name: string }) => p.name === "q");
    expect(qParam.in).toBe("query");
    expect(spec.paths["/skills/list_skills"]!.get["x-skill-index"].length).toBe(
      manifest.entries.filter((entry) => entry.kind === "skill").length
    );
  });
});
