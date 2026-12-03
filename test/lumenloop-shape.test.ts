import { describe, expect, it } from "vitest";
import {
  hasUnverifiedLumenloopMatch,
  extractLumenloopNotice,
  lumenloopInputSchema,
  lumenloopOutputSchema,
  normalizeLumenloopOutput
} from "../src/adapters/lumenloop-shape.ts";

describe("native Lumenloop schemas and results", () => {
  it("preserves schemas, including upstream tuple declarations, and row order", () => {
    const schema = { anyOf: [{ type: "array", prefixItems: [] }, { type: "null" }] };
    const data = { documents: [{ id: "a" }, { id: "b" }], total: 2 };
    expect(lumenloopInputSchema("lumenloop.documents_search", schema)).toBe(schema);
    expect(lumenloopOutputSchema("lumenloop.documents_search", schema)).toBe(schema);
    expect(normalizeLumenloopOutput("lumenloop.documents_search", data)).toEqual(data);
  });

  it("removes caller fields from each row shape and keeps the input intact", () => {
    const row = { id: "a", mine: { owner: true } };
    const rows = [row, null, "b", 0, ["c"]];
    const data = { items: rows, documents: rows, item: row, document: row,
      similar: { items: rows, total: 5 }, candidates: [{ slug: "public-handle" }] };
    const before = structuredClone(data);
    const publicRow = { id: "a" };
    const publicRows = [publicRow, null, "b", 0, ["c"]];
    const publicData = { items: publicRows, documents: publicRows, item: publicRow, document: publicRow,
      similar: { items: publicRows, total: 5 } };
    expect(normalizeLumenloopOutput("lumenloop.projects_search", data)).toEqual(publicData);
    expect(normalizeLumenloopOutput("lumenloop.projects_get", data)).toEqual({ ...publicData, candidates: data.candidates });
    expect(data).toEqual(before);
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
