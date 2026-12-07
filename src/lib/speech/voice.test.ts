import { describe, expect, it } from "vitest";
import { pickVoice, type VoiceLike } from "./voice";

const voice = (lang: string, name = lang, localService = true): VoiceLike => ({
  lang,
  name,
  localService,
  default: false,
});

describe("pickVoice", () => {
  it("prefers an exact language match", () => {
    const voices = [voice("ms-BN"), voice("ms-MY"), voice("en-US")];
    expect(pickVoice(voices, "ms-MY")?.lang).toBe("ms-MY");
  });

  it("accepts another region of the same language", () => {
    expect(pickVoice([voice("en-GB"), voice("ms-MY")], "en-US")?.lang).toBe("en-GB");
  });

  it("falls back to Indonesian for Malay", () => {
    expect(pickVoice([voice("en-US"), voice("id-ID")], "ms-MY")?.lang).toBe("id-ID");
  });

  it("prefers on-device voices", () => {
    const voices = [voice("ms-MY", "cloud", false), voice("ms-MY", "device", true)];
    expect(pickVoice(voices, "ms-MY")?.name).toBe("device");
  });

  it("handles underscores and case in language tags", () => {
    expect(pickVoice([voice("MS_my")], "ms-MY")?.lang).toBe("MS_my");
  });

  it("returns undefined when nothing fits", () => {
    expect(pickVoice([voice("en-US")], "ms-MY")).toBeUndefined();
    expect(pickVoice([], "en-US")).toBeUndefined();
  });
});
