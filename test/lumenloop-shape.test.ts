import { describe, expect, it } from "vitest";
import {
  extractLumenloopMatchVias,
  extractLumenloopNotice,
  lumenloopInputSchema,
  lumenloopOutputSchema,
  normalizeLumenloopOutput
} from "../src/adapters/lumenloop-shape.ts";

describe("native Lumenloop schemas and results", () => {
  it("preserves schemas, including upstream tuple declarations, and row order verbatim", () => {
    const schema = { anyOf: [{ type: "array", prefixItems: [] }, { type: "null" }] };
    const data = { documents: [{ id: "a" }, { id: "b" }], total: 2 };
    expect(lumenloopInputSchema("lumenloop.documents_search", schema)).toBe(schema);
    expect(lumenloopOutputSchema("lumenloop.documents_search", schema)).toBe(schema);
    expect(normalizeLumenloopOutput("lumenloop.documents_search", data)).toBe(data);
  });

  it("collects string match modes from both row lists, excluding nested payload lookalikes", () => {
    const data = {
      documents: [{ match: { via: "words" } }, null, { match: { via: 1 } }],
      items: [{ match: { via: "meaning" } }, { match: { via: "like" } }, { match: { via: "words" } }],
      notice: { items: [{ match: { via: "other" } }] }
    };
    expect(extractLumenloopMatchVias(data)).toEqual(new Set(["words", "meaning", "like"]));
    expect(extractLumenloopMatchVias(null).size).toBe(0);
  });

  it("reads a top-level notice with a string code and optional text", () => {
    const notice = { code: "words_only", text: "Lexical results only." };
    expect(extractLumenloopNotice({ notice })).toEqual(notice);
    expect(extractLumenloopNotice({ notice: { code: "new", text: 1 } })).toEqual({ code: "new" });
    expect(extractLumenloopNotice({ notice: {} })).toBeUndefined();
    expect(extractLumenloopNotice({ items: [{ notice }] })).toBeUndefined();
  });
});
