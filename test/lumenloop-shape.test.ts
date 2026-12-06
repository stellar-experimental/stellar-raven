import { describe, expect, it } from "vitest";
import {
  extractLumenloopNotice,
  filterLumenloopNextTools,
  hasUnverifiedLumenloopMatch,
  lumenloopOutputSchema,
  normalizeLumenloopOutput
} from "../src/adapters/lumenloop-shape.ts";

describe("native Lumenloop schemas and results", () => {
  it("preserves unaffected schemas, including upstream tuple declarations, and row order", () => {
    const schema = { anyOf: [{ type: "array", prefixItems: [] }, { type: "null" }] };
    const data = { documents: [{ id: "a" }, { id: "b" }], total: 2 };
    expect(lumenloopOutputSchema("lumenloop.documents_search", schema)).toBe(schema);
    expect(normalizeLumenloopOutput("lumenloop.documents_search", data)).toEqual(data);
  });

  it("strips mine recursively and removes projects_search candidates while keeping projects_get candidates", () => {
    const searchSchema = {
      anyOf: [
        {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string" }, mine: { type: "object" } },
                required: ["id", "mine"]
              }
            },
            candidates: { type: "array" }
          },
          required: ["items", "candidates"]
        },
        {
          type: "object",
          properties: { items: { type: "array" }, candidates: { type: "array" } },
          required: ["candidates"]
        }
      ]
    };
    const searchBefore = structuredClone(searchSchema);
    expect(lumenloopOutputSchema("lumenloop.projects_search", searchSchema)).toEqual({
      anyOf: [
        {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string" } },
                required: ["id"]
              }
            }
          },
          required: ["items"]
        },
        {
          type: "object",
          properties: { items: { type: "array" } }
        }
      ]
    });
    expect(searchSchema).toEqual(searchBefore);

    const getSchema = {
      type: "object",
      properties: {
        candidates: { type: "array" },
        coverage: {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string" }, mine: { type: "object" } },
                required: ["id", "mine"]
              }
            }
          }
        }
      },
      required: ["candidates"]
    };
    expect(lumenloopOutputSchema("lumenloop.projects_get", getSchema)).toEqual({
      type: "object",
      properties: {
        candidates: { type: "array" },
        coverage: {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string" } },
                required: ["id"]
              }
            }
          }
        }
      },
      required: ["candidates"]
    });
  });

  it("removes caller and placeholder fields from each row shape, including coverage.items, and keeps the input intact", () => {
    const row = { id: "a", mine: { owner: true }, placeholder: { width: 1200, height: 630 } };
    const rows = [row, null, "b", 0, ["c"]];
    const data = {
      items: rows,
      documents: rows,
      item: row,
      document: row,
      similar: { items: rows, total: 5 },
      coverage: { items: rows, total: 2 },
      events: { items: [{ id: "e", mine: { rsvp: true }, placeholder: null }], total: 1 },
      candidates: [{ slug: "public-handle" }]
    };
    const before = structuredClone(data);
    const publicRow = { id: "a" };
    const publicRows = [publicRow, null, "b", 0, ["c"]];
    const publicData = {
      items: publicRows,
      documents: publicRows,
      item: publicRow,
      document: publicRow,
      similar: { items: publicRows, total: 5 },
      coverage: { items: publicRows, total: 2 },
      events: { items: [{ id: "e" }], total: 1 }
    };
    expect(normalizeLumenloopOutput("lumenloop.projects_search", data)).toEqual(publicData);
    expect(normalizeLumenloopOutput("lumenloop.projects_get", data)).toEqual({
      ...publicData,
      candidates: data.candidates
    });
    expect(data).toEqual(before);

    const docSchema = {
      type: "object",
      properties: {
        id: { type: "string" },
        slug: { type: "string" },
        placeholder: { type: ["object", "null"] }
      },
      required: ["id", "placeholder"],
      dependentRequired: {
        id: ["placeholder", "slug"],
        placeholder: ["id"],
        slug: ["placeholder"]
      }
    };
    expect(lumenloopOutputSchema("lumenloop.documents_get", docSchema)).toEqual({
      type: "object",
      properties: { id: { type: "string" }, slug: { type: "string" } },
      required: ["id"],
      dependentRequired: { id: ["slug"] }
    });

    const literalSchema = {
      type: "object",
      const: { id: "x", placeholder: null, mine: { liked: true } },
      enum: [{ id: "x", placeholder: { w: 1 } }, { required: ["placeholder"] }],
      dependencies: { id: ["placeholder", "slug"], placeholder: ["id"] },
      dependentSchemas: {
        const: { type: "object", properties: { id: { type: "string" }, placeholder: { type: "null" } }, required: ["id", "placeholder"] },
        placeholder: { type: "object" }
      }
    };
    expect(lumenloopOutputSchema("lumenloop.documents_get", literalSchema)).toEqual({
      type: "object",
      const: { id: "x" },
      enum: [{ id: "x" }, { required: ["placeholder"] }],
      dependencies: { id: ["slug"] },
      dependentSchemas: {
        const: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }
      }
    });

    const overlappingOneOf = {
      oneOf: [
        { const: { id: "x", placeholder: null } },
        { const: { id: "x", placeholder: "other" } }
      ]
    };
    expect(lumenloopOutputSchema("lumenloop.documents_get", overlappingOneOf)).toEqual({
      anyOf: [{ const: { id: "x" } }, { const: { id: "x" } }]
    });
  });

  it("filters empty.next arrays and nulls disallowed dossier section .next pointers", () => {
    const allowed = new Set(["documents_search", "projects_search", "funding_search"]);
    const data = {
      empty: {
        why: "no_match",
        next: [
          { tool: "documents_search", args: { query: "soroban" } },
          { tool: "projects_readings_list", args: { project: "blend" } },
          { tool: "toString", args: {} },
          null
        ]
      },
      coverage: { items: [], next: { tool: "documents_search", args: { project: "blend" } } },
      fundingRecords: { items: [], next: { tool: "funding_search", args: { project: "blend" } } },
      audits: { items: [], next: { tool: "projects_readings_list", args: { project: "blend" } } },
      repos: { items: [], next: { tool: "toString", args: {} } },
      jobs: { items: [], next: "projects_readings_list" },
      events: { items: [], next: [{ tool: "projects_readings_list", args: {} }] },
      tokens: { items: [], next: null }
    };
    const before = structuredClone(data);
    expect(filterLumenloopNextTools(data, allowed)).toEqual({
      empty: {
        why: "no_match",
        next: [{ tool: "documents_search", args: { query: "soroban" } }]
      },
      coverage: { items: [], next: { tool: "documents_search", args: { project: "blend" } } },
      fundingRecords: { items: [], next: { tool: "funding_search", args: { project: "blend" } } },
      audits: { items: [], next: null },
      repos: { items: [], next: null },
      jobs: { items: [], next: null },
      events: { items: [], next: null },
      tokens: { items: [], next: null }
    });
    expect(data).toEqual(before);

    const alreadyClean = {
      empty: { why: "no_match", next: [{ tool: "documents_search", args: {} }] },
      coverage: { items: [], next: { tool: "documents_search", args: {} } },
      tokens: { items: [], next: null }
    };
    expect(filterLumenloopNextTools(alreadyClean, allowed)).toBe(alreadyClean);
  });

  it("ignores nested row lookalikes when classifying a match", () => {
    const data = { items: [{ match: { via: "words" } }], notice: { items: [{ match: { via: "like" } }] } };
    expect(hasUnverifiedLumenloopMatch("lumenloop.documents_search", data, true)).toBe(false);
  });

  it("reads a top-level notice with a string code and optional text", () => {
    const notice = { code: "words_only", text: "Lexical results only." };
    expect(extractLumenloopNotice({ notice })).toEqual(notice);
    expect(extractLumenloopNotice({ notice: { code: "new", text: 1 } })).toEqual({ code: "new" });
    expect(extractLumenloopNotice({ notice: {} })).toBeUndefined();
    expect(extractLumenloopNotice({ items: [{ notice }] })).toBeUndefined();
  });
});
