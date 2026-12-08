<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import CameraPanel from "./CameraPanel.svelte";
  import { PHRASES, settingsFromSearch, signLangKey, spokenLangKey } from "../lib/conversation";
  import { localePath, translator, type Key, type Lang } from "../lib/i18n";
  import type { Guess } from "../lib/signs/model";
  import { loadBimModel, SignReader } from "../lib/signs/reader";
  import { Captioner, isCaptioningSupported, type CaptionError, type CaptionState } from "../lib/speech/captions";
  import { speak } from "../lib/speech/voice";
  import type { CameraStatus } from "../lib/vision/holistic";

  let { ui }: { ui: Lang } = $props();

  const t = translator(ui);
  const settings = settingsFromSearch(location.search, ui);
  const changeHref = localePath(ui, "/") + location.search;

  interface Message {
    id: number;
    role: "speaker" | "signer";
    text: string;
  }

  let nextId = 1;
  let messages = $state<Message[]>([]);
  let interim = $state("");
  let captions = $state<CaptionState>({ listening: false, paused: false });
  let reply = $state("");
  let noVoice = $state(false);
  let transcriptEnd: HTMLElement;

  const CAPTION_SIZES = [1.5, 2, 2.5, 3, 3.75, 4.5];
  const savedSize = Number(localStorage.getItem("stm.captionSize"));
  let sizeIndex = $state(Number.isInteger(savedSize) && CAPTION_SIZES[savedSize] ? savedSize : 1);

  const spoken = $derived(messages.filter((m) => m.role === "speaker").slice(-2));
  const phrases = PHRASES.map((p) => ({ id: p.id, text: p[settings.spoken] }));

  const errorKeys: Record<CaptionError, Key> = {
    unsupported: "talk.sttUnsupported",
    "mic-blocked": "talk.micBlocked",
    network: "talk.sttNetwork",
    language: "talk.sttLanguage",
    other: "talk.sttError",
  };

  const captioner = new Captioner(settings.spoken, {
    onInterim: (text) => (interim = text),
    onFinal: (text) => add("speaker", text),
    onState: (state) => (captions = state),
  });

  if (!isCaptioningSupported()) captions = { listening: false, paused: false, error: "unsupported" };

  async function add(role: Message["role"], text: string) {
    messages.push({ id: nextId++, role, text });
    await tick();
    transcriptEnd?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function toggleListening() {
    if (captions.listening) captioner.stop();
    else captioner.start();
  }

  async function say(text: string) {
    const clean = text.trim();
    if (!clean) return;
    add("signer", clean);
    const spokenAloud = await speak(clean, settings.spoken, {
      onStart: () => captioner.pause(),
      onEnd: () => captioner.resume(),
    });
    noVoice = !spokenAloud;
  }

  // Sign reading. Each finished sign adds its likeliest word; the signer can
  // pick another guess for the last word, then say the words out loud.
  const UNSURE_BELOW = 0.3;
  const wordLang = settings.spoken === "ms-MY" ? "ms" : "en";

  interface SignedWord {
    id: number;
    guesses: Guess[];
    choice: number;
  }

  let signed = $state<SignedWord[]>([]);
  let signing = $state(false);
  let cameraOn = $state(false);
  let modelState = $state<"idle" | "loading" | "ready" | "error">("idle");
  let reader: SignReader | undefined;

  const lastSigned = $derived(signed.at(-1));
  const isUnsure = (w: SignedWord) => w.choice === 0 && w.guesses[0].p < UNSURE_BELOW;

  async function cameraStatus(status: CameraStatus) {
    cameraOn = status === "on";
    if (!cameraOn) {
      reader?.reset();
      signing = false;
      return;
    }
    if (settings.sign !== "bim" || reader || modelState === "loading") return;
    modelState = "loading";
    try {
      const net = await loadBimModel();
      reader = new SignReader(net, wordLang, {
        onSigning: (on) => (signing = on),
        onSign: (guesses) => signed.push({ id: nextId++, guesses, choice: 0 }),
      });
      modelState = "ready";
    } catch (err) {
      console.error(err);
      modelState = "error";
    }
  }

  function sayWords() {
    say(signed.map((w) => w.guesses[w.choice].word).join(" "));
    signed = [];
  }

  function sendReply(event: SubmitEvent) {
    event.preventDefault();
    say(reply);
    reply = "";
  }

  function resize(step: number) {
    sizeIndex = Math.min(CAPTION_SIZES.length - 1, Math.max(0, sizeIndex + step));
    localStorage.setItem("stm.captionSize", String(sizeIndex));
  }

  onDestroy(() => captioner.stop());
</script>

<main class="talk" style:--caption-size="{CAPTION_SIZES[sizeIndex]}rem">
  <div class="toolbar">
    <p class="pair">
      <span>{t(signLangKey(settings.sign))}</span>
      <span aria-hidden="true">⇄</span>
      <span>{t(spokenLangKey(settings.spoken))}</span>
      <a href={changeHref}>{t("talk.change")}</a>
    </p>
    <div class="sizes" role="group" aria-label={t("talk.textSize")}>
      <button class="button secondary" onclick={() => resize(-1)} disabled={sizeIndex === 0} aria-label={t("talk.smaller")}>A−</button>
      <button class="button secondary" onclick={() => resize(1)} disabled={sizeIndex === CAPTION_SIZES.length - 1} aria-label={t("talk.larger")}>A+</button>
    </div>
  </div>

  <section class="card captions" aria-labelledby="captions-title">
    <h2 id="captions-title" class="label">{t("talk.captions")}</h2>
    <div class="caption-text" lang={settings.spoken.slice(0, 2)}>
      <div aria-live="polite">
        {#each spoken as message, i (message.id)}
          <p class:older={i < spoken.length - 1 || !!interim}>{message.text}</p>
        {/each}
      </div>
      {#if interim}
        <p class="interim">{interim}</p>
      {:else if spoken.length === 0}
        <p class="placeholder">{t("talk.captionsEmpty")}</p>
      {/if}
    </div>
    {#if captions.error}
      <p class="alert" role="alert">{t(errorKeys[captions.error])}</p>
    {/if}
    <div class="row">
      <button
        class="button listen"
        class:danger={captions.listening}
        onclick={toggleListening}
        aria-pressed={captions.listening}
        disabled={captions.error === "unsupported"}
      >
        <span class="dot" class:live={captions.listening && !captions.paused} aria-hidden="true"></span>
        {captions.listening ? t("talk.stopListening") : t("talk.listen")}
      </button>
      {#if captions.listening}
        <span class="status">{captions.paused ? t("talk.paused") : t("talk.listening")}</span>
      {/if}
    </div>
  </section>

  <section class="card reply" aria-labelledby="reply-title">
    <h2 id="reply-title" class="label">{t("talk.phrases")}</h2>
    <div class="phrases" lang={settings.spoken.slice(0, 2)}>
      {#each phrases as phrase (phrase.id)}
        <button class="phrase" onclick={() => say(phrase.text)}>{phrase.text}</button>
      {/each}
    </div>
    <form class="compose" onsubmit={sendReply}>
      <label class="visually-hidden" for="reply-input">{t("talk.reply")}</label>
      <input
        id="reply-input"
        type="text"
        bind:value={reply}
        placeholder={t("talk.replyPlaceholder")}
        autocomplete="off"
        enterkeyhint="send"
        lang={settings.spoken.slice(0, 2)}
      />
      <button class="button" type="submit" disabled={!reply.trim()}>{t("talk.speak")}</button>
    </form>
    {#if noVoice}
      <p class="notice">{t("talk.noVoice")}</p>
    {/if}
  </section>

  <section class="card signs" aria-labelledby="signs-title">
    <h2 id="signs-title" class="label">{t("signs.title")}</h2>
    {#if settings.sign === "asl"}
      <p class="placeholder">{t("signs.asl")}</p>
    {:else}
      <div class="signed" lang={wordLang} aria-live="polite">
        {#each signed as word (word.id)}
          <span class="word" class:unsure={isUnsure(word)}>{word.guesses[word.choice].word}</span>
        {:else}
          <p class="placeholder">
            {!cameraOn ? t("signs.cameraOff") : modelState === "loading" ? t("signs.loading") : t("signs.hint")}
          </p>
        {/each}
      </div>
      {#if lastSigned && lastSigned.guesses.length > 1}
        <div class="alternatives" lang={wordLang}>
          <span class="status">
            {isUnsure(lastSigned) ? `${t("signs.unsure")}. ` : ""}{t("signs.alternatives")}:
          </span>
          {#each lastSigned.guesses as guess, i (guess.word)}
            {#if i !== lastSigned.choice}
              <button class="phrase" onclick={() => (lastSigned.choice = i)}>{guess.word}</button>
            {/if}
          {/each}
        </div>
      {/if}
      {#if modelState === "error"}
        <p class="alert" role="alert">{t("signs.error")}</p>
      {/if}
      <div class="row">
        <button class="button" onclick={sayWords} disabled={!signed.length}>{t("talk.speak")}</button>
        <button class="button secondary small" onclick={() => signed.pop()} disabled={!signed.length}>
          {t("signs.undo")}
        </button>
        <button class="button secondary small" onclick={() => (signed = [])} disabled={!signed.length}>
          {t("talk.clear")}
        </button>
      </div>
      <p class="about">{t("signs.about")} <a href={localePath(ui, "/check")}>{t("signs.check")}</a></p>
    {/if}
  </section>

  <section class="card camera-card" aria-labelledby="camera-title">
    <h2 id="camera-title" class="label">{t("camera.title")}</h2>
    <CameraPanel
      {t}
      {signing}
      onstatus={cameraStatus}
      onframe={(result, width, height, time) => reader?.push(result, width, height, time)}
    />
  </section>

  <section class="card transcript" aria-labelledby="transcript-title">
    <div class="row between">
      <h2 id="transcript-title" class="label">{t("talk.transcript")}</h2>
      <button class="button secondary small" onclick={() => (messages = [])} disabled={!messages.length}>{t("talk.clear")}</button>
    </div>
    {#if messages.length === 0}
      <p class="placeholder">{t("talk.transcriptEmpty")}</p>
    {:else}
      <ol>
        {#each messages as message (message.id)}
          <li class={message.role}>
            <span class="who">{message.role === "speaker" ? t("talk.speaker") : t("talk.signer")}</span>
            <span>{message.text}</span>
          </li>
        {/each}
      </ol>
    {/if}
    <span bind:this={transcriptEnd}></span>
  </section>

  <p class="notice interpreter">{t("notice.interpreter")}</p>
</main>

<style>
  .talk {
    max-width: 72rem;
    margin: 0 auto;
    padding: 1rem max(1rem, env(safe-area-inset-left)) 2rem;
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "toolbar" "captions" "signs" "camera" "reply" "transcript" "notice";
  }

  @media (min-width: 60rem) {
    .talk {
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      grid-template-areas:
        "toolbar toolbar"
        "captions signs"
        "reply camera"
        "transcript camera"
        "notice notice";
      align-items: start;
    }
  }

  .toolbar {
    grid-area: toolbar;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .pair {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    font-weight: 600;
  }

  .pair a {
    font-weight: 500;
    margin-left: 0.25rem;
  }

  .sizes {
    display: flex;
    gap: 0.5rem;
  }

  .sizes .button {
    min-width: 3rem;
    padding-inline: 0.75rem;
  }

  .card {
    padding: 1rem;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.75rem;
  }

  .label {
    margin: 0;
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .captions {
    grid-area: captions;
  }

  .reply {
    grid-area: reply;
  }

  .camera-card {
    grid-area: camera;
  }

  .signs {
    grid-area: signs;
  }

  .signed {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2em 0.45em;
    min-height: 3rem;
    font-size: calc(var(--caption-size) * 0.8);
    font-weight: 650;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .signed .placeholder {
    margin: 0;
  }

  .word.unsure {
    color: var(--muted);
    text-decoration: underline dotted;
    text-underline-offset: 0.15em;
  }

  .word.unsure::after {
    content: "?";
  }

  .alternatives {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .about {
    margin: 0;
    color: var(--muted);
    font-size: 0.85rem;
  }

  .transcript {
    grid-area: transcript;
  }

  .interpreter {
    grid-area: notice;
    margin: 0;
  }

  .caption-text {
    min-height: 8rem;
    font-size: var(--caption-size);
    font-weight: 650;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }

  .caption-text p {
    margin: 0 0 0.3em;
  }

  .caption-text .older {
    color: var(--muted);
    font-weight: 500;
    font-size: 0.7em;
  }

  .caption-text .interim {
    color: var(--brand-strong);
  }

  .placeholder {
    color: var(--muted);
    font-size: 1rem;
    font-weight: 400;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }

  .between {
    justify-content: space-between;
  }

  .listen {
    font-size: 1.1rem;
    padding-inline: 1.5rem;
  }

  .dot {
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.6;
  }

  .dot.live {
    opacity: 1;
    animation: pulse 1.2s ease-in-out infinite;
  }

  @keyframes pulse {
    50% {
      transform: scale(1.5);
      opacity: 0.5;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .dot.live {
      animation: none;
    }
  }

  .status {
    color: var(--muted);
    font-weight: 600;
  }

  .phrases {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .phrase {
    min-height: 2.75rem;
    padding: 0.45rem 0.9rem;
    border: 2px solid var(--line);
    border-radius: 1.4rem;
    text-align: start;
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 0.95rem;
    cursor: pointer;
  }

  .phrase:hover {
    border-color: var(--brand);
    background: var(--brand-soft);
  }

  .compose {
    display: flex;
    gap: 0.5rem;
  }

  .compose input {
    flex: 1;
    width: 100%;
    min-width: 0;
    min-height: 3rem;
    padding: 0.5rem 1rem;
    border: 2px solid var(--line);
    border-radius: 999px;
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-size: 1.05rem;
  }

  @media (max-width: 24rem) {
    .compose {
      flex-direction: column;
    }
  }

  .compose input:focus {
    border-color: var(--brand);
    outline: none;
  }

  .small {
    min-height: 2.25rem;
    padding: 0.25rem 0.9rem;
    font-size: 0.85rem;
  }

  .transcript ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
    max-height: 22rem;
    overflow-y: auto;
  }

  .transcript li {
    display: grid;
    gap: 0.1rem;
    padding: 0.5rem 0.75rem;
    border-radius: 10px;
    background: var(--brand-soft);
  }

  .transcript li.signer {
    background: var(--accent-soft);
  }

  .who {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
</style>
