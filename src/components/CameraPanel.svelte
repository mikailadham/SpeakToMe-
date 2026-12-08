<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { HolisticLandmarker, HolisticLandmarkerResult } from "@mediapipe/tasks-vision";
  import type { Key } from "../lib/i18n";
  import { countHands, drawHolistic, loadHolisticLandmarker, type CameraStatus } from "../lib/vision/holistic";

  type Status = CameraStatus;

  let {
    t,
    signing = false,
    note,
    onframe,
    onstatus,
  }: {
    t: (key: Key) => string;
    /** Replaces the usual note about where the video goes. */
    note?: string;
    /** Shows that a sign is being read. */
    signing?: boolean;
    /** Every tracked frame, with the video's size in pixels and the time in milliseconds. */
    onframe?: (result: HolisticLandmarkerResult, width: number, height: number, time: number) => void;
    onstatus?: (status: CameraStatus) => void;
  } = $props();
  let status = $state<Status>("off");
  $effect(() => {
    const current = status;
    // Only status changes should call back, not state the handler happens to read.
    untrack(() => onstatus?.(current));
  });
  let errorKey = $state<Key | undefined>();
  let fps = $state(0);
  let hands = $state(0);

  let video: HTMLVideoElement;
  let canvas: HTMLCanvasElement;
  let stream: MediaStream | undefined;
  let landmarker: HolisticLandmarker | undefined;
  let running = false;
  let lastVideoTime = -1;
  let lastFrameAt = 0;

  const colors = () => {
    const css = getComputedStyle(document.documentElement);
    return {
      body: "rgba(255, 255, 255, 0.8)",
      left: css.getPropertyValue("--accent").trim() || "#f3a54a",
      right: "#4fd1c5",
    };
  };

  async function start() {
    status = "starting";
    errorKey = undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
      });
    } catch (err) {
      const name = (err as DOMException).name;
      errorKey = name === "NotAllowedError" || name === "SecurityError" ? "camera.blocked" : "camera.unavailable";
      status = "error";
      return;
    }
    video.srcObject = stream;
    await video.play();
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    try {
      landmarker = await loadHolisticLandmarker();
    } catch (err) {
      console.error(err);
      stop();
      errorKey = "camera.error";
      status = "error";
      return;
    }
    if (!stream) return; // turned off while loading
    status = "on";
    running = true;
    lastVideoTime = -1;
    lastFrameAt = 0;
    fps = 0;
    scheduleFrame();
  }

  function scheduleFrame() {
    if (!running) return;
    if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(() => frame());
    else requestAnimationFrame(() => frame());
  }

  function frame() {
    if (!running || !landmarker) return;
    if (video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      const now = performance.now();
      const result = landmarker.detectForVideo(video, now);
      const ctx = canvas.getContext("2d");
      if (ctx) drawHolistic(ctx, result, colors());
      hands = countHands(result);
      onframe?.(result, video.videoWidth, video.videoHeight, now);
      if (lastFrameAt) {
        const instant = 1000 / (now - lastFrameAt);
        fps = fps ? fps * 0.9 + instant * 0.1 : instant;
      }
      lastFrameAt = now;
    }
    scheduleFrame();
  }

  function stop() {
    running = false;
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    if (video) video.srcObject = null;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    hands = 0;
    status = "off";
  }

  onDestroy(stop);
</script>

<div class="camera">
  <div class="view" class:active={status === "on" || status === "starting"}>
    <!-- Mirrored, so the signer sees themselves as in a mirror. -->
    <video bind:this={video} playsinline muted></video>
    <canvas bind:this={canvas}></canvas>
    {#if status === "starting"}
      <p class="overlay">{t("camera.loading")}</p>
    {/if}
    {#if status === "on" && signing}
      <p class="signing">{t("signs.reading")}</p>
    {/if}
    {#if status === "on"}
      <p class="stats" aria-live="off">
        {t("camera.hands")}: {hands}{#if fps >= 1}{` · ${Math.round(fps)} fps`}{/if}
      </p>
    {/if}
  </div>

  {#if errorKey}
    <p class="alert" role="alert">{t(errorKey)}</p>
  {/if}

  <div class="row">
    {#if status === "off" || status === "error"}
      <button class="button secondary" onclick={start}>{t("camera.start")}</button>
    {:else}
      <button class="button secondary" onclick={stop} disabled={status === "starting"}>{t("camera.stop")}</button>
    {/if}
    <p class="note">{note ?? t("camera.note")}</p>
  </div>
</div>

<style>
  .camera {
    display: grid;
    gap: 0.75rem;
  }

  .view {
    position: relative;
    aspect-ratio: 4 / 3;
    border-radius: calc(var(--radius) - 4px);
    overflow: hidden;
    background: #0d1012;
    display: none;
  }

  .view.active {
    display: block;
  }

  video,
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    transform: scaleX(-1);
  }

  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    margin: 0;
    color: #fff;
    font-weight: 600;
  }

  .stats {
    position: absolute;
    left: 0.5rem;
    bottom: 0.5rem;
    margin: 0;
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    background: rgb(0 0 0 / 60%);
    color: #fff;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
  }

  .signing {
    position: absolute;
    top: 0.5rem;
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    padding: 0.25rem 0.8rem;
    border-radius: 999px;
    background: var(--brand);
    color: var(--brand-ink);
    font-size: 0.85rem;
    font-weight: 700;
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }

  .note {
    margin: 0;
    flex: 1 1 12rem;
    color: var(--muted);
    font-size: 0.85rem;
  }
</style>
