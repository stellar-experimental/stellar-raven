import { describe, expect, it } from "vitest";
import { selectLatinWoff2Url } from "../scripts/gen-site-fonts.mjs";

describe("selectLatinWoff2Url", () => {
  it("selects the explicit /* latin */ block rather than the largest subset", () => {
    const css = `
/* cyrillic-ext */
@font-face {
  font-family: 'IBM Plex Sans';
  src: url(https://fonts.gstatic.com/s/ibmplexsans/v19/cyr.woff2) format('woff2');
  unicode-range: U+0460-052F;
}
/* latin-ext */
@font-face {
  font-family: 'IBM Plex Sans';
  src: url(https://fonts.gstatic.com/s/ibmplexsans/v19/lat-ext.woff2) format('woff2');
  unicode-range: U+0100-02BA;
}
/* latin */
@font-face {
  font-family: 'IBM Plex Sans';
  src: url(https://fonts.gstatic.com/s/ibmplexsans/v19/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}
`;
    expect(selectLatinWoff2Url(css, "test")).toBe("https://fonts.gstatic.com/s/ibmplexsans/v19/latin.woff2");
  });

  it("falls back to explicit U+0000-00FF range when comments are absent and throws when ambiguous", () => {
    const noComments = `@font-face { src: url(https://fonts.gstatic.com/a.woff2); unicode-range: U+0000-00FF; }`;
    expect(selectLatinWoff2Url(noComments, "test")).toBe("https://fonts.gstatic.com/a.woff2");
    expect(() => selectLatinWoff2Url("/* cyrillic */ @font-face { src: url(https://fonts.gstatic.com/c.woff2); }", "test")).toThrow(
      /expected exactly 1 latin @font-face/
    );
    const ambiguous = `
/* latin */ @font-face { src: url(https://fonts.gstatic.com/a.woff2); }
/* latin */ @font-face { src: url(https://fonts.gstatic.com/b.woff2); }
`;
    expect(() => selectLatinWoff2Url(ambiguous, "test")).toThrow(/expected exactly 1 latin @font-face/);
  });
});
