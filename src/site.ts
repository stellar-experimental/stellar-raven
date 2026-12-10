/**
 * Server-rendered public pages: `/` (landing), `/authorize` (OAuth consent), `/terms`, and `/docs`.
 * Strict CSP (`font-src 'self'`, `img-src data:`) with static WOFF2 fonts in `public/fonts/`. `/` runs inline JS;
 * `/authorize` runs only a SHA-256 hash-pinned static submit-feedback script (no `'unsafe-inline'`);
 * `/terms` and `/docs` stay script-free.
 */
import { escapeHtml } from "./html";
import { CONSENT_GLOBE_PNG_BASE64 } from "./consent-globe";
import { CATALOG_COUNTS } from "./mcp/family-text";
import { USAGE_RETENTION_MONTHS } from "./auth/retention";
import { HOST } from "./hosts";

const MCP_ENDPOINT = "https://raven.stellar.org/mcp";
export const OG_IMAGE = "https://raven.stellar.org/og.png";

// Orange raven/star mark — reads as both a bird in flight and a four-point
// stellar spark. Inline SVG data URI (favicon) + raw path (in-page marks).
const RAVEN_PATH =
  "M2 14C8 13 10 9 12 4C14 9 16 13 22 14C16 14 13 16 12 20C11 16 8 14 2 14Z";
export const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='" +
  RAVEN_PATH +
  "' fill='%23ff5500'/%3E%3C/svg%3E";

export function ravenSvg(cls: string): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${RAVEN_PATH}"/></svg>`;
}

// ---------------------------------------------------------------------------
// Design system
// ---------------------------------------------------------------------------

function face(family: string, weight: number, path: string): string {
  return (
    `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;` +
    `src:url(${path}) format('woff2')}`
  );
}

export const FONT_FACE =
  face("IBM Plex Serif", 600, "/fonts/plex-serif-600.woff2") +
  face("IBM Plex Serif", 700, "/fonts/plex-serif-700.woff2") +
  face("IBM Plex Sans", 400, "/fonts/plex-sans-400.woff2") +
  face("IBM Plex Sans", 600, "/fonts/plex-sans-600.woff2") +
  face("IBM Plex Mono", 400, "/fonts/plex-mono-400.woff2") +
  face("IBM Plex Mono", 500, "/fonts/plex-mono-500.woff2");

export const TOKENS = `:root{
  --bg:#0e150d; --green:#151f14; --green-2:#182617;
  --orange:#ff5500; --orange-2:#ff7a33; --orange-soft:rgba(255,85,0,.13);
  --fog:#eef0e2; --dim:#9aa890; --ash:#71806a;
  --line:rgba(238,240,226,.12); --line-2:rgba(238,240,226,.22);
  --display:'IBM Plex Serif',Georgia,'Times New Roman',serif;
  --sans:'IBM Plex Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  --mono:'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  --maxw:1200px;
}`;

