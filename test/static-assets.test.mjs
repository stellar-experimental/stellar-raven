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

      // Pin SHA-256 of all six immutable WOFF2 fonts: if font bytes change, filenames MUST bump
      // because public/_headers serves /fonts/* with Cache-Control: public, max-age=31536000, immutable.
      const expectedFontHashes = {
        "plex-mono-400.woff2": "c36f509c0a8f9f85f29cb44bc8701d8a9e0b14c499e77a884f789ead7093a7ac",
        "plex-mono-500.woff2": "a76f53ca6612e7b3828eec2311098675b7f9849ae4169a8bcef6302aec02a6c0",
        "plex-sans-400.woff2": "aedeae141b19622c5599ec884f075b9b58ec3036d069a02350da34e31d56d24b",
        "plex-sans-600.woff2": "2f66ab50ff7e70be314df64d8ec6511f04706438cb7a9d39ff945d1f74e19569",
        "plex-serif-600.woff2": "d8bf89a58f34027c1ee0b24d4bd66f19a782887980e3ce149519c2c527cac3ce",
        "plex-serif-700.woff2": "8d256fda8c12db0d7bbde004f3e844ba23cfaa3e764880b24056d6f0b79d70dd"
      };
      for (const [file, sha256] of Object.entries(expectedFontHashes)) {
        const font = await mf.dispatchFetch(`https://raven.stellar.org/fonts/${file}`);
        expect(font.status, file).toBe(200);
        expect(font.headers.get("content-type"), file).toBe("font/woff2");
        expect(font.headers.get("cache-control"), file).toBe("public, max-age=31536000, immutable");
        expect(font.headers.get("strict-transport-security"), file).toBe("max-age=31536000");
        expect(font.headers.get("x-content-type-options"), file).toBe("nosniff");
        const fontBuf = Buffer.from(await font.arrayBuffer());
        expect(fontBuf.subarray(0, 4).toString("ascii"), file).toBe("wOF2");
        expect(createHash("sha256").update(fontBuf).digest("hex"), file).toBe(sha256);
      }
    } finally {
      await mf.dispose();
    }
  }, 30_000);
});
