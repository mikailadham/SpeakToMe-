// Interface text in English and Bahasa Melayu.
// Malay strings should be checked by a native speaker; see CONTRIBUTING.md.

export type Lang = "en" | "ms";
export const LANGS: Lang[] = ["en", "ms"];

const en = {
  "meta.description":
    "Free, open-source web app for face-to-face conversation between Deaf and hearing people, in Malaysian Sign Language (BIM) and ASL.",
  "nav.home": "Home",
  "nav.switchLang": "Bahasa Melayu",

  "home.tagline": "Face-to-face conversation between Deaf and hearing people.",
  "home.intro":
    "Stand your phone between you, facing the person who signs. What is said out loud appears as captions, and typed replies are spoken aloud.",
  "home.soon": "Reading BIM signs through the camera is in early testing. ASL comes later.",
  "home.signLang": "Sign language",
  "home.spokenLang": "Spoken language",
  "home.start": "Start a conversation",
  "home.howTitle": "How it works",
  "home.how1": "Stand the phone so its screen and camera face the person who signs.",
  "home.how2": "Tap Start listening. What the hearing person says appears as large captions.",
  "home.how3": "The signer signs one word at a time, types a reply or taps a quick phrase, and the phone says it out loud.",
  "home.privacyTitle": "Private by design",
  "home.privacy":
    "Camera video stays on your phone. Nothing you say or type is saved. Captions use your browser's speech service.",
  "home.openSource": "Speak To Me is free and open source.",
  "home.contribute": "Help build it",

  "lang.bim": "BIM (Bahasa Isyarat Malaysia)",
  "lang.asl": "ASL (American Sign Language)",
  "lang.ms-MY": "Bahasa Melayu",
  "lang.en-US": "English",

  "notice.interpreter":
    "Speak To Me helps with everyday conversation. For medical, legal or other important matters, use a professional sign language interpreter.",

  "talk.title": "Conversation",
  "talk.change": "Change",
  "talk.captions": "Captions",
  "talk.captionsEmpty": "Captions of what is said out loud appear here.",
  "talk.listen": "Start listening",
  "talk.stopListening": "Stop listening",
  "talk.listening": "Listening…",
  "talk.paused": "Paused while speaking",
  "talk.sttUnsupported":
    "This browser can't make captions. Try Chrome on Android, or Safari on iPhone.",
  "talk.micBlocked": "Microphone access is blocked. Allow it in your browser settings, then try again.",
  "talk.sttNetwork": "Captions need an internet connection.",
  "talk.sttLanguage": "This browser can't make captions in this language. Try switching the spoken language.",
  "talk.sttError": "Captions stopped because of an error. Tap Start listening to try again.",
  "talk.reply": "Reply",
  "talk.replyPlaceholder": "Type a reply to say out loud",
  "talk.speak": "Say it",
  "talk.noVoice": "This device has no voice for this language, so the reply is shown but not spoken.",
  "talk.phrases": "Quick phrases",
  "talk.transcript": "Conversation so far",
  "talk.transcriptEmpty": "Nothing yet.",
  "talk.clear": "Clear",
  "talk.speaker": "Spoken",
  "talk.signer": "Signer",
  "talk.textSize": "Text size",
  "talk.smaller": "Smaller text",
  "talk.larger": "Larger text",

  "camera.title": "Camera",
  "camera.start": "Turn on camera",
  "camera.stop": "Turn off camera",
  "camera.loading": "Loading hand tracking…",
  "camera.note": "Video stays on this device. Nothing is recorded or sent anywhere.",
  "camera.blocked": "Camera access is blocked. Allow it in your browser settings, then try again.",
  "camera.unavailable": "No camera was found on this device.",
  "camera.error": "Hand tracking couldn't start on this device.",
  "camera.hands": "Hands seen",

  "signs.title": "Signs read",
  "signs.hint": "Sign one word at a time. Lower your hands after each sign.",
  "signs.cameraOff": "Turn on the camera to read signs.",
  "signs.loading": "Loading sign reading…",
  "signs.error": "Sign reading couldn't load. Hand tracking still works.",
  "signs.asl": "Reading ASL isn't available yet. Hand tracking still works.",
  "signs.reading": "Reading sign…",
  "signs.empty": "Signs appear here as words.",
  "signs.unsure": "Not sure",
  "signs.alternatives": "Or did you mean",
  "signs.undo": "Remove last word",
  "signs.about": "Early version. It knows 1,000 BIM signs from the MySign dataset and often gets them wrong.",
} as const;

export type Key = keyof typeof en;
export const KEYS = Object.keys(en) as Key[];