export const BASE = `
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--fog);font-family:var(--sans);
  font-size:16px;line-height:1.6;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
  min-height:100vh;overflow-x:hidden}
a{color:inherit;text-decoration:none}
.wrap{max-width:var(--maxw);margin:0 auto;padding:0 32px;position:relative;z-index:2}
::selection{background:var(--orange);color:#180a00}

/* the live dither globe — fixed full-bleed canvas + a green fallback under it */
.stage{position:fixed;inset:0;z-index:0;background:var(--green)}
#gl{position:absolute;inset:0;width:100%;height:100%;display:block}
body.no-gl #gl{display:none}
body.no-gl .stage{background:
  radial-gradient(60% 60% at 12% 108%,rgba(255,85,0,.5),rgba(255,85,0,.06) 45%,transparent 66%),var(--green)}
/* legibility scrim: darken the RIGHT column where the copy lives; let the globe
   breathe on the lower-left */
.scrim{position:fixed;inset:0;z-index:1;pointer-events:none;
  background:
    radial-gradient(74% 66% at 84% 44%,rgba(14,21,13,.92),rgba(14,21,13,.55) 44%,transparent 72%),
    linear-gradient(180deg,rgba(14,21,13,.6),transparent 20%),
    radial-gradient(120% 90% at 100% 0%,rgba(255,85,0,.05),transparent 55%)}

.eyebrow{display:inline-flex;align-items:center;gap:12px;font-family:var(--mono);font-size:12px;
  font-weight:500;letter-spacing:.22em;text-transform:uppercase;color:var(--dim)}
.eyebrow .live{display:inline-flex;align-items:center;gap:7px;color:var(--orange)}
.eyebrow .dot{width:7px;height:7px;border-radius:50%;background:var(--orange);
  box-shadow:0 0 0 0 rgba(255,85,0,.7);animation:pulse 2.4s ease-out infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(255,85,0,.55)}70%{box-shadow:0 0 0 10px rgba(255,85,0,0)}100%{box-shadow:0 0 0 0 rgba(255,85,0,0)}}

/* ---- shared top bar ---- */
.top{position:relative;z-index:5}
.top-in{display:flex;align-items:center;height:92px}
.brand{display:flex;align-items:center;gap:14px}
.brand .rv{width:34px;height:34px;fill:var(--orange);flex:none;filter:drop-shadow(0 0 16px rgba(255,85,0,.55))}
.brand .wm{display:flex;flex-direction:column;line-height:1}
.brand .wm b{font-family:var(--display);font-weight:600;font-size:25px;letter-spacing:-.015em;color:var(--fog)}
.brand .wm i{font-family:var(--mono);font-style:normal;font-size:11px;font-weight:500;letter-spacing:.24em;
  text-transform:uppercase;color:var(--dim);margin-top:5px}
.top-nav{margin-left:auto;display:flex;align-items:center;gap:10px}
.top-nav .btn-ghost{padding:9px 15px;font-size:12px}

/* ---- buttons ---- */
.btn{display:inline-flex;align-items:center;gap:9px;font-family:var(--sans);font-weight:600;
  font-size:15px;padding:13px 20px;border-radius:12px;border:1px solid transparent;cursor:pointer;
  line-height:1;white-space:nowrap;transition:transform .15s ease,box-shadow .2s,background .2s,color .2s,border-color .2s}
.btn:active{transform:translateY(1px)}
.btn-primary{background:var(--orange);color:#180a00;box-shadow:0 12px 36px -12px rgba(255,85,0,.8)}
.btn-primary:hover{background:var(--orange-2);box-shadow:0 16px 44px -12px rgba(255,85,0,.95);transform:translateY(-2px)}
.btn-ghost{background:transparent;color:var(--dim);border-color:var(--line-2);font-family:var(--mono);
  font-weight:500;font-size:11px;letter-spacing:.02em;padding:8px 13px;border-radius:9px}
.btn-ghost:hover{border-color:var(--orange);color:var(--fog)}
.btn-outline{background:transparent;color:var(--fog);border-color:var(--line-2)}
.btn-outline:hover{border-color:var(--orange);color:var(--orange);transform:translateY(-2px)}
.btn:focus-visible,a:focus-visible,button:focus-visible{outline:2px solid var(--orange);outline-offset:3px}
@keyframes spin{to{transform:rotate(360deg)}}
.btn-spin{display:none;width:14px;height:14px;flex:none;border-radius:50%;
  border:2px solid currentColor;border-right-color:transparent;
  animation:spin .75s linear infinite}
.btn.is-loading{cursor:progress}
.btn.is-loading .btn-spin{display:inline-block}
.btn.is-loading .btn-icon{display:none}
.btn.is-loading:hover,.btn.is-loading:active{transform:none}
.btn-primary.is-loading:hover{background:var(--orange);box-shadow:0 12px 36px -12px rgba(255,85,0,.8)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;
  clip-path:inset(50%);white-space:nowrap;border:0}

/* ---- hero: copy in a right-aligned column, clear of the globe ---- */
.hero{position:relative;min-height:calc(100vh - 92px);display:flex;flex-direction:column;
  justify-content:center;padding:32px 0 60px}
.hero-in{max-width:700px;margin-left:auto}
h1.title{font-family:var(--display);font-weight:700;margin:22px 0 0;line-height:.98;
  font-size:clamp(52px,8vw,104px);letter-spacing:-.025em;color:var(--fog)}
h1.title .r{color:var(--orange);text-shadow:0 0 40px rgba(255,85,0,.35)}
.lede{font-size:clamp(16px,1.7vw,19px);color:var(--fog);opacity:.94;max-width:46ch;margin:24px 0 0;line-height:1.6}
.lede b{font-weight:600}
.lede code{font-family:var(--mono);font-size:.85em;font-weight:500;color:var(--orange);background:var(--orange-soft);
  border:1px solid rgba(255,85,0,.24);padding:1px 6px;border-radius:6px;white-space:nowrap}

/* ---- connect panel (the CTA) ---- */
.connect{margin-top:34px;border:1px solid var(--line-2);border-radius:16px;overflow:hidden;
  background:linear-gradient(180deg,rgba(24,38,23,.74),rgba(14,21,13,.7));
  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
  box-shadow:0 30px 70px -34px rgba(0,0,0,.75),inset 0 1px 0 rgba(238,240,226,.05)}
.connect-head{display:flex;align-items:center;gap:11px;padding:16px 18px;border-bottom:1px solid var(--line)}
.connect-head .h{font-family:var(--sans);font-weight:600;font-size:14px;color:var(--fog)}
.connect-head .end{margin-left:auto;font-family:var(--mono);font-size:12px;color:var(--dim);
  display:flex;align-items:center;gap:8px}
.connect-head .end .rv{width:15px;height:15px;fill:var(--orange)}
.connect-head .end b{color:var(--orange);font-weight:500}
/* client tabs: cut from the terminal's own material and joined to it (active tab
   shares the term fill, drops its bottom border, and overlaps the term's top edge
   by 1px so there's no seam). Strip is inset past the term's rounded corner. */
.tabs{display:flex;gap:3px;overflow-x:auto;overflow-y:hidden;touch-action:pan-x;overscroll-behavior-x:contain;
  padding:14px 12px 0 24px;scrollbar-width:none;position:relative;z-index:1}
.tabs::-webkit-scrollbar{display:none}
.tab{font-family:var(--mono);font-size:12px;font-weight:500;padding:8px 15px 11px;border:1px solid transparent;
  border-bottom:0;border-radius:10px 10px 0 0;color:var(--dim);cursor:pointer;white-space:nowrap;
  background:transparent;position:relative;transition:color .15s,background .15s,border-color .15s}
.tab:hover{color:var(--fog);background:rgba(238,240,226,.045)}
.tab.active{color:var(--orange);background:rgba(6,10,6,.82);border-color:var(--line);margin-bottom:-1px;z-index:3}
.term{position:relative;margin:0 12px 12px;border:1px solid var(--line);border-radius:12px;background:rgba(6,10,6,.82);overflow:hidden}
.term-bar{display:flex;align-items:center;gap:7px;padding:11px 14px;border-bottom:1px solid var(--line)}
.tl{width:10px;height:10px;border-radius:50%}.tl.r{background:#ff5f57}.tl.y{background:#febc2e}.tl.g{background:#28c840}
.term-name{margin-left:8px;font-family:var(--mono);font-size:11.5px;color:var(--ash)}
.term-copy{margin-left:auto}
.panel{display:none}.panel.active{display:block}
pre.code{margin:0;padding:16px 18px;font-family:var(--mono);font-size:12.5px;line-height:1.72;
  color:#d3dac8;white-space:pre;overflow-x:auto;overflow-y:hidden;touch-action:pan-x;overscroll-behavior-x:contain}
pre.code .c{color:var(--ash);font-style:italic}
pre.code .p{color:var(--fog)}
pre.code .s{color:var(--orange-2)}
pre.code .k{color:#93d6a6}
.connect-foot{display:flex;flex-wrap:wrap;gap:6px 18px;padding:4px 18px 12px;font-family:var(--sans);
  font-size:12.5px;color:var(--dim)}
.connect-foot .tk{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.connect-foot .tk::before{content:"✓";color:var(--orange);font-weight:600}
.connect-foot b{color:var(--fog);font-weight:600}
.connect-legal{padding:0 18px 16px;font-family:var(--sans);font-size:11.5px;color:var(--ash);line-height:1.55}
.connect-legal a{color:var(--dim);text-decoration:underline;text-underline-offset:2px}
.connect-legal a:hover{color:var(--orange)}
.copied{color:var(--orange)!important;border-color:var(--orange)!important}

/* ---- below-the-fold sections: frosted-glass field over the globe ---- */
/* Two layers ramping in together over ~155px: a light dark wash (never fully
   opaque, so the dither keeps glowing through) and a masked backdrop blur that
   melts the dots into soft fog before any content appears. */
.below{position:relative;z-index:2;
  background:linear-gradient(180deg,transparent,
    rgba(14,21,13,.2) 30px,rgba(14,21,13,.42) 60px,rgba(14,21,13,.58) 90px,
    rgba(14,21,13,.68) 120px,rgba(14,21,13,.72) 155px)}
.below::before{content:"";position:absolute;inset:0;pointer-events:none;
  backdrop-filter:blur(10px) saturate(.9);-webkit-backdrop-filter:blur(10px) saturate(.9);
  mask-image:linear-gradient(180deg,transparent,#000 150px);
  -webkit-mask-image:linear-gradient(180deg,transparent,#000 150px)}
.below>*{position:relative;z-index:1}
/* no backdrop-filter support -> the sharp dither would sit right behind copy;
   fall back to the near-opaque field */
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
  .below{background:linear-gradient(180deg,transparent,
    rgba(14,21,13,.32) 30px,rgba(14,21,13,.6) 60px,rgba(14,21,13,.8) 90px,
    rgba(14,21,13,.92) 120px,rgba(14,21,13,.96) 155px)}
  footer{background:rgba(14,21,13,.96)}
}
.sec{max-width:980px;margin:0 auto;padding:72px 32px 8px}
.sec .eyebrow{margin-bottom:14px}
.sec h2{font-family:var(--display);font-weight:700;font-size:clamp(30px,4vw,44px);line-height:1.08;
  letter-spacing:-.02em;color:var(--fog);margin:0}
.sec .sub{font-size:16px;color:var(--dim);max-width:62ch;margin:16px 0 0;line-height:1.65}
.sec .sub b{color:var(--fog);font-weight:600}

/* stat strip — the numbers ARE the social proof */
.stats{display:flex;flex-wrap:wrap;gap:10px 0;justify-content:center;max-width:980px;margin:0 auto;
  padding:120px 32px 0;font-family:var(--mono);font-size:13px;color:var(--dim)}
.stats .st{display:flex;align-items:baseline;gap:8px;padding:0 22px;border-left:1px solid var(--line)}
.stats .st:first-child{border-left:0}
.stats b{color:var(--orange);font-weight:500;font-size:17px}

/* bento of the four pillars */
.bento{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:34px}
.cell{border:1px solid var(--line);border-radius:16px;padding:22px 24px;
  background:linear-gradient(180deg,rgba(24,38,23,.72),rgba(14,21,13,.6))}
.cell .tag{font-family:var(--mono);font-size:11px;font-weight:500;letter-spacing:.2em;
  text-transform:uppercase;color:var(--orange)}
.cell h3{font-family:var(--display);font-weight:600;font-size:21px;letter-spacing:-.01em;
  color:var(--fog);margin:10px 0 8px}
.cell p{font-size:14px;color:var(--dim);margin:0 0 16px;line-height:1.6}
.chips{display:flex;flex-wrap:wrap;gap:7px}
.chip{font-family:var(--mono);font-size:11.5px;color:var(--dim);border:1px solid var(--line);
  border-radius:999px;padding:4px 11px;white-space:nowrap}
.chip.hot{color:var(--orange);border-color:rgba(255,85,0,.3);background:var(--orange-soft)}

/* convergence strip — many sources, one wire, your agent */
.flow{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:10px 14px;
  margin:26px 0 0;font-family:var(--mono);font-size:12.5px;color:var(--ash)}
.flow .fnode{border:1px solid var(--line);border-radius:8px;padding:6px 12px;color:var(--dim)}
.flow .fnode.hub{color:var(--orange);border-color:rgba(255,85,0,.4);background:var(--orange-soft);
  display:inline-flex;align-items:center;gap:7px}
.flow .fnode.hub .rv{width:13px;height:13px;fill:var(--orange)}
.flow .farrow{color:var(--orange);letter-spacing:-.06em}

/* one vs many */
.vs{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:34px}
.vs .col{border:1px solid var(--line);border-radius:16px;padding:22px 24px;
  background:linear-gradient(180deg,rgba(24,38,23,.5),rgba(14,21,13,.45))}
.vs .col.win{border-color:rgba(255,85,0,.36);
  background:linear-gradient(180deg,rgba(24,38,23,.8),rgba(14,21,13,.7));
  box-shadow:0 26px 60px -34px rgba(255,85,0,.35)}
.vs h3{font-family:var(--mono);font-size:11.5px;font-weight:500;letter-spacing:.2em;
  text-transform:uppercase;color:var(--ash);margin:0 0 14px}
.vs .col.win h3{color:var(--orange)}
.vs ul{list-style:none;margin:0;padding:0}
.vs li{display:flex;gap:12px;align-items:baseline;padding:9px 0;font-size:14px;color:var(--dim);line-height:1.55;
  border-top:1px solid var(--line)}
.vs li:first-child{border-top:0}
.vs li::before{content:"×";color:var(--ash);font-weight:600}
.vs .col.win li{color:var(--fog)}
.vs .col.win li::before{content:"✓";color:var(--orange)}
.vs li b{color:var(--fog);font-weight:600}

/* under-the-hood footnote for the technical crowd */
.hood{margin:26px 0 0;font-family:var(--mono);font-size:12.5px;color:var(--ash);line-height:1.7;
  max-width:74ch}
.hood code{color:var(--orange);background:var(--orange-soft);border:1px solid rgba(255,85,0,.24);
  padding:1px 6px;border-radius:6px;font-size:.95em}

/* closing CTA */
.cta-row{display:flex;align-items:center;justify-content:center;gap:22px;flex-wrap:wrap;
  max-width:980px;margin:0 auto;padding:58px 32px 74px;text-align:center}
.cta-row .line{font-family:var(--display);font-weight:600;font-size:clamp(21px,2.6vw,27px);
  letter-spacing:-.015em;color:var(--fog)}

/* ---- footer: the last row of the same frosted field — flush against .below
   (no margin) with only a hairline rule between ---- */
footer{position:relative;z-index:2;border-top:1px solid var(--line);padding:26px 0 34px;
  background:rgba(14,21,13,.72);
  backdrop-filter:blur(10px) saturate(.9);-webkit-backdrop-filter:blur(10px) saturate(.9)}
.foot{display:flex;flex-wrap:wrap;gap:14px 26px;align-items:center;justify-content:space-between}
/* #7b8971 is --ash lifted to 5.0:1 against the footer field (#0e150d composite)
   — WCAG AA needs 4.5:1 and plain --ash measured 4.41:1 (axe). Same hue family. */
.foot .l{font-family:var(--mono);font-size:12px;color:#7b8971;text-shadow:0 1px 3px rgba(14,21,13,.9)}
.foot .l b{color:var(--dim);font-weight:400}
.foot-links{display:flex;gap:24px}
.foot-links a{font-family:var(--mono);font-size:12px;color:var(--dim);text-shadow:0 1px 3px rgba(14,21,13,.9)}
.foot-links a:hover{color:var(--orange)}

@media (max-width:820px){
  .wrap{padding:0 22px}
  .top-in{height:74px}
  .brand .rv{width:28px;height:28px}
  .brand .wm b{font-size:21px}
  .hero{min-height:auto;padding:18px 0 40px}
  .hero-in{max-width:100%;margin-left:0}
  h1.title{font-size:clamp(44px,13vw,68px)}
  .scrim{background:
    linear-gradient(180deg,var(--bg) 4%,rgba(14,21,13,.9) 40%,rgba(14,21,13,.6) 58%,rgba(14,21,13,.3) 76%,rgba(14,21,13,.55))}
  .connect-head .end{display:none}
  .sec{padding:52px 22px 6px}
  .below{background:linear-gradient(180deg,transparent,
    rgba(14,21,13,.26) 35px,rgba(14,21,13,.48) 70px,rgba(14,21,13,.64) 105px,rgba(14,21,13,.72) 140px)}
  .below::before{mask-image:linear-gradient(180deg,transparent,#000 130px);
    -webkit-mask-image:linear-gradient(180deg,transparent,#000 130px)}
  .stats{padding:110px 22px 0}
  .stats .st{padding:0 14px}
  .bento,.vs{grid-template-columns:1fr}
  .foot-links{flex-wrap:wrap;gap:12px 20px}
  .cta-row{padding:44px 22px 58px}
}
@media (max-width:480px){
  .brand .wm{display:none}
  .top-nav{gap:7px}
  .top-nav .btn-ghost{padding:9px 11px}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.btn.is-loading .btn-spin{display:none}}
`;

// ---------------------------------------------------------------------------
// WebGL2 dither-sphere shader — hand-written port of Paper's `sphere` +
// 4x4 Bayer ordered dithering. Two colors only (back = green, front = orange),
// a rotating light, pixelated to `PXSIZE` cells.
// ---------------------------------------------------------------------------

const VERT = `#version 300 es
in vec2 a;
void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_scale;
uniform vec2 u_offset;
uniform float u_px;
uniform vec3 u_back;
uniform vec3 u_front;
out vec4 o;
const float bayer[16] = float[16](
  0.0, 8.0, 2.0, 10.0,
  12.0, 4.0, 14.0, 6.0,
  3.0, 11.0, 1.0, 9.0,
  15.0, 7.0, 13.0, 5.0);
void main(){
  vec2 fc = gl_FragCoord.xy;
  vec2 cell = floor(fc / u_px);
  vec2 px = (cell + 0.5) * u_px;
  float m = min(u_res.x, u_res.y);
  vec2 uv = (px - 0.5 * u_res) / m;
  uv /= u_scale;
  uv -= u_offset;
  vec2 sUV = uv * 2.0;
  float d = 1.0 - dot(sUV, sUV);
  vec3 pos = vec3(sUV, sqrt(max(0.0, d)));
  float t = 0.5 * u_time;
  vec3 lp = normalize(vec3(cos(1.5 * t), 0.8, sin(1.25 * t)));
  float shape = max(0.0, dot(lp, pos)) * step(0.0, d);
  int bx = int(mod(cell.x, 4.0));
  int by = int(mod(cell.y, 4.0));
  float thr = bayer[by * 4 + bx] / 16.0;
  float on = step(thr, shape - 0.0008);
  vec3 col = mix(u_back, u_front, on);
  o = vec4(col, 1.0);
}`;

// Tuning knobs for the globe (bottom-left, large). Kept together to nudge.
const GL_TUNE = {
  speed: 0.56,
  scale: 1.72,
  offX: -0.36,
  offY: -0.46,
  px: 3.0
};

