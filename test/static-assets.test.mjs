import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { Miniflare } from "miniflare";

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "public");

describe("Cloudflare static asset delivery (public/ + public/_headers)", () => {
  it("serves /og.png and /fonts/*.woff2 with exact MIME, cache policies, leaf-only HSTS, 304 conditional support, and alias direct 200", async () => {
    const mf = new Miniflare({
      enableDevRegistry: false,
      workers: [
        {
          config: {
            name: "static-assets-test",
            compatibilityDate: "2026-06-11",
            manifest: {
              mainModule: "worker.js",
              modules: {
                "worker.js": {
                  type: "esm",
                  contents: 'export default { fetch() { return new Response("worker-fallback", { status: 404 }); } };'
                }
              }
            },
            assets: {
              directory: PUBLIC_DIR,
              hasUserWorker: true
            }
          }
        }
      ]
    });
    try {
      const og = await mf.dispatchFetch("https://raven.stellar.org/og.png");
      expect(og.status).toBe(200);
      expect(og.headers.get("content-type")).toBe("image/png");
      expect(og.headers.get("cache-control")).toBe("public, max-age=86400");
      expect(og.headers.get("strict-transport-security")).toBe("max-age=31536000");
      expect(og.headers.get("x-content-type-options")).toBe("nosniff");
      const ogBuf = Buffer.from(await og.arrayBuffer());
      expect(ogBuf.byteLength).toBe(83075);
      expect(createHash("sha256").update(ogBuf).digest("hex")).toBe(
        "b08b3432dfbb69559eaa59f3c30c39a3e42152c7e140e295ed5764a20780ca37"
      );

      const etag = og.headers.get("etag");
      expect(etag).toBeTruthy();
      const notModified = await mf.dispatchFetch("https://raven.stellar.org/og.png", {
        headers: { "if-none-match": etag }
      });
      expect(notModified.status).toBe(304);

      // Asset-first routing intentionally serves /og.png directly (200) on alias hosts too.
      const aliasOg = await mf.dispatchFetch("https://raven.stellar.buzz/og.png", { redirect: "manual" });
      expect(aliasOg.status).toBe(200);
      expect(aliasOg.headers.get("content-type")).toBe("image/png");
      expect(aliasOg.headers.get("strict-transport-security")).toBe("max-age=31536000");

      const font = await mf.dispatchFetch("https://raven.stellar.org/fonts/plex-sans-400.woff2");
      expect(font.status).toBe(200);
      expect(font.headers.get("content-type")).toBe("font/woff2");
      expect(font.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(font.headers.get("strict-transport-security")).toBe("max-age=31536000");
      expect(font.headers.get("x-content-type-options")).toBe("nosniff");
      const fontBuf = Buffer.from(await font.arrayBuffer());
      expect(fontBuf.subarray(0, 4).toString("ascii")).toBe("wOF2");
    } finally {
      await mf.dispose();
    }
  }, 30_000);
});
