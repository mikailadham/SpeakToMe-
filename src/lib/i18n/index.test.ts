import { describe, expect, it } from "vitest";
import { KEYS, LANGS, localePath, pathWithoutLocale, translator } from ".";

describe("dictionaries", () => {
  it("have text for every key in every language", () => {
    for (const lang of LANGS) {
      const t = translator(lang);
      for (const key of KEYS) expect(t(key), `${lang} ${key}`).toMatch(/\S/);
    }
  });
});

describe("localePath", () => {
  it("leaves English paths unprefixed", () => {
    expect(localePath("en", "/")).toBe("/");
    expect(localePath("en", "talk")).toBe("/talk");
  });

  it("prefixes Malay paths with /ms", () => {
    expect(localePath("ms", "/")).toBe("/ms/");
    expect(localePath("ms", "/talk")).toBe("/ms/talk");
  });
});

describe("pathWithoutLocale", () => {
  it("strips the Malay prefix", () => {
    expect(pathWithoutLocale("/ms/talk")).toBe("/talk");
    expect(pathWithoutLocale("/ms/")).toBe("/");
    expect(pathWithoutLocale("/ms")).toBe("/");
  });

  it("leaves other paths alone", () => {
    expect(pathWithoutLocale("/talk")).toBe("/talk");
    expect(pathWithoutLocale("/msx")).toBe("/msx");
  });
});
