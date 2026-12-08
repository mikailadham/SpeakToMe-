<script lang="ts">
  import { onMount } from "svelte";
  import CameraPanel from "./CameraPanel.svelte";
  import { localePath, translator, type Lang } from "../lib/i18n";
  import { activeFrames } from "../lib/signs/features";
  import type { Guess, SignNet } from "../lib/signs/model";
  import { loadBimModel, SignReader } from "../lib/signs/reader";
  import { Recording } from "../lib/signs/recording";
  import type { HandsState, Sign } from "../lib/signs/segmenter";
  import { TEST_SIGNS } from "../lib/signs/testSigns";
  import type { CameraStatus } from "../lib/vision/holistic";

  let { ui }: { ui: Lang } = $props();

  const t = translator(ui);
  const fill = (text: string, values: Record<string, string | number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));

  interface Result {
    id: number;
    /** What the user meant to sign, in the interface language, or null for any sign. */
    target: string | null;
    guesses: Guess[];
    frames: number;
    seconds: number;
  }

  let net = $state.raw<SignNet>();
  let modelState = $state<"loading" | "ready" | "error">("loading");
  let target = $state<string | null>(TEST_SIGNS[0]);
  let results = $state<Result[]>([]);
  let hands = $state<HandsState>("away");
  let signing = $state(false);
  let hasRecording = $state(false);
  let canShare = $state(false);
  let reader: SignReader | undefined;
  const recording = new Recording();
  let nextId = 1;

  const words = $derived(new Map(net?.manifest.signs.map((s) => [s.gloss, s[ui]]) ?? []));
  const tested = $derived(results.filter((r) => r.target !== null));
  const right = $derived(tested.filter((r) => r.guesses[0]?.word === r.target).length);
  const top5 = $derived(tested.filter((r) => r.guesses.some((g) => g.word === r.target)).length);
  const last = $derived(results[0]);

  onMount(async () => {
    const probe = new File(["{}"], "probe.json", { type: "application/json" });
    canShare = !!navigator.canShare?.({ files: [probe] });
    try {
      net = await loadBimModel();
      reader = new SignReader(net, ui, { onSigning: (on) => (signing = on), onSign: addResult });
      modelState = "ready";
    } catch (err) {
      console.error(err);
      modelState = "error";
    }
  });

  function addResult(guesses: Guess[], sign: Sign) {
    const active = activeFrames(sign.frames, sign.times);
    const first = active.indexOf(true);
    const end = active.lastIndexOf(true);
    results.unshift({
      id: nextId++,
      target: target ? (words.get(target) ?? target) : null,
      guesses,
      frames: end - first + 1,
      seconds: (sign.times[end] - sign.times[first]) / 1000,
    });
    recording.addSign(target, sign.times, guesses);
    hasRecording = true;
  }

  function cameraStatus(status: CameraStatus) {
    if (status === "on") return;
    reader?.reset();
    signing = false;
    hands = "away";
  }

  function frame(result: Parameters<SignReader["push"]>[0], width: number, height: number, time: number) {
    recording.addFrame(result, width, height, time);
    hasRecording = true;
    if (!reader) return;
    reader.push(result, width, height, time);
    hands = reader.state;
  }

  async function send() {
    const file = recording.toFile();
    if (canShare) {
      try {
        await navigator.share({ files: [file], title: t("check.title") });
        return;
      } catch (err) {
        if ((err as DOMException).name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function startOver() {
    results = [];
    recording.clear();
    hasRecording = false;
  }

  const percent = (p: number) => `${Math.round(p * 100)}%`;
</script>

<main class="check">
  <header class="intro">
    <h1>{t("check.title")}</h1>
    <p>{t("check.intro")}</p>
    <p class="muted">{t("check.tips")}</p>
  </header>

  <section class="card pick" aria-labelledby="pick-title">
    <h2 id="pick-title" class="label">{t("check.pick")}</h2>
    <div class="choices" lang={ui}>
      {#each TEST_SIGNS as gloss (gloss)}
        <button class="choice" aria-pressed={target === gloss} onclick={() => (target = gloss)}>
          {words.get(gloss) ?? "…"}
        </button>
      {/each}
      <button class="choice" aria-pressed={target === null} onclick={() => (target = null)}>{t("check.any")}</button>
    </div>
    <p class="muted">{t("check.go")}</p>
  </section>

  <section class="card camera-card" aria-labelledby="camera-title">
    <h2 id="camera-title" class="label">{t("camera.title")}</h2>
    <CameraPanel {t} {signing} note={t("check.cameraNote")} onstatus={cameraStatus} onframe={frame} />
    <div class="now" aria-live="polite">
      <span class="state {hands}">{t(`check.state.${hands}`)}</span>
      {#if target}
        <span class="target" lang={ui}>{words.get(target) ?? ""}</span>
      {/if}
      {#if last}
        <span class="last" lang={ui}>
          → <strong>{last.guesses[0]?.word ?? "?"}</strong>
          {last.guesses[0] ? percent(last.guesses[0].p) : ""}
          {#if last.target}
            <span class="mark" class:ok={last.guesses[0]?.word === last.target}>
              {last.guesses[0]?.word === last.target ? "✓" : "✗"}
            </span>
          {/if}
        </span>
      {/if}
    </div>
    {#if modelState === "error"}
      <p class="alert" role="alert">{t("signs.error")}</p>
    {/if}
  </section>

  <section class="card results" aria-labelledby="results-title">
    <h2 id="results-title" class="label">{t("check.results")}</h2>
    {#if tested.length}
      <p class="score">{fill(t("check.score"), { right, total: tested.length, top5 })}</p>
    {/if}
    {#if results.length === 0}
      <p class="muted">{modelState === "loading" ? t("signs.loading") : t("check.empty")}</p>
    {:else}
      <ol lang={ui}>
        {#each results as r (r.id)}
          {@const ok = r.target !== null && r.guesses[0]?.word === r.target}
          <li>
            <div class="row">
              {#if r.target !== null}
                <span class="mark" class:ok aria-label={ok ? t("check.right") : t("check.wrong")}>{ok ? "✓" : "✗"}</span>
                <span class="target">{r.target}</span>
                <span aria-hidden="true">→</span>
              {/if}
              <span class="guesses">
                {#each r.guesses as g, i (g.word)}
                  <span class:first={i === 0} class:hit={g.word === r.target}>{g.word} {percent(g.p)}</span>
                {/each}
              </span>
            </div>
            <p class="meta">{fill(t("check.frames"), { frames: r.frames, seconds: r.seconds.toFixed(1) })}</p>
          </li>
        {/each}
      </ol>
    {/if}
    <div class="row">
      <button class="button" onclick={send} disabled={!hasRecording}>
        {canShare ? t("check.share") : t("check.download")}
      </button>
      <button class="button secondary" onclick={startOver} disabled={!hasRecording}>{t("check.clear")}</button>
    </div>
    <p class="muted small">{t("check.recordingNote")}</p>
    <p class="muted small"><a href={localePath(ui, "/talk")}>{t("talk.title")}</a></p>
  </section>
</main>

<style>
  .check {
    max-width: 72rem;
    margin: 0 auto;
    padding: 1rem max(1rem, env(safe-area-inset-left)) 2rem;
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "intro" "pick" "camera" "results";
  }

  @media (min-width: 60rem) {
    .check {
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      grid-template-areas:
        "intro intro"
        "camera pick"
        "camera results";
      align-items: start;
    }
  }

  .intro {
    grid-area: intro;
  }

  .intro h1 {
    margin: 0 0 0.5rem;
    font-size: 1.6rem;
  }

  .intro p {
    max-width: 46rem;
  }

  .pick {
    grid-area: pick;
  }

  .camera-card {
    grid-area: camera;
  }

  .results {
    grid-area: results;
  }

  .label {
    margin: 0 0 0.75rem;
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .muted {
    color: var(--muted);
  }

  .small {
    font-size: 0.85rem;
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .choice {
    font: inherit;
    padding: 0.45rem 0.85rem;
    border-radius: 999px;
    border: 1px solid var(--line);
    background: var(--surface-2);
    color: var(--ink);
    cursor: pointer;
  }

  .choice[aria-pressed="true"] {
    background: var(--brand);
    border-color: var(--brand);
    color: var(--brand-ink);
    font-weight: 600;
  }

  .now {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    margin-top: 0.75rem;
    font-size: 1.05rem;
  }

  .state {
    padding: 0.2rem 0.65rem;
    border-radius: 999px;
    background: var(--surface-2);
    font-size: 0.9rem;
    font-weight: 600;
  }

  .state.signing {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .state.resting,
  .state.down {
    background: var(--brand-soft);
    color: var(--brand-strong);
  }

  .target {
    font-weight: 600;
  }

  .mark {
    font-weight: 700;
    color: var(--danger);
  }

  .mark.ok {
    color: var(--brand);
  }

  .score {
    font-weight: 600;
  }

  ol {
    list-style: none;
    margin: 0 0 1rem;
    padding: 0;
    display: grid;
    gap: 0.5rem;
    max-height: 24rem;
    overflow-y: auto;
  }

  li {
    padding: 0.5rem 0.75rem;
    border-radius: calc(var(--radius) - 6px);
    background: var(--surface-2);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .guesses {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.6rem;
    color: var(--muted);
  }

  .guesses .first {
    color: var(--ink);
    font-weight: 600;
  }

  .guesses .hit {
    text-decoration: underline;
    text-decoration-color: var(--brand);
    text-decoration-thickness: 2px;
  }

  .meta {
    margin: 0.25rem 0 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
</style>