const SCRIPT = `
(function(){
  var cv = document.getElementById('gl');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var gl = cv && cv.getContext ? cv.getContext('webgl2', {antialias:false, alpha:false, powerPreference:'low-power'}) : null;
  if(!gl){ document.body.classList.add('no-gl'); }
  else {
    var VS = ${JSON.stringify(VERT)};
    var FS = ${JSON.stringify(FRAG)};
    var speed = ${GL_TUNE.speed}, scale = ${GL_TUNE.scale}, offX = ${GL_TUNE.offX}, offY = ${GL_TUNE.offY}, PX = ${GL_TUNE.px};
    function mk(t, s){ var o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }
    var prog = gl.createProgram();
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog, gl.LINK_STATUS)){ document.body.classList.add('no-gl'); }
    else {
      gl.useProgram(prog);
      var buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
      var la = gl.getAttribLocation(prog, 'a');
      gl.enableVertexAttribArray(la);
      gl.vertexAttribPointer(la, 2, gl.FLOAT, false, 0, 0);
      var uRes = gl.getUniformLocation(prog, 'u_res');
      var uTime = gl.getUniformLocation(prog, 'u_time');
      var uScale = gl.getUniformLocation(prog, 'u_scale');
      var uOff = gl.getUniformLocation(prog, 'u_offset');
      var uPx = gl.getUniformLocation(prog, 'u_px');
      gl.uniform3f(gl.getUniformLocation(prog, 'u_back'), 0.082, 0.122, 0.078);
      gl.uniform3f(gl.getUniformLocation(prog, 'u_front'), 1.0, 0.333, 0.0);
      gl.uniform1f(uScale, scale);
      gl.uniform2f(uOff, offX, offY);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      function resize(){
        var w = cv.clientWidth, h = cv.clientHeight;
        cv.width = Math.max(1, Math.round(w * dpr));
        cv.height = Math.max(1, Math.round(h * dpr));
        gl.viewport(0, 0, cv.width, cv.height);
        gl.uniform2f(uRes, cv.width, cv.height);
        gl.uniform1f(uPx, PX * dpr);
      }
      window.addEventListener('resize', resize);
      resize();
      var start = null;
      function frame(now){
        if(start === null) start = now;
        gl.uniform1f(uTime, (now - start) / 1000 * speed);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if(!reduce) requestAnimationFrame(frame);
      }
      if(reduce){ gl.uniform1f(uTime, 5.2); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      else requestAnimationFrame(frame);
    }
  }
  // ---- tabs + copy ----
  function activate(tab){
    var name = tab.getAttribute('data-tab');
    var tabs = document.querySelectorAll('.tab');
    for(var i=0;i<tabs.length;i++) tabs[i].classList.remove('active');
    tab.classList.add('active');
    var panels = document.querySelectorAll('.panel');
    for(var j=0;j<panels.length;j++) panels[j].classList.toggle('active', panels[j].getAttribute('data-panel') === name);
  }
  function flash(btn){
    var orig = btn.getAttribute('data-label') || btn.textContent;
    btn.setAttribute('data-label', orig);
    btn.textContent = 'Copied';
    btn.classList.add('copied');
    setTimeout(function(){ btn.textContent = orig; btn.classList.remove('copied'); }, 1400);
  }
  document.addEventListener('click', function(e){
    var t = e.target.closest ? e.target.closest('[data-tab]') : null;
    if(t){ activate(t); return; }
    var c = e.target.closest ? e.target.closest('[data-copy]') : null;
    if(c){
      var el = document.querySelector(c.getAttribute('data-copy'));
      if(el && navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(el.innerText).then(function(){ flash(c); }, function(){});
      }
      return;
    }
  });
})();
`;

// ---------------------------------------------------------------------------
// Page shells
// ---------------------------------------------------------------------------

export const OG_ALT =
  "Stellar Raven — Stellar docs and ecosystem context, one connection. A Bayer-dithered orange globe " +
  "beside the endpoint raven.stellar.org/mcp.";

export function renderPublicHeadMetadata(args: {
  title: string;
  description: string;
  path: string;
  noindex: boolean;
}): string {
  const title = escapeHtml(args.title);
  const description = escapeHtml(args.description);
  const canonicalUrl = escapeHtml(`https://${HOST}${args.path}`);
  const imageUrl = escapeHtml(OG_IMAGE);
  const imageAlt = escapeHtml(OG_ALT);
  const favicon = escapeHtml(FAVICON);

  return `<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title}</title>
<meta name="description" content="${description}"/>
${args.noindex ? `<meta name="robots" content="noindex"/>\n` : ""}<meta name="theme-color" content="#0e150d"/>
<meta name="color-scheme" content="dark"/>
<meta property="og:type" content="website"/>
<meta property="og:title" content="${title}"/>
<meta property="og:description" content="${description}"/>
<meta property="og:image" content="${imageUrl}"/>
<meta property="og:image:width" content="1200"/>
<meta property="og:image:height" content="630"/>
<meta property="og:image:type" content="image/png"/>
<meta property="og:image:alt" content="${imageAlt}"/>
<meta property="og:url" content="${canonicalUrl}"/>
<meta property="og:site_name" content="Stellar Raven"/>
<meta property="og:locale" content="en_US"/>
<meta name="twitter:card" content="summary_large_image"/>
<meta name="twitter:title" content="${title}"/>
<meta name="twitter:description" content="${description}"/>
<meta name="twitter:image" content="${imageUrl}"/>
<meta name="twitter:image:alt" content="${imageAlt}"/>
<link rel="icon" href="${favicon}"/>
<link rel="apple-touch-icon" href="${favicon}"/>
<link rel="canonical" href="${canonicalUrl}"/>`;
}

function head(
  title: string,
  description: string,
  css: string,
  headExtra: string = "",
  noindex: boolean = false,
  path: string = "/"
): string {
  return `<!doctype html><html lang="en"><head>
${renderPublicHeadMetadata({ title, description, path, noindex })}
<style>${FONT_FACE}${TOKENS}${css}</style>${headExtra}
</head><body>`;
}

// ---------------------------------------------------------------------------
// Landing page
// ---------------------------------------------------------------------------

const CLIENTS: Array<{ id: string; name: string; term: string; code: string }> = [
  {
    id: "cc",
    name: "Claude Code",
    term: "terminal",
    code:
      `<span class="c"># add the remote server over HTTP, then authorize</span>\n` +
      `<span class="p">claude</span> mcp add --transport http <span class="s">stellar-raven</span> <span class="p">\\</span>\n` +
      `  <span class="s">"${MCP_ENDPOINT}"</span>\n` +
      `<span class="c"># run /mcp -> Authenticate -> sign in in your browser</span>`
  },
  {
    id: "codex",
    name: "Codex",
    term: "terminal",
    code:
      `<span class="c"># add the streamable-HTTP server, then log in</span>\n` +
      `<span class="p">codex</span> mcp add <span class="s">stellar-raven</span> --url <span class="s">"${MCP_ENDPOINT}"</span>\n` +
      `<span class="p">codex</span> mcp login <span class="s">stellar-raven</span>  <span class="c"># opens your browser</span>`
  },
  {
    id: "cursor",
    name: "Cursor",
    term: "~/.cursor/mcp.json",
    code:
      `<span class="c">// ~/.cursor/mcp.json  (or .cursor/mcp.json per project)</span>\n` +
      `{\n` +
      `  <span class="k">"mcpServers"</span>: {\n` +
      `    <span class="k">"stellar-raven"</span>: { <span class="k">"url"</span>: <span class="s">"${MCP_ENDPOINT}"</span> }\n` +
      `  }\n` +
      `}\n` +
      `<span class="c">// Cursor runs the OAuth sign-in on first use</span>`
  },
  {
    id: "cd",
    name: "Claude Desktop",
    term: "Settings -> Connectors",
    code:
      `<span class="c"># Settings -> Connectors -> Add custom connector</span>\n` +
      `<span class="c"># paste the endpoint:</span>\n` +
      `<span class="s">${MCP_ENDPOINT}</span>\n` +
      `<span class="c"># approve the browser sign-in — that's it</span>`
  },
  {
    id: "vscode",
    name: "VS Code",
    term: "terminal",
    code:
      `<span class="c"># add via the CLI (or .vscode/mcp.json)</span>\n` +
      `<span class="p">code</span> --add-mcp <span class="s">'{"name":"stellar-raven","type":"http","url":"${MCP_ENDPOINT}"}'</span>`
  },
  {
    id: "other",
    name: "Other",
    term: "mcp.json",
    code:
      `<span class="c"># no native remote/OAuth support? bridge with mcp-remote</span>\n` +
      `{\n` +
      `  <span class="k">"mcpServers"</span>: {\n` +
      `    <span class="k">"stellar-raven"</span>: {\n` +
      `      <span class="k">"command"</span>: <span class="s">"npx"</span>,\n` +
      `      <span class="k">"args"</span>: [<span class="s">"-y"</span>, <span class="s">"mcp-remote@latest"</span>, <span class="s">"${MCP_ENDPOINT}"</span>, <span class="s">"--transport"</span>, <span class="s">"http-only"</span>]\n` +
      `    }\n` +
      `  }\n` +
      `}`
  }
];

function tabButtons(): string {
  return CLIENTS.map(
    (c, i) => `<button class="tab${i === 0 ? " active" : ""}" data-tab="${c.id}">${escapeHtml(c.name)}</button>`
  ).join("");
}

function panels(): string {
  return CLIENTS.map((c, i) => {
    const codeId = `code-${c.id}`;
    return `<div class="panel${i === 0 ? " active" : ""}" data-panel="${c.id}">
  <div class="term">
    <div class="term-bar"><span class="tl r"></span><span class="tl y"></span><span class="tl g"></span>
      <span class="term-name">${escapeHtml(c.term)}</span>
      <button class="btn btn-ghost term-copy" data-copy="#${codeId}">Copy</button>
    </div>
    <pre class="code" id="${codeId}">${c.code}</pre>
  </div>
</div>`;
  }).join("");
}

export function renderSiteHeader(args: {
  label: string;
  links: readonly { href: string; label: string }[];
  containerClass?: string;
}): string {
  const links = args.links
    .map(
      (link) =>
        `<a class="btn btn-ghost" href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`
    )
    .join("");
  return (
    `<header class="top"><div class="${escapeHtml(args.containerClass ?? "wrap")} top-in">` +
    `<a class="brand" href="/" aria-label="Stellar Raven home">${ravenSvg("rv")}<span class="wm"><b>Stellar Raven</b>` +
    `<i>${escapeHtml(args.label)}</i></span></a><nav class="top-nav">${links}</nav></div></header>`
  );
}

// JSON-LD structured data. `<` / `>` / `&` are unicode-escaped so the serialized
// JSON can never break out of the <script> element.
function jsonLdScript(data: unknown): string {
  return (
    `<script type="application/ld+json">` +
    JSON.stringify(data)
      .replace(/</g, "\\u003c")
      .replace(/>/g, "\\u003e")
      .replace(/&/g, "\\u0026") +
    `</script>`
  );
}

const JSONLD = jsonLdScript({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `https://${HOST}/#website`,
      url: `https://${HOST}/`,
      name: "Stellar Raven",
      description:
        "Stellar docs, live ecosystem data, community intel, and proven playbooks in one MCP connection for AI agents."
    },
    {
      "@type": "SoftwareApplication",
      "@id": `https://${HOST}/#app`,
      name: "Stellar Raven",
      url: `https://${HOST}/`,
      image: OG_IMAGE,
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Any (remote MCP server)",
      featureList: [
        "Official Stellar developer docs search",
        "Live Stellar ecosystem data (projects, graded repos, builders, partners)",
        "Community intel (news, media, events, governance, SCF)",
        "Curated skill playbooks read section by section",
        "Sandboxed no-network code execution composing multiple sources",
        "One OAuth sign-in, no service API keys"
      ],
      description:
        "A remote MCP server that gives AI agents Stellar docs and ecosystem context in one connection: " +
        "official docs, live ecosystem data, community intel, and curated playbooks, unified in one " +
        "catalog. Its search tool ranks every operation and skill; its execute tool runs agent-written " +
        "JavaScript in a sandboxed, no-network runtime. One OAuth sign-in, no service API keys.",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      author: { "@type": "Organization", name: "Stellar", url: "https://stellar.org" }
    }
  ]
});

