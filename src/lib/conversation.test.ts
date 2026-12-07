import { describe, expect, it } from "vitest";
import { PHRASES, settingsFromSearch } from "./conversation";

describe("settingsFromSearch", () => {
  it("reads sign and spoken language from the query", () => {
    expect(settingsFromSearch("?sign=asl&spoken=en-US", "ms")).toEqual({ sign: "asl", spoken: "en-US" });
  });

  it("falls back to BIM and the interface language", () => {
    expect(settingsFromSearch("", "ms")).toEqual({ sign: "bim", spoken: "ms-MY" });
    expect(settingsFromSearch("", "en")).toEqual({ sign: "bim", spoken: "en-US" });
  });

  it("ignores unknown values", () => {
    expect(settingsFromSearch("?sign=xyz&spoken=fr-FR", "en")).toEqual({ sign: "bim", spoken: "en-US" });
  });
});

describe("PHRASES", () => {
  it("have unique ids and text in both spoken languages", () => {
    expect(new Set(PHRASES.map((p) => p.id)).size).toBe(PHRASES.length);
    for (const p of PHRASES) {
      expect(p["en-US"]).toMatch(/\S/);
      expect(p["ms-MY"]).toMatch(/\S/);
    }
  });
});
