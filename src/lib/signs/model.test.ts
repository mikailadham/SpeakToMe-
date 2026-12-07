import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/mysign.json";
import { decodeFloat16, SignNet, topGuesses, type ModelManifest } from "./model";

const manifest = JSON.parse(readFileSync(fixtures.model, "utf8")) as ModelManifest;
const bytes = readFileSync(fixtures.model.replace("model.json", manifest.weights));
const net = new SignNet(manifest, decodeFloat16(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));

describe("SignNet matches the PyTorch model", () => {
  for (const c of fixtures.cases) {
    it(c.name, () => {
      const logits = net.logits(Float32Array.from(c.features));
      expect(logits.length).toBe(manifest.signs.length);
      let worst = 0;
      logits.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - c.logits[i]))));
      expect(worst).toBeLessThan(5e-3);
    });
  }
});

describe("decodeFloat16", () => {
  it("decodes normal, subnormal and special values", () => {
    const half = new Uint16Array([0x3c00, 0xc000, 0x0001, 0x7bff, 0x0000, 0x7c00, 0x3555]);
    const out = decodeFloat16(half.buffer);
    expect(Array.from(out.slice(0, 6))).toEqual([1, -2, 2 ** -24, 65504, 0, Infinity]);
    expect(out[6]).toBeCloseTo(1 / 3, 3);
  });
});

describe("topGuesses", () => {
  const small: ModelManifest = {
    ...manifest,
    signs: [
      { gloss: "ANGRY(I)", en: "angry", ms: "marah" },
      { gloss: "HAPPY", en: "happy", ms: "gembira" },
      { gloss: "ANGRY(II)", en: "angry", ms: "marah" },
    ],
  };

  it("adds up the variants of one word and sorts by probability", () => {
    const guesses = topGuesses(small, Float32Array.from([1, 1.5, 1]), "ms");
    expect(guesses.map((g) => g.word)).toEqual(["marah", "gembira"]);
    expect(guesses[0].glosses).toEqual(["ANGRY(I)", "ANGRY(II)"]);
    expect(guesses[0].p + guesses[1].p).toBeCloseTo(1);
  });
});