export function landingPage(): string {
  const counts = getDocCatalogCounts();
  return (
    head(
      "Stellar Raven — the Stellar MCP server for AI agents",
      "One connection gives your AI agent Stellar docs, live ecosystem data, community intel, and proven playbooks. One sign-in, no service API keys.",
      BASE,
      '<meta name="google-site-verification" content="8UVfCuuIIfclTW_w82OgzHnFUJGaUUZrMIbxHUPIYJA">' + JSONLD
    ) +
    `<div class="stage"><canvas id="gl"></canvas></div><div class="scrim"></div>` +
    renderSiteHeader({
      label: "codemode",
      links: [
        { href: "/docs", label: "Docs" },
        { href: "/playground", label: "Playground" }
      ]
    }) +
    `<main class="wrap"><section class="hero" id="connect"><div class="hero-in">
  <p class="eyebrow">Remote MCP server <span class="live"><span class="dot"></span>live</span></p>
  <h1 class="title">Stellar <span class="r">Raven</span></h1>
  <p class="lede"><b>Stellar docs and ecosystem context, one connection.</b> Raven gives your AI agent the
    official docs, live ecosystem data, community intel, and proven playbooks — and cross-references
    them into answers no single source can give. No service API keys. Paste the endpoint, sign
    in, ask.</p>

  <div class="connect">
    <div class="connect-head">
      <span class="h">Connect your agent</span>
      <span class="end">${ravenSvg("rv")}<b>${escapeHtml(HOST)}</b>/mcp</span>
    </div>
    <div class="tabs">${tabButtons()}</div>
    ${panels()}
    <div class="connect-foot"><span class="tk"><b>No service API keys</b> — one browser sign-in</span>
      <span class="tk"><b>Sandboxed</b> — agent code runs with no network</span>
      <span class="tk"><b>Low upkeep</b> — checked against live services daily</span></div>
    <div class="connect-legal">By using Stellar Raven you acknowledge you have read and agreed to the
      <a href="/terms">Terms of Service</a> and the
      <a href="https://stellar.org/privacy-policy" target="_blank" rel="noopener">Privacy
      Policy</a>.</div>
  </div>
</div></section></main>` +
    `<div class="below">
  <div class="stats" aria-label="What one connection covers">
    <span class="st"><b>${counts.operations}</b> live operations</span>
    <span class="st"><b>${counts.operations + counts.skills + counts.sections}</b> catalog entries</span>
    <span class="st"><b>${counts.skills}</b> playbooks</span>
    <span class="st"><b>1</b> sign-in</span>
    <span class="st"><b>0</b> API keys</span>
  </div>

  <section class="sec" id="roof">
    <p class="eyebrow">Under one roof</p>
    <h2>Finally, Stellar context in one place.</h2>
    <p class="sub">Wired up separately, this is a stack of servers, API keys, and upkeep.
      Raven bundles it behind one endpoint — and keeps the catalog checked against live services.</p>
    <div class="bento">
      <div class="cell">
        <div class="tag">Official docs</div>
        <h3>The source of truth, ranked for agents</h3>
        <p>Official Stellar developer docs, searched the way agents actually ask.</p>
        <div class="chips"><span class="chip">smart contracts</span><span class="chip">SDKs</span><span class="chip">RPC &amp; Horizon</span><span class="chip">SEPs &amp; standards</span></div>
      </div>
      <div class="cell">
        <div class="tag">Live ecosystem data</div>
        <h3>Current and graded, not training-data stale</h3>
        <p>Curated intelligence on who is building what across the network — refreshed from the live services.</p>
        <div class="chips"><span class="chip">920+ projects</span><span class="chip">2,300+ graded repos</span><span class="chip">builders &amp; partners</span><span class="chip">research corpus</span></div>
      </div>
      <div class="cell">
        <div class="tag">Community intel</div>
        <h3>What the ecosystem is shipping and funding</h3>
        <p>News, media, and money flows — the context your agent can't get from docs alone.</p>
        <div class="chips"><span class="chip">news &amp; research</span><span class="chip">podcasts &amp; video</span><span class="chip">events &amp; jobs</span><span class="chip">governance &amp; SCF</span></div>
      </div>
      <div class="cell">
        <div class="tag">Proven playbooks</div>
        <h3>Tested procedures, read mid-task</h3>
        <p>${counts.skills} step-by-step guides your agent pulls in section by section, exactly when it needs them.</p>
        <div class="chips"><span class="chip">smart contracts</span><span class="chip">payments</span><span class="chip">dApps</span><span class="chip">data &amp; indexing</span></div>
      </div>
    </div>
    <div class="flow" aria-hidden="true">
      <span class="fnode">docs</span><span class="fnode">data</span><span class="fnode">intel</span><span class="fnode">playbooks</span>
      <span class="farrow">──▶</span>
      <span class="fnode hub">${ravenSvg("rv")}${escapeHtml(HOST)}/mcp</span>
      <span class="farrow">──▶</span>
      <span class="fnode">your agent</span>
    </div>
  </section>

  <section class="sec" id="why">
    <p class="eyebrow">Why a gateway</p>
    <h2>One install replaces the pile.</h2>
    <p class="sub">The point isn't fewer tabs — it's a <b>smarter agent</b>. When every source lives in
      one catalog, Raven can answer the questions that fall between services.</p>
    <div class="vs">
      <div class="col">
        <h3>Wiring it yourself</h3>
        <ul>
          <li>A separate MCP server for every service</li>
          <li>API keys to obtain, store, and rotate</li>
          <li>Dozens of tool schemas crowding the context window</li>
          <li>One source per question — you do the cross-referencing</li>
          <li>Breaks quietly whenever any service changes</li>
        </ul>
      </div>
      <div class="col win">
        <h3>Pointing at Raven</h3>
        <ul>
          <li><b>One endpoint,</b> one browser sign-in</li>
          <li><b>No keys</b> — secrets stay server-side, out of your agent's reach</li>
          <li><b>Two lean tools</b> that leave the context window to your work</li>
          <li><b>One answer</b> composed from several sources at once</li>
          <li><b>Checked daily</b> against the live services</li>
        </ul>
      </div>
    </div>
    <p class="hood">Under the hood: two MCP tools. <code>search</code> ranks
      ${counts.operations} operations and ${counts.skills} whole skills;
      skill sections remain exact-read affordances on their parent skill. <code>execute</code> runs
      your agent's JavaScript in a no-network sandbox where every call is validated against the catalog.</p>
  </section>

  <div class="cta-row">
    <span class="line">Two minutes from paste to expert.</span>
    <a class="btn btn-primary" href="#connect">Connect your agent</a>
    <a class="btn btn-outline" href="/playground">Try the playground</a>
  </div>
</div>` +
    siteFooter() +
    `<script>${SCRIPT}</script></body></html>`
  );
}

function siteFooter(): string {
  return `<footer><div class="wrap foot">
  <div class="l">${escapeHtml(HOST)} <b>·</b> Stellar context, one connection</div>
  <div class="foot-links">
    <a href="/docs">Docs</a>
    <a href="https://github.com/stellar-experimental/stellar-raven" target="_blank" rel="noopener">GitHub</a>
    <a href="https://discord.gg/stellardev" target="_blank" rel="noopener">Discord</a>
    <a href="https://stellar.org" target="_blank" rel="noopener">Stellar</a>
    <a href="/terms">Raven Terms</a>
    <a href="https://stellar.org/terms-of-service" target="_blank" rel="noopener">Stellar Terms</a>
    <a href="https://stellar.org/privacy-policy" target="_blank" rel="noopener">Privacy</a>
  </div>
</div></footer>`;
}

// ---------------------------------------------------------------------------
// Consent page (OAuth /authorize) — same system, hash-pinned script + hardened.
// ---------------------------------------------------------------------------

