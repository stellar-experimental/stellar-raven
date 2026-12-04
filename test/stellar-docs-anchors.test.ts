import { describe, expect, it } from "vitest";
import { sectionAnchor } from "../src/adapters/stellar-docs.ts";

describe("Stellar Docs section anchors", () => {
  it("resolves inline code and custom IDs without deriving a false slug", () => {
    const path = "/docs/learn/fundamentals/contract-development/authorization";
    expect(sectionAnchor(path, "When to `require_auth`")).toBe("when-to-require_auth");
    expect(sectionAnchor(path, "Authorizing Multiple `Address`es")).toBe("authorizing-multiple-addresses");
    expect(sectionAnchor("/docs/learn/glossary", "Application (app)")).toBe("app");
    expect(sectionAnchor("/docs/learn/glossary", "Stellar.toml")).toBe("stellar-toml");
    expect(sectionAnchor("/docs/learn/glossary", "\u200bStellar.toml\u200b")).toBe("stellar-toml");
  });

  it("omits anchors for unknown pages, unknown headings, and ambiguous headings", () => {
    expect(sectionAnchor("/docs/missing", "Overview")).toBeUndefined();
    expect(sectionAnchor("/docs/learn/glossary", "A newly added heading")).toBeUndefined();
    expect(sectionAnchor("/docs/networks/software-versions", "Software")).toBeUndefined();
    expect(sectionAnchor("/docs/learn/glossary", "__proto__")).toBeUndefined();
    expect(sectionAnchor("toString", "Overview")).toBeUndefined();
  });
});
