import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateCase } from "../eval/qa/compile-qa.mjs";
import { decodeStrkey, findStrkeyCandidates, strkeyFindings } from "../eval/qa/strkey.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ACCOUNT = "GBWMQUGPPLSC62YPGD5CEHATOQRQMNLNAV2TMEXJ4ZYOTY4TJD6J2P45";
const CONTRACT = "CBQDK4Y3B2RYUSXE6JYYTHB6AIW655FPGE4OW7A2BWDZXZ5RALQ3UK3P";
const SEP_ACCOUNT = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const SEP_CONTRACT = "CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA";
// Version byte 7 << 3 (56) over the SEP-23 32-byte payload with a valid CRC16-XMODEM checksum.
const UNKNOWN_VERSION = "HA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVLHX";

function mutate(text, index = 10) {
  const replacement = text[index] === "A" ? "B" : "A";
  return `${text.slice(0, index)}${replacement}${text.slice(index + 1)}`;
}

describe("QA strkey validation", () => {
  it("decodes valid account and contract keys, including SEP-23 vectors", () => {
    for (const key of [ACCOUNT, SEP_ACCOUNT]) {
      expect(decodeStrkey(key)).toMatchObject({ ok: true, version: "account" });
    }
    for (const key of [CONTRACT, SEP_CONTRACT]) {
      expect(decodeStrkey(key)).toMatchObject({ ok: true, version: "contract" });
    }
  });

  it.each([
    ["account", ACCOUNT],
    ["contract", CONTRACT]
  ])("rejects transcription, length, and alphabet defects in a %s key", (_type, key) => {
    expect(decodeStrkey(mutate(key))).toMatchObject({ ok: false, reason: expect.stringMatching(/CRC16/) });
    expect(decodeStrkey(key.slice(0, -1))).toMatchObject({ ok: false });
    expect(decodeStrkey(`${key.slice(0, 8)}0${key.slice(9)}`)).toMatchObject({
      ok: false,
      reason: expect.stringMatching(/non-base32/)
    });
  });

  it("rejects an unknown version byte with a valid checksum", () => {
    expect(decodeStrkey(UNKNOWN_VERSION)).toEqual({
      ok: false,
      reason: "unknown version byte 56"
    });
  });

  it.each([
    "GAAAAAAAACGC6",
    "MA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUAAAAAAAAAAAACJUR"
  ])("rejects the SEP-23 invalid strkey vector %s", (key) => {
    expect(decodeStrkey(key)).toMatchObject({ ok: false });
  });

  it("finds candidate tokens and reports their JSON paths", () => {
    const broken = mutate(ACCOUNT);
    expect(findStrkeyCandidates(`valid ${CONTRACT}; broken ${broken}`)).toEqual([CONTRACT, broken]);
    expect(strkeyFindings({ golden: { keyFacts: [CONTRACT, `issuer ${broken}`] } })).toEqual([
      { path: "$.golden.keyFacts[1]", token: broken, reason: "CRC16 checksum mismatch" }
    ]);
  });

  it("rejects a CRC-broken strkey through the case compiler hook", () => {
    const fixturePath = "soroban/q-fixture-gospel.json";
    const kase = JSON.parse(readFileSync(join(ROOT, "test/fixtures/qa-corpus/gospel-before.json"), "utf8"));
    expect(validateCase(fixturePath, kase)).toBe(kase);

    const broken = mutate(ACCOUNT);
    kase.golden.answer = `The issuer account is ${broken}.`;

    let caught;
    try {
      validateCase(fixturePath, kase);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught.message).toContain("invalid strkey at $.golden.answer (CRC16 checksum mismatch)");
    expect(caught.message).not.toContain(broken);
  });
});