const CONSENT_CSS = `
body{display:flex;flex-direction:column}
/* Same baked dither-globe as the playground (a data: PNG background is fine
   under img-src data:, no WebGL/canvas needed). The approve screen is an
   INVITING surface, so this variant is a LIGHT OLIVE lifted above the field —
   the inverse of the playground's darker, recessed sphere. */
.stage{background:var(--green)}
/* Match the homepage WebGL globe exactly (see the demo page for the derivation):
   same sphere size (840px frame = 240vmin), centred on 50vw − 61.92vmin rather than left-pinned. */
.stage::after{content:"";position:absolute;inset:0;
  background-image:url("data:image/png;base64,${CONSENT_GLOBE_PNG_BASE64}");
  background-position:calc(50vw - 159.86vmin) bottom;background-size:240vmin auto;background-repeat:no-repeat;
  image-rendering:pixelated}
/* gentle top veil for depth; fades clear over the bottom-left sphere so the
   olive glow reads (the centred card carries its own contrast for its text). */
.scrim{background:
  linear-gradient(180deg,rgba(14,21,13,.5) 0%,rgba(14,21,13,.15) 22%,transparent 55%,transparent 100%)}
main.auth{flex:1;display:flex;align-items:center;justify-content:center;padding:40px 22px 64px;
  position:relative;z-index:2}
.card{width:100%;max-width:460px;border:1px solid var(--line-2);border-radius:20px;
  background:var(--green-2);
  box-shadow:0 40px 90px -38px rgba(0,0,0,.85),inset 0 1px 0 rgba(238,240,226,.05);overflow:hidden}
.card-top{padding:36px 34px 0;text-align:center}
.conn{display:flex;align-items:center;justify-content:center;margin:6px 0 24px}
.node{width:58px;height:58px;border-radius:16px;display:flex;align-items:center;justify-content:center;
  background:rgba(6,10,6,.7);border:1px solid var(--line-2)}
.node.raven .rv{width:30px;height:30px;fill:var(--orange);filter:drop-shadow(0 0 12px rgba(255,85,0,.7))}
.node.client{font-family:var(--display);font-weight:600;font-size:24px;color:var(--fog)}
.wire{position:relative;width:52px;height:2px;background:linear-gradient(90deg,var(--line-2),var(--orange))}
.wire::after{content:"";position:absolute;top:50%;left:50%;width:8px;height:8px;border-radius:50%;
  transform:translate(-50%,-50%);background:var(--orange);box-shadow:0 0 12px rgba(255,85,0,.8)}
.card h1{font-family:var(--display);font-weight:600;font-size:clamp(23px,7vw,27px);line-height:1.15;letter-spacing:-.015em;
  max-width:18ch;margin:0 auto;color:var(--fog);text-wrap:balance;overflow-wrap:anywhere}
.card .sub{color:var(--dim);font-size:15px;max-width:35ch;margin:14px auto 0;line-height:1.55;
  text-wrap:balance}
.card .sub b{color:var(--fog);font-weight:600}
.card .unverified{color:var(--dim);font-size:13px;max-width:36ch;margin:10px auto 0;line-height:1.5;
  text-wrap:balance}
.destination{margin:24px 34px 0;padding:16px;border:1px solid var(--line-2);border-radius:10px;
  background:rgba(6,10,6,.28)}
.destination h2{font-size:13px;font-weight:600;color:var(--fog);margin:0}
.destination p{font-size:13px;color:var(--dim);margin:4px 0 10px;line-height:1.5}
.destination code{display:block;font-family:var(--mono);font-size:12px;color:var(--fog);
  line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap;unicode-bidi:isolate}
.panel-h{font-family:var(--mono);font-size:11px;font-weight:500;letter-spacing:.18em;text-transform:uppercase;
  color:var(--dim);margin:0;padding:24px 34px 4px}
.scopes{list-style:none;margin:0;padding:0 34px}
/* grid so the tick centres on the mcp pill by row (align-items:center), while the
   description flows in column 2 under the pill — no per-element margin nudging. */
.scopes li{display:grid;grid-template-columns:auto 1fr;column-gap:12px;align-items:center;padding:13px 0;border-top:1px solid var(--line)}
.scopes li:first-child{border-top:0}
.tick{flex:none}
.scope-code{grid-column:2;justify-self:start;font-family:var(--mono);font-size:12px;color:var(--orange-2);background:var(--orange-soft);
  border:1px solid rgba(255,85,0,.24);padding:1px 7px;border-radius:6px}
.scope-desc{grid-column:2;font-size:13.5px;color:var(--dim);margin-top:6px;line-height:1.5}
.scope-empty{padding:13px 34px 0;margin:0;font-size:13.5px;color:var(--dim);line-height:1.5}
.act{padding:24px 34px 32px}
.act .btn-primary{width:100%;justify-content:center;padding:15px;box-shadow:none}
.act .btn-cancel{width:100%;justify-content:center;min-height:46px;margin-top:10px;padding:10px;
  color:var(--fog);background:transparent;border:1px solid var(--line-2);box-shadow:none}
.act .btn-cancel:hover{background:rgba(238,240,226,.06);border-color:var(--dim)}
.act .btn-primary.is-loading:hover{box-shadow:none}
.act .btn-cancel.is-loading:hover{background:transparent;border-color:var(--line-2)}
.act form.is-busy .btn:not(.is-loading){opacity:.45;pointer-events:none}
.act form.is-busy .btn.is-loading{pointer-events:none}
.act form.is-busy .consent-row{opacity:.65;pointer-events:none}
.act .handoff{margin:14px 0 0;padding:12px 14px;border:1px solid var(--line-2);border-radius:10px;
  background:rgba(6,10,6,.36);font-size:13px;color:var(--fog);line-height:1.5}
.act .handoff[hidden]{display:none}
.act .handoff a{color:var(--orange-2);text-decoration:underline;text-underline-offset:2px}
.act :is(button,input,a):focus-visible{outline:2px solid var(--fog);outline-offset:4px}
.consent-row{display:flex;align-items:flex-start;gap:10px;cursor:pointer;font-size:12.5px;
  color:var(--dim);line-height:1.5;margin:0 0 16px}
/* centre the box on the first line, not the whole phrase (see the demo page). */
.consent-row input{flex:none;font-size:inherit;margin-top:calc((1.5em - 15px)/2);width:15px;height:15px;accent-color:var(--orange);cursor:pointer}
.consent-row span{min-width:0;max-width:48ch;text-wrap:balance}
.consent-row a{color:var(--fog);text-decoration:underline;text-underline-offset:2px}
.consent-row a:hover{color:var(--orange)}
.note{display:flex;gap:9px;align-items:center;font-size:12.5px;color:var(--dim);margin:16px 0 0;line-height:1.5}
.note span{min-width:0;text-wrap:balance}
.note svg{flex:none}
.auth-brand{display:flex;align-items:baseline;justify-content:center;gap:11px;padding:30px 0 4px;
  position:relative;z-index:2}
.auth-brand .rv{width:22px;height:22px;fill:var(--orange);filter:drop-shadow(0 0 12px rgba(255,85,0,.5));align-self:center}
.auth-brand b{font-family:var(--display);font-weight:600;font-size:17px;color:var(--fog)}
.auth-brand i{font-family:var(--mono);font-style:normal;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--dim)}
@media (max-width:380px){
  .card-top,.panel-h,.scopes,.scope-empty,.act{padding-inline:22px}
  .destination{margin-inline:22px}
  .card h1{max-width:21ch}
}
`;

const TICK =
  `<svg class="tick" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">` +
  `<path d="M13 4.5 6.5 11 3 7.5" fill="none" stroke="#ff5500" stroke-width="2" ` +
  `stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ARROW =
  `<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">` +
  `<path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="#180a00" stroke-width="1.9" ` +
  `stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const SHIELD =
  `<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">` +
  `<path d="M8 1.5 13 3.3v4.2c0 3-2.1 5.5-5 6.9-2.9-1.4-5-3.9-5-6.9V3.3L8 1.5Z" ` +
  `fill="none" stroke="#71806a" stroke-width="1.3" stroke-linejoin="round"/></svg>`;

const SCOPE_GLOSS: Record<string, string> = {
  mcp: "Search Stellar resources and retrieve data on your behalf."
};

// Static, zero-interpolation submit-feedback script for /authorize.
// Pinned by SHA-256 in CONSENT_HEADERS (no script-src 'unsafe-inline'). Never
// disables form controls synchronously on submit so `tos_agree` and
// `decision=deny` stay in the native POST body; bounds the Cancel spinner in
// case a native-app scheme handoff keeps this tab open without a `pageshow`,
// and resets cleanly on bfcache `pageshow`.
const CONSENT_SCRIPT = `
(function(){
  "use strict";
  var form = document.getElementById("consent-form");
  var approve = document.getElementById("consent-approve");
  var cancel = document.getElementById("consent-cancel");
  var tos = document.getElementById("tos-agree");
  var status = document.getElementById("consent-status");
  var handoff = document.getElementById("consent-handoff");
  if (!form || !approve || !cancel || !status) return;
  var buttons = [approve, cancel];
  var defaults = buttons.map(function(b){
    var l = b.querySelector(".btn-label");
    return l ? l.textContent : "";
  });
  var busy = false;
  var clicked = null;
  var cancelTimer = null;
  function clearCancelTimer(){
    if (cancelTimer !== null) {
      clearTimeout(cancelTimer);
      cancelTimer = null;
    }
  }
  function settleCancel(){
    cancelTimer = null;
    if (!busy) return;
    form.removeAttribute("aria-busy");
    cancel.classList.remove("is-loading");
    var l = cancel.querySelector(".btn-label");
    if (l) l.textContent = "Cancellation requested";
    if (handoff) handoff.hidden = false;
    status.textContent = "Cancellation requested. If your app opened, you can close this tab \\u2014 or start a new request.";
  }
  function setBusy(active){
    busy = true;
    clearCancelTimer();
    if (handoff) handoff.hidden = true;
    form.classList.add("is-busy");
    form.setAttribute("aria-busy", "true");
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      b.setAttribute("aria-disabled", "true");
      if (b === active) {
        b.classList.add("is-loading");
        var l = b.querySelector(".btn-label");
        var pending = b.getAttribute("data-pending-label");
        if (l && pending) l.textContent = pending;
      }
    }
    if (tos) tos.setAttribute("aria-disabled", "true");
    status.textContent = active === cancel
      ? "Cancelling authorization\\u2026"
      : "Continuing to WorkOS\\u2026";
    if (active === cancel) cancelTimer = setTimeout(settleCancel, 4000);
  }
  function reset(){
    clearCancelTimer();
    busy = false;
    clicked = null;
    form.classList.remove("is-busy");
    form.removeAttribute("aria-busy");
    if (handoff) handoff.hidden = true;
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      b.classList.remove("is-loading");
      b.removeAttribute("aria-disabled");
      var l = b.querySelector(".btn-label");
      if (l) l.textContent = defaults[i];
    }
    if (tos) tos.removeAttribute("aria-disabled");
    status.textContent = "";
  }
  approve.addEventListener("click", function(e){
    if (busy) { e.preventDefault(); return; }
    clicked = approve;
  });
  cancel.addEventListener("click", function(e){
    if (busy) { e.preventDefault(); return; }
    clicked = cancel;
  });
  if (tos) {
    tos.addEventListener("click", function(e){
      if (busy) e.preventDefault();
    });
  }
  form.addEventListener("submit", function(e){
    if (busy) { e.preventDefault(); return; }
    var active = e.submitter === cancel ? cancel
      : e.submitter === approve ? approve
      : clicked === cancel ? cancel
      : approve;
    setBusy(active);
  });
  window.addEventListener("pageshow", reset);
})();
`;

// Exact sha256 of CONSENT_SCRIPT inside <script> (verified by test/consent-page.test.ts).
const CONSENT_SCRIPT_SHA256 = "sha256-Y2o7Je3OnXaAlr2Sc95R03bOODsFc9Z4a9NIGZiQET0=";

/** Render untrusted client metadata as text. The auth handler owns validation and cookies. */
export function consentPage(args: {
  clientName: string;
  scopes: string[];
  csrfToken: string;
  formAction: string;
  /** Exact redirect URI from the validated authorization request. */
  redirectDestination: string;
}): string {
  const clientName = escapeHtml(args.clientName.trim() || "Unknown MCP client");
  const initial = escapeHtml((args.clientName.trim() || "?").charAt(0).toUpperCase());
  // Match the browser's destination serialization, including IDN hostnames.
  const destination = new URL(args.redirectDestination).href;
  const scopeItems = args.scopes
    .map((s) => {
      const gloss = SCOPE_GLOSS[s];
      return (
        `<li>${TICK}<code class="scope-code">${escapeHtml(s)}</code>` +
        (gloss ? `<div class="scope-desc">${escapeHtml(gloss)}</div>` : ``) +
        `</li>`
      );
    })
    .join("");
  return (
    head("Authorize · Stellar Raven", "Authorize an MCP client to connect to Stellar Raven.", BASE + CONSENT_CSS, "", true) +
    `<div class="stage"></div><div class="scrim"></div>` +
    `<header class="auth-brand">${ravenSvg("rv")}<b>Stellar Raven</b><i>codemode</i></header>` +
    `<main class="auth"><div class="card">
  <div class="card-top">
    <div class="conn" aria-hidden="true"><div class="node client">${initial}</div><div class="wire"></div>
      <div class="node raven">${ravenSvg("rv")}</div></div>
    <h1><bdi>${clientName}</bdi> wants to connect</h1>
    <p class="unverified">App name supplied by the client, not verified by Stellar Raven.</p>
    <p class="sub">This app will use <b>Stellar Raven</b> on your behalf.</p>
  </div>
  <section class="destination" aria-labelledby="destination-title">
    <h2 id="destination-title">Return address</h2>
    <p>After sign-in, your browser returns here.</p>
    <code dir="ltr">${escapeHtml(destination)}</code>
  </section>
  <h2 class="panel-h">This connection grants</h2>
  ${scopeItems ? `<ul class="scopes">${scopeItems}</ul>` : `<p class="scope-empty">No scopes requested.</p>`}
  <div class="act">
    <form id="consent-form" method="post" action="${escapeHtml(args.formAction)}">
      <input type="hidden" name="csrf_token" value="${escapeHtml(args.csrfToken)}"/>
      <label class="consent-row"><input type="checkbox" name="tos_agree" id="tos-agree" required/>
        <span>I have read and agree to the
        <a href="/terms" target="_blank" rel="noopener">Terms of Service</a>
        and the <a href="https://stellar.org/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>
      <button class="btn btn-primary" type="submit" id="consent-approve" data-pending-label="Continuing to WorkOS…"><span class="btn-spin" aria-hidden="true"></span><span class="btn-label">Sign in and connect</span><span class="btn-icon" aria-hidden="true">${ARROW}</span></button>
      <button class="btn btn-cancel" type="submit" id="consent-cancel" name="decision" value="deny" formnovalidate data-pending-label="Cancelling…"><span class="btn-spin" aria-hidden="true"></span><span class="btn-label">Cancel</span></button>
    </form>
    <div id="consent-status" class="sr-only" role="status" aria-live="polite"></div>
    <p id="consent-handoff" class="handoff" hidden>Cancellation requested. If your app opened, you can close this tab — or <a href="${escapeHtml(args.formAction)}">start a new request</a>.</p>
    <p class="note">${SHIELD}<span>Continue only if you recognize this app and started this connection.
      You will sign in with WorkOS. Raven never receives your password.</span></p>
  </div>
</div></main>` +
    `<script>${CONSENT_SCRIPT}</script></body></html>`
  );
}

