// Speaking text aloud with the browser's speech synthesis.

export interface VoiceLike {
  lang: string;
  name: string;
  localService: boolean;
  default: boolean;
}

/**
 * Languages to try for each spoken language, best first. Indonesian voices
 * read Malay well, and many phones have one but no Malay voice.
 */
const FALLBACKS: Record<string, string[]> = {
  ms: ["ms", "id"],
  en: ["en"],
};

const normalize = (lang: string) => lang.replace("_", "-").toLowerCase();

/** Picks the best voice for a BCP 47 language tag such as "ms-MY", or undefined if none fits. */
export function pickVoice<V extends VoiceLike>(voices: readonly V[], lang: string): V | undefined {
  const wanted = normalize(lang);
  const primary = wanted.split("-")[0];
  const rank = (v: V) => (v.localService ? 0 : 1) + (v.default ? 0 : 0.5);
  const best = (list: V[]) => list.sort((a, b) => rank(a) - rank(b))[0];

  const exact = voices.filter((v) => normalize(v.lang) === wanted);
  if (exact.length) return best(exact);
  for (const fallback of FALLBACKS[primary] ?? [primary]) {
    const matches = voices.filter((v) => normalize(v.lang).split("-")[0] === fallback);
    if (matches.length) return best(matches);
  }
  return undefined;
}

export function canSpeak(): boolean {
  return typeof speechSynthesis !== "undefined";
}

/** Resolves with the device's voices; some browsers load them a moment after the page. */
export function loadVoices(timeoutMs = 2000): Promise<SpeechSynthesisVoice[]> {
  if (!canSpeak()) return Promise.resolve([]);
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      speechSynthesis.removeEventListener("voiceschanged", done);
      clearTimeout(timer);
      resolve(speechSynthesis.getVoices());
    };
    const timer = setTimeout(done, timeoutMs);
    speechSynthesis.addEventListener("voiceschanged", done);
  });
}

export interface SpeakOptions {
  onStart?: () => void;
  onEnd?: () => void;
}

/** Speaks text in the given language. Returns false, without speaking, when no suitable voice exists. */
export async function speak(text: string, lang: string, options: SpeakOptions = {}): Promise<boolean> {
  if (!canSpeak()) return false;
  const voice = pickVoice(await loadVoices(), lang);
  if (!voice) return false;

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.rate = 0.95;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    options.onEnd?.();
  };
  utterance.onstart = () => options.onStart?.();
  utterance.onend = end;
  utterance.onerror = end;
  speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
  return true;
}
