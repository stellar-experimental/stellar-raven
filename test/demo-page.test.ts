/**
 * Playground page rendering tests (src/demo/page.ts): verifies the CSP sha256 hash
 * matches the inline script and checks rendered HTML against scripts/exposure.mjs (ADR-0003).
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_LOCKED_PAGE_HEADERS, DEMO_PAGE_HEADERS, demoPage } from "../src/demo/page";
import { loadManifest, searchCatalogPage } from "../src/catalog/search";
import { renderPublicHeadMetadata } from "../src/site";
import { assertNoNonExposedRefsInText } from "../scripts/emitted-text-guard.mjs";

const lockedHtml = demoPage({ authenticated: false });
const chatHtml = demoPage({ authenticated: true });

function extractSingleScript(html: string): string {
  const lowerHtml = html.toLowerCase();
  const scriptStart = lowerHtml.indexOf("<script");
  expect(scriptStart).toBeGreaterThanOrEqual(0);
  const openingTagEnd = lowerHtml.indexOf(">", scriptStart);
  expect(openingTagEnd).toBeGreaterThan(scriptStart);
  const closingTagStart = lowerHtml.indexOf("</script>", openingTagEnd + 1);
  expect(closingTagStart).toBeGreaterThan(openingTagEnd);
  expect(lowerHtml.indexOf("<script", closingTagStart + "</script>".length)).toBe(-1);
  return html.slice(openingTagEnd + 1, closingTagStart);
}

describe("demo page CSP", () => {
  it("pins the exact inline script by sha256 for both states (no unsafe-inline for script)", () => {
    for (const [label, html, headers] of [
      ["authenticated", chatHtml, DEMO_PAGE_HEADERS],
      ["locked", lockedHtml, DEMO_LOCKED_PAGE_HEADERS]
    ] as const) {
      const script = extractSingleScript(html);
      const hash = createHash("sha256").update(script, "utf8").digest("base64");
      const csp = headers["content-security-policy"] ?? "";
      expect(csp, label).toContain(`script-src 'sha256-${hash}'`);
      expect(csp, label).not.toContain("unsafe-eval");
      expect(csp.includes("script-src 'unsafe-inline'"), label).toBe(false);
    }
  });

  it("keeps the contract-required directives and headers", () => {
    const csp = DEMO_PAGE_HEADERS["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("style-src 'unsafe-inline'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).not.toContain("font-src data:");
    expect(csp).toContain("img-src 'self' data:");
    expect(DEMO_PAGE_HEADERS["cache-control"]).toBe("no-store");
    expect(DEMO_PAGE_HEADERS["x-robots-tag"]).toBe("noindex");

    const lockedCsp = DEMO_LOCKED_PAGE_HEADERS["content-security-policy"] ?? "";
    expect(lockedCsp).toContain("default-src 'none'");
    expect(lockedCsp).toContain("connect-src 'none'");
    expect(lockedCsp).toContain("style-src 'unsafe-inline'");
    expect(lockedCsp).toContain("font-src 'self'");
    expect(lockedCsp).not.toContain("font-src data:");
    expect(lockedCsp).toContain("img-src 'self' data:");
    expect(DEMO_LOCKED_PAGE_HEADERS["cache-control"]).toBe("no-store");
    expect(DEMO_LOCKED_PAGE_HEADERS["x-robots-tag"]).toBe("noindex");
  });
});

describe("demo page states", () => {
  it("renders navigation links to Home and Docs in both states", () => {
    for (const page of [lockedHtml, chatHtml]) {
      const nav = page.match(/<nav\b[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
      expect(nav).toContain('href="/"');
      expect(nav).toContain('href="/docs"');
    }
  });

  it("sets complete noindex social metadata for the demo URL", () => {
    expect(lockedHtml).toContain(
      renderPublicHeadMetadata({
        title: "Playground · Stellar Raven",
        description: "Try Stellar Raven's live agent playground for Stellar ecosystem questions.",
        path: "/playground",
        noindex: true
      })
    );
  });

  it("locked: sign-in link with pending loader and status region", () => {
    expect(lockedHtml).toContain('href="/playground/login"');
    expect(lockedHtml).toContain('data-pending-label="Signing in…"');
    expect(lockedHtml).toContain('id="signin-status" class="sr-only" role="status" aria-live="polite"');
  });

  it("shows example questions only when authenticated", () => {
    for (const question of [
      "How does RPC report transaction status?",
      "Which wallets support Stellar?",
      "How do I fund a testnet account?"
    ]) {
      expect(chatHtml).toContain(question);
      expect(lockedHtml).not.toContain(question);
    }
  });

  it("authenticated: renders the composer and trace regions", () => {
    expect(chatHtml).toContain('id="composer-form"');
    expect(chatHtml).toContain('id="log" role="log" aria-live="off"');
    expect(chatHtml).toContain('id="jump"');
    expect(chatHtml).toContain('role="status"');
    expect(chatHtml).not.toContain("maxlength=");
    expect(chatHtml).toContain('aria-describedby="composer-count"');
    expect(chatHtml).toContain('<div id="composer-count" class="composer-count"></div>');
  });
});

describe("static example trace is truthful", () => {
  // Recompute the static example trace against the current catalog so drift fails loudly.
  it("sample hits/scores/total match the live engine on the current catalog", () => {
    const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
    const catalog = loadManifest(
      JSON.parse(readFileSync(join(ROOT, "catalog", "manifest.json"), "utf8"))
    );
    const page = searchCatalogPage(catalog, { query: "soroban smart contract deploy", limit: 4 });
    expect(lockedHtml).toContain(`${page.hits.length} of ${page.total} matches`);
    const hitsList = lockedHtml.match(/<ol class="hits">([\s\S]*?)<\/ol>/)?.[1] ?? "";
    const renderedHits = [...hitsList.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, item]) => ({
      id: item!.match(/<span class="hid">([^<]+)<\/span>/)?.[1],
      score: Number(item!.match(/<span class="hscore">([^<]+)<\/span>/)?.[1])
    }));
    expect(renderedHits).toEqual(page.hits.map(({ id, score }) => ({ id, score })));
  });
});

describe("ADR-0003 — no non-exposed refs in emitted page text", () => {
  for (const [state, html] of [
    ["locked", lockedHtml],
    ["authenticated", chatHtml]
  ] as const) {
    it(`${state} page is clean`, () => {
      expect(() => assertNoNonExposedRefsInText(html, `rendered /demo HTML (${state})`)).not.toThrow();
    });
  }
});