// ---------------------------------------------------------------------------
// Terms of Service (GET /terms) — the Raven-specific terms that supplement the
// Stellar.org ToS. Script-free static prose in the same visual system; the
// authoritative copy lives here (this file is the source of truth).
// ---------------------------------------------------------------------------

export const TERMS_EFFECTIVE_DATE = "September 11, 2026";

const TERMS_CSS = `
.stage{background:var(--green)}
.stage::after{content:"";position:absolute;inset:0;
  background-image:url("data:image/png;base64,${CONSENT_GLOBE_PNG_BASE64}");
  background-position:calc(50vw - 159.86vmin) bottom;background-size:240vmin auto;background-repeat:no-repeat;
  image-rendering:pixelated;opacity:.5}
.scrim{background:linear-gradient(180deg,rgba(14,21,13,.86) 0%,rgba(14,21,13,.92) 40%,rgba(14,21,13,.96) 100%)}
/* header + footer share the prose column so the page reads as one measure */
.top-in,.foot{max-width:780px;margin:0 auto}
.legal{max-width:780px;margin:0 auto;padding:8px 32px 80px;position:relative;z-index:2}
.legal h1{font-family:var(--display);font-weight:700;font-size:clamp(32px,5vw,48px);line-height:1.05;
  letter-spacing:-.02em;color:var(--fog);margin:0}
.legal .eff{font-family:var(--mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;
  color:var(--orange);margin:16px 0 0}
.legal h2{font-family:var(--mono);font-size:12.5px;font-weight:500;letter-spacing:.18em;text-transform:uppercase;
  color:var(--orange);margin:44px 0 0;padding-top:22px;border-top:1px solid var(--line)}
.legal p{font-size:15.5px;color:var(--dim);line-height:1.7;margin:16px 0 0}
.legal p b{color:var(--fog);font-weight:600}
.legal p.caps{font-size:13.5px;letter-spacing:.01em}
.legal a{color:var(--fog);text-decoration:underline;text-underline-offset:2px;overflow-wrap:anywhere}
.legal a:hover{color:var(--orange)}
.legal .lead{font-size:17px;color:var(--fog);opacity:.94}
.legal ol{margin:16px 0 0;padding-left:22px;color:var(--dim);font-size:15.5px;line-height:1.7}
.legal li{margin-top:10px}
`;

/** Section bodies keyed by heading — plain paragraphs unless marked otherwise. */
const TERMS_BODY = `
<h1>Stellar Raven Terms of Service</h1>
<p class="eff">Effective ${TERMS_EFFECTIVE_DATE}</p>
<p class="lead">These Terms of Service ("Terms") govern your access to and use of raven.stellar.org,
raven.stellar.buzz and agents.stellar.buzz, including the Model Context Protocol endpoint and the
public playground (collectively, the "Service"), operated by the Stellar Development Foundation
("SDF," "we," or "us").</p>
<p>By accessing or using the Service, you agree to be bound by the
<a href="https://stellar.org/terms-of-service" target="_blank" rel="noopener">Stellar.org Terms of Service</a>
(the "Stellar ToS") and the
<a href="https://stellar.org/privacy-policy" target="_blank" rel="noopener">Stellar.org Privacy Policy</a>
(the "Privacy Policy"), each of which is incorporated herein by reference.</p>
<p>To the extent these Terms address a topic not covered by the Stellar ToS, these Terms apply. To the
extent of any direct conflict between these Terms and the Stellar ToS, these Terms control with respect
to your use of the Service.</p>

<h2>1. About Stellar Raven</h2>
<p>The Service is a remote Model Context Protocol ("MCP") gateway that lets AI coding assistants and
developers look up Stellar-ecosystem information and reach existing Stellar-ecosystem services through a
single connection. It exposes two tools: <b>search</b>, which locates relevant operations, documentation,
and reference material, and <b>execute</b>, which runs assistant-generated code in an isolated sandbox
with no network access to call third-party services through controlled, host-side adapters.</p>
<p>The Service is a read-only information-retrieval tool. The execute tool functions solely as a read-only
proxy to third-party services and does not sign, authorize, or submit transactions, custody assets or
keys, or move value on any network. The Service does not host its own content; it retrieves content from
third-party sources and returns results.</p>

<h2>2. Who these Terms apply to</h2>
<p>The Service is designed to be accessed both directly by you and by AI agents acting on your behalf. You
are responsible for all activity conducted through your account, including all activity of any AI agent,
assistant, or automated system you connect to or direct through the Service. References to "you" include
the human or entity account holder, and you agree that you are accountable for your agents' use of the
Service and for all content submitted through your account.</p>

<h2>3. Eligibility and permitted use</h2>
<p>Your use of the Service is subject to the eligibility requirements of the Stellar ToS, including its
sanctions and export-control representations. Notwithstanding the "personal, non-commercial use only"
limitation in the Stellar ToS, you may use the Service for developer and commercial purposes, including
building, testing, and deploying applications on Stellar, subject to these Terms and any applicable
open-source license.</p>

<h2>4. Content licensing</h2>
<p>The Service retrieves and returns content from third-party sources, each of which is governed by its own
license and terms. Any content that is authored and made available by SDF through the Service is provided
under the <a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noopener">Apache
License 2.0</a>, or such other open-source license as may be indicated in the applicable source
repository. You may use, copy, modify, and distribute that content in accordance with the applicable
license terms. For clarity, the intellectual property restrictions in the "Intellectual property rights"
section of the Stellar ToS do not limit rights expressly granted to you by an applicable open-source
license.</p>

<h2>5. Third-party services and content</h2>
<p>The Service acts as a conduit to third-party services and content maintained by projects across the
Stellar ecosystem. SDF does not host, control, or endorse third-party services or content, and such
services and content are subject to their own licenses, terms, and privacy practices. When you or your
agent use the Service, your request may be routed to those third-party services and the results returned
to you. SDF makes no representation or warranty regarding the accuracy, completeness, security, or
legality of any third-party service or content, and your use of it is at your own risk. SDF is not
responsible for the practices of any third-party service that receives or responds to a request routed
through the Service.</p>

<h2>6. No warranty; use at your own risk</h2>
<p class="caps">THE SERVICE AND ALL CONTENT AND RESULTS PROVIDED THROUGH IT ARE PROVIDED "AS IS" AND "AS
AVAILABLE" WITHOUT ANY WARRANTY OF ANY KIND, WHETHER EXPRESS, IMPLIED, OR STATUTORY, INCLUDING WARRANTIES
OF ACCURACY, COMPLETENESS, MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, OR NON-INFRINGEMENT.</p>
<p>Content and results returned by the Service may be incomplete, outdated, or incorrect. You are solely
responsible for evaluating, testing, and independently verifying any content or result obtained from the
Service before relying on it, including any code derived from or informed by such content. SDF is not
responsible for any harm, loss, or damage resulting from your reliance on content or results provided
through the Service.</p>

<h2>7. AI-generated output</h2>
<p>The Service is designed to be used with AI coding assistants. Any code or other output produced by an AI
assistant using the Service is AI-generated output, not SDF output. You are solely responsible for
reviewing, testing, and securing any such output before use or deployment, including reviewing it for
errors, security vulnerabilities, and compliance with applicable licenses. The AI Tools provisions of the
Stellar ToS apply to your use of AI-generated output obtained through or informed by the Service.</p>

<h2>8. Acceptable use</h2>
<p>In addition to the prohibited uses in the Stellar ToS, you agree not to:</p>
<ol type="a">
  <li>submit personal data, sensitive personal information, confidential information, trade secrets,
    credentials, private keys, or any content you do not have the right to submit;</li>
  <li>attempt to circumvent, disable, or escape the sandbox, or use the execute tool to run code intended
    to exfiltrate data, access credentials, or establish network connections;</li>
  <li>attempt to cause the Service to sign, authorize, or submit transactions, or otherwise use the
    Service other than as a read-only information-retrieval tool;</li>
  <li>use the Service to overload, disrupt, or interfere with the Service or any third-party service
    reached through it; or</li>
  <li>reverse engineer, or attempt to extract the underlying models, prompts, or algorithms of, the
    Service.</li>
</ol>

<h2>9. Data and privacy</h2>
<p>Your use of the Service is subject to the Privacy Policy. The following describes how the Service
handles data, and supplements that policy:</p>
<p><b>Authentication.</b> Sign-in is handled by WorkOS, a third-party authentication provider that
receives and processes your email address. WorkOS may send the Service an authentication response
containing your email address, but the Service does not read or store that value. The Service uses
only an account identifier from WorkOS, which it one-way hashes before storage, and does not retain
WorkOS sign-in tokens. The Service does not collect names, addresses, payment information, wallet
keys, or special-category data.</p>
<p><b>Operational and quality logs.</b> To operate the Service and improve response quality, the Service
stores observability data, which may include the queries submitted and the responses returned, for 30
days, after which it is deleted. This data is stored in SDF's Cloudflare environment.</p>
<p><b>Usage statistics.</b> Separately, we retain tool-response records for ${USAGE_RETENTION_MONTHS} UTC calendar months, including the current month.
These records contain response times, tool names, access methods, pseudonymous account identifiers, and collection status.
They do not contain queries, answers, email addresses, or IP addresses.
We use these records to count tool responses and distinct active accounts.
We delete records from older months daily. Recovery backups may retain deleted records for up to 30 additional days.
You may request deletion through the contact below.</p>
<p><b>No sensitive data.</b> You should not submit personal, confidential, or sensitive information to the
Service. You are solely responsible for the content you or your agent submit, and for any consequences of
submitting content you should not have submitted.</p>
<p><b>Your choices.</b> You may opt out of query and response logging and you may request deletion of
data associated with your account by contacting us at
<a href="mailto:frontier@stellar.org">frontier@stellar.org</a>.</p>

<h2>10. Changes; contact</h2>
<p>We may modify these Terms or the Service at any time without prior notice. Your continued use of the
Service after any modification constitutes acceptance of the revised Terms. Questions about these Terms
may be directed to <a href="mailto:legal@stellar.org">legal@stellar.org</a>.</p>
`;

export function termsPage(): string {
  return (
    head(
      "Terms of Service · Stellar Raven",
      `The Stellar Raven Terms of Service, effective ${TERMS_EFFECTIVE_DATE} — how the MCP gateway and public playground may be used.`,
      BASE + TERMS_CSS,
      "",
      false,
      "/terms"
    ) +
    `<div class="stage"></div><div class="scrim"></div>` +
    renderSiteHeader({
      label: "codemode",
      links: [
        { href: "/", label: "Home" },
        { href: "/playground", label: "Playground" }
      ]
    }) +
    `<main class="legal">${TERMS_BODY}</main>` +
    siteFooter() +
    `</body></html>`
  );
}

export const TERMS_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=300",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
};

