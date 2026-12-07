import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Captioner, errorFromCode, type CaptionState } from "./captions";

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  aborted = false;

  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {
    this.started = true;
  }
  abort() {
    this.aborted = true;
    this.onend?.();
  }
  result(text: string, isFinal: boolean) {
    const results = [{ isFinal, 0: { transcript: text } }];
    this.onresult?.({ resultIndex: 0, results });
  }
  end() {
    this.onend?.();
  }
  fail(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
}

const latest = () => FakeRecognition.instances.at(-1)!;

function setup(lang = "ms-MY") {
  const finals: string[] = [];
  const interims: string[] = [];
  const states: CaptionState[] = [];
  const captioner = new Captioner(lang, {
    onFinal: (text) => finals.push(text),
    onInterim: (text) => interims.push(text),
    onState: (state) => states.push(state),
  });
  return { captioner, finals, interims, state: () => states.at(-1) };
}

beforeEach(() => {
  FakeRecognition.instances = [];
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Captioner", () => {
  it("starts continuous recognition in the chosen language", () => {
    const { captioner, state } = setup("ms-MY");
    captioner.start();
    expect(latest().started).toBe(true);
    expect(latest().lang).toBe("ms-MY");
    expect(latest().continuous).toBe(true);
    expect(latest().interimResults).toBe(true);
    expect(state()).toEqual({ listening: true, paused: false, error: undefined });
  });

  it("reports interim and final text", () => {
    const { captioner, finals, interims } = setup();
    captioner.start();
    latest().result("apa kha", false);
    latest().result(" apa khabar ", true);
    expect(interims).toContain("apa kha");
    expect(finals).toEqual(["apa khabar"]);
  });

  it("restarts after the browser ends a session", () => {
    const { captioner } = setup();
    captioner.start();
    vi.advanceTimersByTime(5000);
    latest().end();
    expect(FakeRecognition.instances).toHaveLength(1);
    vi.advanceTimersByTime(100);
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(latest().started).toBe(true);
  });

  it("stops for good when the microphone is blocked", () => {
    const { captioner, state } = setup();
    captioner.start();
    latest().fail("not-allowed");
    vi.advanceTimersByTime(10_000);
    expect(FakeRecognition.instances).toHaveLength(1);
    expect(state()).toEqual({ listening: false, paused: false, error: "mic-blocked" });
  });

  it("keeps going after silence", () => {
    const { captioner, state } = setup();
    captioner.start();
    vi.advanceTimersByTime(5000);
    latest().fail("no-speech");
    vi.advanceTimersByTime(100);
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(state()?.listening).toBe(true);
  });

  it("pauses while the app speaks and resumes afterwards", () => {
    const { captioner, state } = setup();
    captioner.start();
    captioner.pause();
    expect(latest().aborted).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(FakeRecognition.instances).toHaveLength(1);
    expect(state()).toMatchObject({ listening: true, paused: true });
    captioner.resume();
    expect(FakeRecognition.instances).toHaveLength(2);
    expect(state()).toMatchObject({ listening: true, paused: false });
  });

  it("does not restart after stop", () => {
    const { captioner, state } = setup();
    captioner.start();
    captioner.stop();
    vi.advanceTimersByTime(5000);
    expect(FakeRecognition.instances).toHaveLength(1);
    expect(state()?.listening).toBe(false);
  });

  it("backs off and gives up when sessions keep ending at once", () => {
    const { captioner, state } = setup();
    captioner.start();
    const delays: number[] = [];
    for (let i = 0; i < 6; i++) {
      latest().end();
      const before = Date.now();
      vi.advanceTimersToNextTimer();
      delays.push(Date.now() - before);
    }
    expect(delays.slice(0, 5)).toEqual([500, 1000, 2000, 4000, 4000]);
    expect(FakeRecognition.instances).toHaveLength(6);
    expect(state()).toMatchObject({ listening: false, error: "other" });
  });

  it("restarts in the new language when it changes", () => {
    const { captioner } = setup("ms-MY");
    captioner.start();
    captioner.setLang("en-US");
    expect(latest().lang).toBe("en-US");
    expect(latest().started).toBe(true);
  });

  it("reports unsupported browsers", () => {
    vi.unstubAllGlobals();
    const { captioner, state } = setup();
    captioner.start();
    expect(state()).toMatchObject({ listening: false, error: "unsupported" });
  });
});

describe("errorFromCode", () => {
  it("treats silence and aborts as passing", () => {
    expect(errorFromCode("no-speech")).toBeNull();
    expect(errorFromCode("aborted")).toBeNull();
  });

  it("maps lasting errors", () => {
    expect(errorFromCode("not-allowed")).toBe("mic-blocked");
    expect(errorFromCode("network")).toBe("network");
    expect(errorFromCode("language-not-supported")).toBe("language");
    expect(errorFromCode("something-new")).toBe("other");
  });
});
