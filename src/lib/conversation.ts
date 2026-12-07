// Conversation settings and the quick phrases the signer can tap.

import type { Key, Lang } from "./i18n";

export type SignLang = "bim" | "asl";
export type SpokenLang = "ms-MY" | "en-US";

export const SIGN_LANGS: SignLang[] = ["bim", "asl"];
export const SPOKEN_LANGS: SpokenLang[] = ["ms-MY", "en-US"];

export interface ConversationSettings {
  sign: SignLang;
  spoken: SpokenLang;
}

export function defaultSettings(ui: Lang): ConversationSettings {
  return { sign: "bim", spoken: ui === "ms" ? "ms-MY" : "en-US" };
}

/** Reads `?sign=bim&spoken=ms-MY`, falling back to defaults for anything missing or unknown. */
export function settingsFromSearch(search: string, ui: Lang): ConversationSettings {
  const params = new URLSearchParams(search);
  const fallback = defaultSettings(ui);
  const sign = params.get("sign");
  const spoken = params.get("spoken");
  return {
    sign: SIGN_LANGS.includes(sign as SignLang) ? (sign as SignLang) : fallback.sign,
    spoken: SPOKEN_LANGS.includes(spoken as SpokenLang) ? (spoken as SpokenLang) : fallback.spoken,
  };
}

export function signLangKey(sign: SignLang): Key {
  return sign === "bim" ? "lang.bim" : "lang.asl";
}

export function spokenLangKey(spoken: SpokenLang): Key {
  return spoken === "ms-MY" ? "lang.ms-MY" : "lang.en-US";
}

export interface Phrase {
  id: string;
  "ms-MY": string;
  "en-US": string;
}

/** Phrases a Deaf signer often needs with hearing people. Spoken in the conversation's spoken language. */
export const PHRASES: Phrase[] = [
  { id: "hello", "en-US": "Hello", "ms-MY": "Helo" },
  { id: "deaf", "en-US": "I'm Deaf. I use sign language.", "ms-MY": "Saya Pekak. Saya menggunakan bahasa isyarat." },
  { id: "repeat", "en-US": "Please say that again.", "ms-MY": "Tolong ulang sekali lagi." },
  { id: "slower", "en-US": "Please speak more slowly.", "ms-MY": "Tolong cakap perlahan sedikit." },
  { id: "write", "en-US": "Can you write it down?", "ms-MY": "Boleh tolong tuliskan?" },
  { id: "yes", "en-US": "Yes", "ms-MY": "Ya" },
  { id: "no", "en-US": "No", "ms-MY": "Tidak" },
  { id: "understand", "en-US": "I understand.", "ms-MY": "Saya faham." },
  { id: "not-understand", "en-US": "I don't understand.", "ms-MY": "Saya tidak faham." },
  { id: "wait", "en-US": "Please wait a moment.", "ms-MY": "Sila tunggu sebentar." },
  { id: "thanks", "en-US": "Thank you.", "ms-MY": "Terima kasih." },
  { id: "how-much", "en-US": "How much is it?", "ms-MY": "Berapa harganya?" },
  { id: "toilet", "en-US": "Where is the toilet?", "ms-MY": "Di mana tandas?" },
  { id: "help", "en-US": "I need help.", "ms-MY": "Saya perlukan bantuan." },
  { id: "ambulance", "en-US": "Please call an ambulance.", "ms-MY": "Tolong panggil ambulans." },
  { id: "bye", "en-US": "Goodbye.", "ms-MY": "Selamat tinggal." },
];