// ---------------------------------------------------------------------------
// Documentation (GET /docs) — the public how-it-works page: what Raven is,
// how to connect, the two-tool workflow, the source families, and
// troubleshooting. Script-free static prose in the same visual system as
// /terms. Catalog counts are checked against catalog/manifest.json; token
// lifetimes against src/auth/gate.ts.
// ---------------------------------------------------------------------------

/** Catalog entry counts by kind, as the landing and docs copy renders them. */
export type DocCatalogCounts = { operations: number; skills: number; sections: number };

/**
 * Emitted from `catalog/manifest.json` by `scripts/build-family-text.mjs` (`prebuild`),
 * so `/` and `/docs` never instantiate or Zod-validate the full catalog on cold boots.
 */
export function getDocCatalogCounts(): DocCatalogCounts {
  return { ...CATALOG_COUNTS };
}

/**
 * Every codemode helper the production sandbox exposes, in the nested form the
 * sandbox sees. src/executor/providers.ts is the source: the four discovery
 * dispatch fns plus the skill/artifact prelude namespaces. test/server.test.ts
 * checks this list against that provider's own fn table and against the
 * rendered page, so a new helper cannot ship with /docs naming the old set.
 */
export const DOC_CODEMODE_HELPERS = [
  "codemode.spec",
  "codemode.search",
  "codemode.catalog",
  "codemode.describe",
  "codemode.skill.read",
  "codemode.artifact.info",
  "codemode.artifact.read"
] as const;

/**
 * The static search -> execute example shown on /docs. Single source of truth
 * for both the rendered trace and its test: test/server.test.ts re-runs
 * searchCatalogPage with this query/limit and asserts the displayed top-three
 * still matches, and that the execute example only calls operations from that
 * displayed shortlist. Update this constant together with docTrace().
 */
export const DOC_TRACE_EXAMPLE = {
  query: "find Soroswap project and research its liquidity",
  limit: 3,
  hitIds: [
    "scout.searchResearch",
    "scout.searchProjects",
    "lumenloop.documents_search"
  ],
  executeOperationIds: ["scout.searchProjects", "scout.searchResearch"]
};

const DOCS_CSS = `
.stage{background:var(--green)}
.stage::after{content:"";position:absolute;inset:0;
  background-image:url("data:image/png;base64,${CONSENT_GLOBE_PNG_BASE64}");
  background-position:calc(50vw - 159.86vmin) bottom;background-size:240vmin auto;background-repeat:no-repeat;
  image-rendering:pixelated;opacity:.5}
.scrim{background:linear-gradient(180deg,rgba(14,21,13,.86) 0%,rgba(14,21,13,.92) 40%,rgba(14,21,13,.96) 100%)}
.top-in,.foot{max-width:780px;margin:0 auto}
.docs{max-width:780px;margin:0 auto;padding:8px 32px 80px;position:relative;z-index:2}
.docs h1{font-family:var(--display);font-weight:700;font-size:clamp(32px,5vw,48px);line-height:1.05;
  letter-spacing:-.02em;color:var(--fog);margin:0}
.docs .eff{font-family:var(--mono);font-size:12px;letter-spacing:.14em;text-transform:uppercase;
  color:var(--orange);margin:16px 0 0}
.docs h2{font-family:var(--mono);font-size:12.5px;font-weight:500;letter-spacing:.18em;text-transform:uppercase;
  color:var(--orange);margin:44px 0 0;padding-top:22px;border-top:1px solid var(--line)}
.docs p{font-size:15.5px;color:var(--dim);line-height:1.7;margin:16px 0 0}
.docs p b,.docs li b{color:var(--fog);font-weight:600}
.docs a{color:var(--fog);text-decoration:underline;text-underline-offset:2px;overflow-wrap:anywhere}
.docs a:hover{color:var(--orange)}
.docs-jump{display:flex;flex-wrap:wrap;gap:0 16px;margin:16px 0 0;font-size:14px}
.docs-jump a{display:inline-flex;align-items:center;min-height:44px}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
.docs .lead{font-size:17px;color:var(--fog);opacity:.94}
.docs ul{margin:16px 0 0;padding-left:22px;color:var(--dim);font-size:15.5px;line-height:1.7}
.docs li{margin-top:10px}
.docs li::marker{color:var(--ash)}
.docs code{font-family:var(--mono);font-size:.85em;font-weight:500;color:var(--orange);
  background:var(--orange-soft);border:1px solid rgba(255,85,0,.24);padding:1px 6px;border-radius:6px;
  white-space:nowrap}
/* the signature element: the real search -> execute flow, rendered as one
   annotated terminal trace using the shared term/code material */
.trace{margin:26px 0 0;border:1px solid var(--line);border-radius:12px;background:rgba(6,10,6,.82);
  overflow:hidden}
.trace-step{padding:10px 16px;border-bottom:1px solid var(--line);font-family:var(--mono);
  font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--dim)}
.trace-step b{color:var(--orange);font-weight:500}
.trace pre.code{border-bottom:0}
.trace-note{padding:12px 18px;font-family:var(--sans);font-size:13px;color:var(--dim);line-height:1.6}
.trace-note b{color:var(--fog);font-weight:600}
@media (max-width:820px){.docs{padding:8px 22px 64px}}
/* The longest inline code span is 37 characters — wider than a 320px
   viewport's text column. body sets overflow-x:hidden, so a nowrap span
   that wide is clipped rather than scrolled. Below 400px the spans wrap
   instead; wider viewports keep them on one line. */
@media (max-width:400px){.docs code{white-space:pre-wrap;overflow-wrap:anywhere}}
/* The trace scripts run to ~650px of monospace. On phones the horizontal
   scroll box reads as a clipped right edge, so below 600px the trace lines
   wrap inside the card instead. */
@media (max-width:600px){.trace pre.code{white-space:pre-wrap;overflow-wrap:anywhere;
  overflow-x:visible;touch-action:auto;max-width:100%}}
`;

function docTrace(): string {
  const { query, limit, hitIds, executeOperationIds } = DOC_TRACE_EXAMPLE;
  // Render the called operations straight from DOC_TRACE_EXAMPLE so the shown
  // script can never drift from the shortlist its regression test binds to.
  const [firstService, firstOp] = executeOperationIds[0]!.split(".");
  const [secondService, secondOp] = executeOperationIds[1]!.split(".");
  return `<div class="trace">
  <div class="trace-step"><b>1 · search</b> ranks the catalog</div>
  <pre class="code" tabindex="0"><span class="p">search</span>({ query: <span class="s">"${query}"</span>, limit: <span class="k">${limit}</span> })
<span class="c">→ ranked hits with TypeScript signatures:</span>
<span class="c">  ${hitIds.join(" · ")}</span></pre>
  <div class="trace-step"><b>2 · execute</b> composes them in one script</div>
  <pre class="code" tabindex="0"><span class="k">const</span> found = <span class="k">await</span> <span class="p">${firstService}.</span><span class="p">${firstOp}</span>({ q: <span class="s">"soroswap"</span> });
<span class="k">if</span> (!found.ok) <span class="k">return</span> found.error;   <span class="c">// check r.ok first</span>
<span class="k">if</span> (found.<span class="s">data</span>.projects.length === <span class="k">0</span>)    <span class="c">// ok:true can still be empty</span>
  <span class="k">return</span> { note: <span class="s">"no matches"</span> };
<span class="k">const</span> top = found.<span class="s">data</span>.projects[<span class="k">0</span>];       <span class="c">// payloads live under .data</span>
<span class="k">return await</span> <span class="p">${secondService}.</span><span class="p">${secondOp}</span>({ q: <span class="s">\`\${top.name} liquidity\`</span> });  <span class="c">// composition</span></pre>
  <div class="trace-note">Every service call resolves to <b>{ ok: true, data, asOf }</b> or
    <b>{ ok: false, error }</b>. It never throws across the tool boundary.</div>
</div>`;
}

/**
 * A function rather than a module-scope constant so the docs body is built on
 * demand instead of retained in memory for routes that only import shared styles.
 */
