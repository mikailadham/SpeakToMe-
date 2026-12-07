// Hand, body and face tracking with MediaPipe's HolisticLandmarker.
// The WASM runtime and model are served from /mediapipe/ (see scripts/fetch-assets.mjs).

import {
  FilesetResolver,
  HolisticLandmarker,
  type HolisticLandmarkerResult,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";

const WASM_PATH = "/mediapipe/wasm";
const MODEL_PATH = "/mediapipe/holistic_landmarker.task";

export type CameraStatus = "off" | "starting" | "on" | "error";

let shared: Promise<HolisticLandmarker> | undefined;

/** Loads the landmarker once per page, on the GPU if possible and the CPU otherwise. */
export function loadHolisticLandmarker(): Promise<HolisticLandmarker> {
  shared ??= (async () => {
    const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    const options = (delegate: "GPU" | "CPU") => ({
      baseOptions: { modelAssetPath: MODEL_PATH, delegate },
      runningMode: "VIDEO" as const,
    });
    try {
      return await HolisticLandmarker.createFromOptions(fileset, options("GPU"));
    } catch (err) {
      console.warn("GPU hand tracking unavailable, using the CPU instead.", err);
      return HolisticLandmarker.createFromOptions(fileset, options("CPU"));
    }
  })();
  shared.catch(() => (shared = undefined));
  return shared;
}

/** Pose points above the hips; the legs are rarely in frame and carry no meaning in signing. */
const UPPER_BODY = 25;
const POSE_LINKS = HolisticLandmarker.POSE_CONNECTIONS.filter(
  (c) => c.start < UPPER_BODY && c.end < UPPER_BODY,
);
const HAND_LINKS = HolisticLandmarker.HAND_CONNECTIONS;

export interface DrawColors {
  body: string;
  left: string;
  right: string;
}

function drawLinks(
  ctx: CanvasRenderingContext2D,
  points: NormalizedLandmark[],
  links: { start: number; end: number }[],
  color: string,
  width: number,
) {
  const { width: w, height: h } = ctx.canvas;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const { start, end } of links) {
    const a = points[start];
    const b = points[end];
    if (!a || !b) continue;
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
  }
  ctx.stroke();
}

function drawPoints(ctx: CanvasRenderingContext2D, points: NormalizedLandmark[], color: string, radius: number) {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = color;
  for (const p of points) {
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draws the upper body and both hands over the camera image. "Left" is the signer's own left. */
export function drawHolistic(ctx: CanvasRenderingContext2D, result: HolisticLandmarkerResult, colors: DrawColors) {
  const scale = ctx.canvas.width / 640;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const pose = result.poseLandmarks[0];
  if (pose) drawLinks(ctx, pose, POSE_LINKS, colors.body, 3 * scale);
  for (const [hands, color] of [
    [result.leftHandLandmarks, colors.left],
    [result.rightHandLandmarks, colors.right],
  ] as const) {
    const hand = hands[0];
    if (!hand) continue;
    drawLinks(ctx, hand, HAND_LINKS, color, 3 * scale);
    drawPoints(ctx, hand, color, 4 * scale);
  }
}

export function countHands(result: HolisticLandmarkerResult): number {
  return (result.leftHandLandmarks[0] ? 1 : 0) + (result.rightHandLandmarks[0] ? 1 : 0);
}
