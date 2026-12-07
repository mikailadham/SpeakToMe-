// Live captions with the browser's Web Speech API.
//
// Browsers end a recognition session after a pause or a time limit, so the
// Captioner restarts it for as long as the user wants captions. It pauses
// while the app itself is speaking, so the phone doesn't caption its own voice.

export type CaptionError = "unsupported" | "mic-blocked" | "network" | "language" | "other";

export interface CaptionState {
  listening: boolean;
  paused: boolean;
  error?: CaptionError;
}

export interface CaptionerEvents {
  /** Words recognized so far in the current sentence; may still change. */
  onInterim(text: string): void;
  /** A finished sentence. */
  onFinal(text: string): void;
  onState(state: CaptionState): void;
}

interface RecognitionResultList {
  length: number;
  [index: number]: { isFinal: boolean; 0: { transcript: string } };
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { resultIndex: number; results: RecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | undefined {
  const g = globalThis as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition;
}

export function isCaptioningSupported(): boolean {
  return recognitionConstructor() !== undefined;
}

/** Maps a SpeechRecognition error code to a lasting error, or null for a passing one. */
export function errorFromCode(code: string): CaptionError | null {
  switch (code) {
    case "no-speech":
    case "aborted":
      return null;
    case "not-allowed":
    case "service-not-allowed":
    case "audio-capture":
      return "mic-blocked";
    case "network":
      return "network";
    case "language-not-supported":
      return "language";
    default:
      return "other";
  }
}

/** A session that ends sooner than this after starting counts as a failed start. */
const QUICK_END_MS = 1000;

export class Captioner {
  private recognition?: Recognition;
  private wanted = false;
  private paused = false;
  private startedAt = 0;
  private quickEnds = 0;
  private restartTimer?: ReturnType<typeof setTimeout>;
  private error?: CaptionError;

  constructor(
    private lang: string,
    private readonly events: CaptionerEvents,
  ) {}

  get listening(): boolean {
    return this.wanted;
  }

  start(): void {
    if (!isCaptioningSupported()) {
      this.error = "unsupported";
      this.emit();
      return;
    }
    this.wanted = true;
    this.error = undefined;
    this.quickEnds = 0;
    this.launch();
    this.emit();
  }

  stop(): void {
    this.wanted = false;
    this.halt();
    this.emit();
  }

  /** Stops listening while the app speaks. */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.halt();
    this.emit();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.wanted) this.launch();
    this.emit();
  }

  setLang(lang: string): void {
    if (lang === this.lang) return;
    this.lang = lang;
    if (this.recognition) {
      this.halt();
      if (this.wanted && !this.paused) this.launch();
    }
  }

  private halt(): void {
    clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    const recognition = this.recognition;
    this.recognition = undefined;
    if (recognition) {
      recognition.onend = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.abort();
    }
    this.events.onInterim("");
  }

  private launch(): void {
    if (this.recognition || !this.wanted || this.paused) return;
    const Ctor = recognitionConstructor();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognition.lang = this.lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      this.quickEnds = 0;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (result.isFinal) {
          if (text) this.events.onFinal(text);
        } else {
          interim += result[0].transcript;
        }
      }
      this.events.onInterim(interim.trim());
    };

    recognition.onerror = (event) => {
      const error = errorFromCode(event.error);
      if (error) {
        this.wanted = false;
        this.error = error;
        this.emit();
      }
    };

    recognition.onend = () => {
      this.recognition = undefined;
      this.events.onInterim("");
      if (!this.wanted || this.paused) {
        this.emit();
        return;
      }
      // Restart at once after a normal timeout; back off if sessions keep ending straight away.
      const quick = Date.now() - this.startedAt < QUICK_END_MS;
      this.quickEnds = quick ? this.quickEnds + 1 : 0;
      if (this.quickEnds > 5) {
        this.wanted = false;
        this.error = "other";
        this.emit();
        return;
      }
      const delay = quick ? Math.min(500 * 2 ** (this.quickEnds - 1), 4000) : 100;
      this.restartTimer = setTimeout(() => this.launch(), delay);
    };

    this.recognition = recognition;
    this.startedAt = Date.now();
    try {
      recognition.start();
    } catch {
      this.recognition = undefined;
      this.wanted = false;
      this.error = "other";
      this.emit();
    }
  }

  private emit(): void {
    this.events.onState({ listening: this.wanted, paused: this.paused, error: this.error });
  }
}
