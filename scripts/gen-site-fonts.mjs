/**
 * Regenerate public/fonts/plex-*.woff2 — the self-hosted web fonts served as
 * Cloudflare static assets under `font-src 'self'`.
 *
 *   node scripts/gen-site-fonts.mjs   (or: npm run site:fonts)
 *
 * Type system — the IBM Plex superfamily: Plex Serif for display, Plex Sans for
 * body, Plex Mono for utility/code (one shared skeleton across all three). Each
 * face is the complete latin subset pulled from the Google Fonts css2 API. All
 * three families are OFL-licensed; self-hosting is permitted. Never hand-edit
 * files in public/fonts/ — rerun this instead. Because public/_headers caches
 * /fonts/* as immutable for 1 year, bump filenames here and in src/site.ts if a
 * future regeneration changes font bytes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";

// output filename -> css2 family spec (single static instance each, latin subset)
const FACES = [
  { file: "plex-serif-600.woff2", css: "IBM+Plex+Serif:wght@600" },
  { file: "plex-serif-700.woff2", css: "IBM+Plex+Serif:wght@700" },
  { file: "plex-sans-400.woff2", css: "IBM+Plex+Sans:wght@400" },
  { file: "plex-sans-600.woff2", css: "IBM+Plex+Sans:wght@600" },
  { file: "plex-mono-400.woff2", css: "IBM+Plex+Mono:wght@400" },
  { file: "plex-mono-500.woff2", css: "IBM+Plex+Mono:wght@500" }
];

/**
 * Select the explicit `latin` @font-face subset from a Google Fonts css2 response
 * (matching the `/* latin *\/` block comment or a unicode-range covering U+0000-00FF)
 * and fetch only that single WOFF2 URL. Fails loudly if ambiguous.
 */
export function selectLatinWoff2Url(css, label = "css2") {
  const blocks = [...css.matchAll(/(?:\/\*\s*([a-z0-9-]+)\s*\*\/\s*)?@font-face\s*\{([^}]+)\}/gi)];
  const parsed = blocks
    .map((m) => {
      const subset = m[1]?.trim().toLowerCase() ?? null;
      const body = m[2];
      const urlMatch = body.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/);
      const rangeMatch = body.match(/unicode-range\s*:\s*([^;]+)/i);
      return urlMatch ? { subset, url: urlMatch[1], range: rangeMatch?.[1] ?? "" } : null;
    })
    .filter(Boolean);
  const explicit = parsed.filter((b) => b.subset === "latin");
  const candidates =
    explicit.length > 0
      ? explicit
      : parsed.filter((b) => /\bU\+0000-00FF\b/i.test(b.range));
  if (candidates.length !== 1) {
    throw new Error(`expected exactly 1 latin @font-face in ${label}, found ${candidates.length} (total ${parsed.length})`);
  }
  return candidates[0].url;
}

async function fetchLatinWoff2Bytes(cssSpec) {
  const url = `https://fonts.googleapis.com/css2?family=${cssSpec}`;
  const cssRes = await fetch(url, { headers: { "User-Agent": UA } });
  if (!cssRes.ok) throw new Error(`css2 fetch failed ${cssRes.status} ${cssRes.statusText}: ${url}`);
  const css = await cssRes.text();
  const woff2Url = selectLatinWoff2Url(css, url);
  const res = await fetch(woff2Url);
  if (!res.ok) throw new Error(`woff2 fetch failed ${res.status} ${res.statusText}: ${woff2Url}`);
  return Buffer.from(await res.arrayBuffer());
}

function isDirectExecution() {
  return Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isDirectExecution()) {
  const destDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "fonts");
  mkdirSync(destDir, { recursive: true });
  for (const f of FACES) {
    const bytes = await fetchLatinWoff2Bytes(f.css);
    const dest = join(destDir, f.file);
    writeFileSync(dest, bytes);
    console.error(`  public/fonts/${f.file}: ${bytes.length} bytes`);
  }
  console.log(`wrote ${FACES.length} font files to ${destDir}`);
}