function docsBody(): string {
  const counts = getDocCatalogCounts();
  const helperList = DOC_CODEMODE_HELPERS.map(
    (helper, index) =>
      `${index === DOC_CODEMODE_HELPERS.length - 1 ? "and " : ""}<code>${helper}</code>`
  ).join(", ");
  return `
<h1>Stellar Raven documentation</h1>
<p class="eff">How Raven works, how to connect, and how to fix problems</p>
<nav class="docs-jump" aria-label="On this page">
  <a href="#connect">Connect your agent</a>
  <a href="#first-question">First question</a>
  <a href="#tools">The two tools</a>
  <a href="#sources">Source families</a>
  <a href="#troubleshooting">Troubleshooting</a>
  <a href="#help">Get help</a>
</nav>

<h2>What Raven is</h2>
<p class="lead">Stellar Raven is a remote Model Context Protocol (MCP) server that gives AI agents
Stellar documentation and ecosystem context through one connection.</p>
<p>Raven exposes exactly two tools over a single catalog of
<b>${counts.operations} operations</b>,
<b>${counts.skills} skills</b>, and
<b>${counts.sections} sections</b>. One browser sign-in covers everything;
you never handle API keys for the underlying services.</p>

<h2 id="connect">Connect your agent</h2>
<p>Add <code>https://raven.stellar.org/mcp</code> to any MCP client that supports streamable HTTP
and OAuth — Claude Desktop, Claude Code, Cursor, Codex, VS Code, and others.
See the <a href="/#connect">setup commands for your client</a>.</p>
<p>If your connection uses <code>raven.stellar.buzz</code> or <code>agents.stellar.buzz</code>,
it remains supported, including OAuth sign-in and token refresh on that host. Browser pages
redirect here. Use <code>https://raven.stellar.org/mcp</code> for new connections.</p>
<ul>
  <li>The client starts an <b>OAuth sign-in in your browser</b>. Sign in once and approve the connection.</li>
  <li>Access tokens last <b>1 hour</b>; compatible clients refresh them automatically within a fixed
    <b>90-day</b> authorization window before you sign in again.</li>
  <li>No per-service keys are ever issued to your agent. All upstream service credentials stay
    on Raven's server.</li>
</ul>

<h2 id="first-question">Ask your first question</h2>
<p>Once your client connects, ask it: <q>Use Stellar Raven to find the official Stellar RPC
documentation for checking a submitted transaction. Cite the source and explain how to read
the transaction status.</q></p>
<p>Follow the documentation link in the answer to confirm the method and status values.
You can also try the question in the <a href="/playground">Raven playground</a>.</p>

<h2 id="tools">The two tools</h2>
<p><b>search</b> ranks exposed operations and whole skills against your question. Operation hits
carry a ready-to-call TypeScript signature. Skill hits
list their <code>availableSections</code> instead — individual skill sections are not searchable,
so your agent reads them by exact section id. <b>execute</b> takes that shortlist and runs one
JavaScript script inside a sandboxed isolate with <b>no network access</b>. Service operations run
through host-side adapters that hold the upstream credentials and enforce policy.
The seven allowed codemode helpers (${helperList}) are functions on one host provider,
inside the same sandbox boundary. This is the working loop:</p>
${docTrace()}

<h2 id="sources">The five source families</h2>
<p>Each family answers different questions:</p>
<ul>
  <li><b>Lumenloop</b> (lumenloop.*), run by the independent
    <a href="https://lumenloop.com/" target="_blank" rel="noopener">Lumen Loop</a> team — community and editorial ecosystem intelligence: the project
    directory, news and articles, talks and podcasts, events, jobs, DAO proposals, SCF funding records, and dated knowledge notes.</li>
  <li><b>Scout</b> (scout.*), run by the
    <a href="https://stellarlight.xyz/" target="_blank" rel="noopener">Stellar Light</a> team — the live ecosystem graph: projects, repos, builders, partners,
    hackathons, audits, and stablecoins.</li>
  <li><b>Stellar Docs</b> (stellarDocs.*), run by the Stellar Development Foundation — official Stellar documentation. The authority for
    protocol behavior, standards status, and API shapes.</li>
  <li><b>stellar.org</b> (stellarOrg.*), the Stellar Development Foundation's own website — SDF's strategy, roadmap,
    programs, and the service-provider and audited-project directories. Blog, press, and events are left to Scout and Lumenloop.</li>
  <li><b>Skills</b> (skills.*), the Stellar Development Foundation's official developer skills — pinned
    operational playbooks read section by section: tested build, integration, security, and data
    procedures.</li>
</ul>
<h2 id="troubleshooting">Troubleshooting</h2>
<ul>
  <li><b>Read the envelope first.</b> Every service call resolves to
    <code>{ ok: true, data, asOf, asOfBasis, caveat? }</code> or <code>{ ok: false, error }</code>. Payload fields live under <code>.data</code> — read
    <code>r.data.projects</code>, never <code>r.projects</code>.
    <code>codemode.artifact.info</code> and <code>codemode.artifact.read</code> use the same
    envelope without the <code>asOf</code> and <code>caveat</code> signals. The discovery helpers answer at the top level instead: <code>codemode.search</code>
    gives <code>r.hits</code>, <code>codemode.describe</code> gives entry fields such as
    <code>r.signature</code> and <code>r.inputSchema</code>. <code>codemode.skill.read(id)</code>
    gives <code>r.data.content</code>, and <code>codemode.skill.read(id, { sections })</code> gives
    <code>r.data.sections</code>, an array of <code>{ section, content, url }</code> in request
    order.</li>
  <li><b>An empty answer may not be an answer.</b> An <code>error.kind</code> of
    <code>"error"</code> means the call failed. A kind of <code>"soft-empty"</code> means the
    service answered with nothing — that is inconclusive, not proof something does not exist.
    An ok result can also carry a <code>caveat</code>: <code>"no-rows"</code> when it has no
    rows, or <code>"unverified-match"</code> when its rows are only similarity, research, or
    spelling-corrected matches. A <code>"no-rows"</code> result is still ok data, not a
    <code>"soft-empty"</code> error. When the query names a document by identifier (for
    example a SEP or CAP number) and a row's source label and URL name that same document, the
    result also lists that row in <code>exactRows</code> as <code>{ index, key }</code>; the
    <code>caveat</code> stays and the other rows remain candidates.
    Widen the search across families before concluding a negative. Each ok result also carries
    <code>asOf</code>: the upstream data date when the service states one, else the time Raven
    observed the response.</li>
  <li><b>Big results get truncated.</b> Output is capped near the model's context budget. When a
    truncated response reports an available artifact, read the full payload back inside execute
    with <code>codemode.artifact.read(id)</code>, then return only the fields you need. Artifacts
    expire after seven days, are stored only for signed-in MCP clients — API-key and Playground
    calls get none — and payloads above 2 MiB skip storage. When no artifact is reported, inspect
    the operation's signature before using arguments like <code>limit</code> or
    <code>fields</code> — only some operations accept them. The general fallback is to project the
    result in JavaScript — return just the fields you need — or split the script into smaller
    calls.</li>
  <li><b>Service health.</b> Check <code>/health</code> for the service heartbeat and
    <code>/health/skills</code> for playbook availability. Both are public and need no sign-in.</li>
  <li><b>Sign-in fails or loops.</b> The sign-in happens in your browser through WorkOS AuthKit;
    approve the Terms acknowledgement checkbox on the consent screen. After 90 days your client
    must send you through sign-in again — this is expected. If a client cannot complete OAuth at
    all, ask the operator for a named API key and send
    <code>Authorization: Bearer name:token</code> instead.</li>
</ul>

<h2 id="help">Get help</h2>
<p>Ask in <b>#raven</b> in the <a href="https://discord.gg/stellardev" target="_blank" rel="noopener">Stellar
Developers Discord</a>. That channel is the support channel for Raven. Use it for connection
problems, catalog questions, and failures this page does not resolve.</p>
<p>Report a security vulnerability privately instead: use GitHub private vulnerability reporting on
<a href="https://github.com/stellar-experimental/stellar-raven" target="_blank" rel="noopener">stellar-experimental/stellar-raven</a>,
or email <a href="mailto:frontier@stellar.org">frontier@stellar.org</a>. Do not post a
vulnerability in Discord.</p>
`;
}

const DOCS_TITLE = "Connect to Stellar Raven MCP · Setup and troubleshooting";
const DOCS_DESCRIPTION =
  "How to connect your AI agent to Stellar Raven, what search and execute do, and how to troubleshoot common failures.";

const DOCS_JSONLD = jsonLdScript({
  "@context": "https://schema.org",
  "@type": "TechArticle",
  "@id": `https://${HOST}/docs#article`,
  headline: "Stellar Raven documentation",
  name: DOCS_TITLE,
  description: DOCS_DESCRIPTION,
  url: `https://${HOST}/docs`,
  mainEntityOfPage: `https://${HOST}/docs`,
  image: OG_IMAGE,
  inLanguage: "en",
  isPartOf: { "@id": `https://${HOST}/#website` },
  about: { "@id": `https://${HOST}/#app` },
  author: { "@type": "Organization", name: "Stellar", url: "https://stellar.org" },
  publisher: { "@type": "Organization", name: "Stellar", url: "https://stellar.org" }
});

export function docsPage(): string {
  return (
    head(DOCS_TITLE, DOCS_DESCRIPTION, BASE + DOCS_CSS, DOCS_JSONLD, false, "/docs") +
    `<div class="stage"></div><div class="scrim"></div>` +
    renderSiteHeader({
      label: "codemode",
      links: [
        { href: "/", label: "Home" },
        { href: "/playground", label: "Playground" }
      ]
    }) +
    `<main class="docs">${docsBody()}</main>` +
    siteFooter() +
    `</body></html>`
  );
}

export const DOCS_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=300",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; " +
    "frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
};

// Consent omits `form-action`: Chromium can block OAuth consent POST/redirect chains when set.
// Explicit approval and the double-submit CSRF token protect the POST; browser-bound state protects /callback.

export const LANDING_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=300",
  "content-security-policy":
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
    "font-src 'self'; img-src data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; " +
    "form-action 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer"
};

export const CONSENT_HEADERS: Record<string, string> = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  // The consent URL carries the client's `state` and `code_challenge` in its
  // query string, and this page invites the user to click through to /terms
  // and to the Stellar privacy policy. The default referrer policy would send
  // that whole URL on the same-origin hop — straight into request logs — so
  // send no referrer at all. Matches the /callback interstitial.
  "referrer-policy": "no-referrer",
  "content-security-policy":
    `default-src 'none'; script-src '${CONSENT_SCRIPT_SHA256}'; style-src 'unsafe-inline'; ` +
    "font-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff"
};

// ---------------------------------------------------------------------------
// Crawler surfaces — robots.txt + sitemap.xml. Canonical host is HOST
// (raven.stellar.org); the OAuth/API paths are disallowed since they carry no
// indexable content. Wired to routes in auth/workos.ts.
// ---------------------------------------------------------------------------

export function robotsTxt(): string {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /authorize",
    "Disallow: /callback",
    "Disallow: /playground",
    "Disallow: /mcp",
    `Sitemap: https://${HOST}/sitemap.xml`,
    ""
  ].join("\n");
}

export function sitemapXml(): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `  <url><loc>https://${HOST}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>\n` +
    `  <url><loc>https://${HOST}/docs</loc><changefreq>monthly</changefreq><priority>0.7</priority></url>\n` +
    `  <url><loc>https://${HOST}/terms</loc><changefreq>yearly</changefreq><priority>0.3</priority></url>\n` +
    `</urlset>\n`
  );
}

export const ROBOTS_HEADERS: Record<string, string> = {
  "content-type": "text/plain; charset=utf-8",
  "cache-control": "public, max-age=86400"
};

export const SITEMAP_HEADERS: Record<string, string> = {
  "content-type": "application/xml; charset=utf-8",
  "cache-control": "public, max-age=86400"
};

/**
 * Plain-text overview for coding agents and LLMs (GET /llms.txt).
 * Calls `getDocCatalogCounts()` on demand so cold boots stay lazy.
 */
export function llmsTxt(): string {
  const counts = getDocCatalogCounts();
  return [
    "# Stellar Raven",
    "",
    "> Remote Model Context Protocol (MCP) server giving AI agents Stellar documentation, live ecosystem data, community intelligence, and tested developer playbooks through one OAuth connection.",
    "",
    `- MCP endpoint: https://${HOST}/mcp (streamable HTTP + OAuth, no per-service API keys)`,
    `- Catalog: ${counts.operations} operations, ${counts.skills} skills, ${counts.sections} sections`,
    "- Tools: `search` (ranks operations and skills) and `execute` (runs a single sandboxed JavaScript script with no outbound network access)",
    "",
    "## Source families",
    "- Lumenloop (`lumenloop.*`): community and editorial ecosystem intelligence (projects, news, talks, events, jobs, DAO proposals, SCF funding, knowledge notes)",
    "- Scout (`scout.*`): live Stellar ecosystem graph (projects, repos, builders, partners, hackathons, audits, stablecoins)",
    "- Stellar Docs (`stellarDocs.*`): official Stellar protocol, Soroban, RPC, and SEP/CAP documentation",
    "- stellar.org (`stellarOrg.*`): Stellar Development Foundation strategy, roadmap, programs, and directories",
    "- Skills (`skills.*`): pinned official SDF developer playbooks read section by section",
    "",
    "## Links",
    `- [Home](https://${HOST}/): Setup commands for Claude, Cursor, Codex, VS Code, and other MCP clients`,
    `- [Documentation](https://${HOST}/docs): How Raven works, tool envelopes, and troubleshooting`,
    `- [Playground](https://${HOST}/playground): Interactive browser trial`,
    `- [Terms of Service](https://${HOST}/terms)`,
    `- [Health](https://${HOST}/health): Public service heartbeat`,
    `- [Skill Health](https://${HOST}/health/skills): Public playbook availability check`,
    "- [GitHub](https://github.com/stellar-experimental/stellar-raven)",
    "- [Discord](https://discord.gg/stellardev): #raven support channel",
    ""
  ].join("\n");
}

export const LLMS_HEADERS: Record<string, string> = {
  "content-type": "text/plain; charset=utf-8",
  "cache-control": "public, max-age=86400",
  "x-content-type-options": "nosniff"
};

/**
 * Public MCP server discovery document (GET /.well-known/mcp.json).
 * Intentionally advertises the canonical raven.stellar.org host even when
 * fetched on legacy alias hosts so new client discovery targets the canonical URL.
 */
export function mcpDiscoveryJson(): string {
  return JSON.stringify(
    {
      name: "Stellar Raven",
      description:
        "Remote MCP server giving AI agents Stellar documentation, live ecosystem data, community intelligence, and tested developer playbooks through one connection.",
      url: `https://${HOST}/mcp`,
      transport: "streamable-http",
      authentication: {
        type: "oauth2",
        metadata: `https://${HOST}/.well-known/oauth-protected-resource/mcp`
      },
      documentation: `https://${HOST}/docs`,
      homepage: `https://${HOST}/`,
      tools: ["search", "execute"]
    },
    null,
    2
  );
}

export const MCP_DISCOVERY_HEADERS: Record<string, string> = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "public, max-age=86400",
  "x-content-type-options": "nosniff",
  "access-control-allow-origin": "*"
};