const ms: Record<Key, string> = {
  "meta.description":
    "Aplikasi web percuma dan sumber terbuka untuk perbualan bersemuka antara orang Pekak dan orang dengar, dalam Bahasa Isyarat Malaysia (BIM) dan ASL.",
  "nav.home": "Utama",
  "nav.switchLang": "English",

  "home.tagline": "Perbualan bersemuka antara orang Pekak dan orang dengar.",
  "home.intro":
    "Dirikan telefon di antara anda, menghadap orang yang berisyarat. Apa yang dituturkan dipaparkan sebagai kapsyen, dan balasan yang ditaip akan dibacakan dengan kuat.",
  "home.soon": "Fungsi membaca isyarat BIM melalui kamera sedang dalam ujian awal. ASL akan menyusul.",
  "home.signLang": "Bahasa isyarat",
  "home.spokenLang": "Bahasa pertuturan",
  "home.start": "Mula berbual",
  "home.howTitle": "Cara ia berfungsi",
  "home.how1": "Dirikan telefon supaya skrin dan kameranya menghadap orang yang berisyarat.",
  "home.how2": "Tekan Mula mendengar. Apa yang dituturkan oleh orang dengar dipaparkan sebagai kapsyen besar.",
  "home.how3": "Orang yang berisyarat membuat isyarat satu perkataan demi satu, menaip balasan atau menekan frasa pantas, dan telefon menuturkannya dengan kuat.",
  "home.privacyTitle": "Privasi terjamin",
  "home.privacy":
    "Video kamera kekal dalam telefon anda. Apa yang anda tuturkan atau taip tidak disimpan. Kapsyen menggunakan perkhidmatan pertuturan pelayar anda.",
  "home.openSource": "Speak To Me percuma dan sumber terbuka.",
  "home.contribute": "Bantu membinanya",

  "lang.bim": "BIM (Bahasa Isyarat Malaysia)",
  "lang.asl": "ASL (Bahasa Isyarat Amerika)",
  "lang.ms-MY": "Bahasa Melayu",
  "lang.en-US": "Bahasa Inggeris",

  "notice.interpreter":
    "Speak To Me membantu perbualan harian. Untuk urusan perubatan, undang-undang atau urusan penting lain, gunakan jurubahasa isyarat profesional.",

  "talk.title": "Perbualan",
  "talk.change": "Tukar",
  "talk.captions": "Kapsyen",
  "talk.captionsEmpty": "Kapsyen untuk apa yang dituturkan akan dipaparkan di sini.",
  "talk.listen": "Mula mendengar",
  "talk.stopListening": "Berhenti mendengar",
  "talk.listening": "Sedang mendengar…",
  "talk.paused": "Dijeda semasa bertutur",
  "talk.sttUnsupported":
    "Pelayar ini tidak dapat membuat kapsyen. Cuba Chrome di Android, atau Safari di iPhone.",
  "talk.micBlocked": "Akses mikrofon disekat. Benarkan dalam tetapan pelayar anda, kemudian cuba lagi.",
  "talk.sttNetwork": "Kapsyen memerlukan sambungan internet.",
  "talk.sttLanguage": "Pelayar ini tidak dapat membuat kapsyen dalam bahasa ini. Cuba tukar bahasa pertuturan.",
  "talk.sttError": "Kapsyen terhenti kerana ralat. Tekan Mula mendengar untuk cuba lagi.",
  "talk.reply": "Balasan",
  "talk.replyPlaceholder": "Taip balasan untuk dituturkan",
  "talk.speak": "Tuturkan",
  "talk.noVoice": "Peranti ini tiada suara untuk bahasa ini, jadi balasan dipaparkan tetapi tidak dituturkan.",
  "talk.phrases": "Frasa pantas",
  "talk.transcript": "Perbualan setakat ini",
  "talk.transcriptEmpty": "Belum ada apa-apa.",
  "talk.clear": "Padam",
  "talk.speaker": "Dituturkan",
  "talk.signer": "Pengisyarat",
  "talk.textSize": "Saiz teks",
  "talk.smaller": "Teks lebih kecil",
  "talk.larger": "Teks lebih besar",

  "camera.title": "Kamera",
  "camera.start": "Hidupkan kamera",
  "camera.stop": "Matikan kamera",
  "camera.loading": "Memuatkan penjejakan tangan…",
  "camera.note": "Video kekal dalam peranti ini. Tiada apa-apa dirakam atau dihantar ke mana-mana.",
  "camera.blocked": "Akses kamera disekat. Benarkan dalam tetapan pelayar anda, kemudian cuba lagi.",
  "camera.unavailable": "Tiada kamera ditemui pada peranti ini.",
  "camera.error": "Penjejakan tangan tidak dapat dimulakan pada peranti ini.",
  "camera.hands": "Tangan dikesan",

  "signs.title": "Isyarat yang dibaca",
  "signs.hint": "Buat isyarat satu perkataan demi satu. Turunkan tangan selepas setiap isyarat.",
  "signs.cameraOff": "Hidupkan kamera untuk membaca isyarat.",
  "signs.loading": "Memuatkan pembacaan isyarat…",
  "signs.error": "Pembacaan isyarat tidak dapat dimuatkan. Penjejakan tangan masih berfungsi.",
  "signs.asl": "Pembacaan ASL belum tersedia. Penjejakan tangan masih berfungsi.",
  "signs.reading": "Membaca isyarat…",
  "signs.empty": "Isyarat dipaparkan di sini sebagai perkataan.",
  "signs.unsure": "Kurang pasti",
  "signs.alternatives": "Atau maksud anda",
  "signs.undo": "Buang perkataan terakhir",
  "signs.about": "Versi awal. Ia mengenali 1,000 isyarat BIM daripada set data MySign dan kerap tersilap.",
};

const dictionaries: Record<Lang, Record<Key, string>> = { en, ms };

export function translator(lang: Lang) {
  const dict = dictionaries[lang];
  return (key: Key) => dict[key];
}

export function isLang(value: unknown): value is Lang {
  return value === "en" || value === "ms";
}

/** The path of a page in a given interface language: `/talk` or `/ms/talk`. */
export function localePath(lang: Lang, path: string): string {
  const clean = "/" + path.replace(/^\/+/, "");
  if (lang === "en") return clean;
  return clean === "/" ? "/ms/" : `/ms${clean}`;
}

/** Strips the language prefix from a path: `/ms/talk` becomes `/talk`. */
export function pathWithoutLocale(path: string): string {
  const stripped = path.replace(/^\/ms(?=\/|$)/, "");
  return stripped === "" ? "/" : stripped;
}
