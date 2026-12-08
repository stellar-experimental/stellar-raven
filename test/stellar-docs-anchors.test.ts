import { describe, expect, it } from "vitest";
import { sectionAnchor } from "../src/adapters/stellar-docs.ts";

describe("Stellar Docs section anchors", () => {
  it("resolves inline code and custom IDs without deriving a false slug", async () => {
    const path = "/docs/learn/fundamentals/contract-development/authorization";
    expect(await sectionAnchor(path, "When to `require_auth`")).toBe("when-to-require_auth");
    expect(await sectionAnchor(path, "Authorizing Multiple `Address`es")).toBe("authorizing-multiple-addresses");
    expect(await sectionAnchor("/docs/learn/glossary", "Application (app)")).toBe("app");
    expect(await sectionAnchor("/docs/learn/glossary", "Stellar.toml")).toBe("stellar-toml");
    expect(await sectionAnchor("/docs/learn/glossary", "\u200bStellar.toml\u200b")).toBe("stellar-toml");
  });

  it("omits anchors for unknown pages, unknown headings, and ambiguous headings", async () => {
    expect(await sectionAnchor("/docs/missing", "Overview")).toBeUndefined();
    expect(await sectionAnchor("/docs/learn/glossary", "A newly added heading")).toBeUndefined();
    expect(await sectionAnchor("/docs/networks/software-versions", "Software")).toBeUndefined();
    expect(await sectionAnchor("/docs/learn/glossary", "__proto__")).toBeUndefined();
    expect(await sectionAnchor("toString", "Overview")).toBeUndefined();
  });
});
