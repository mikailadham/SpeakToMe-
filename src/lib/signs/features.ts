// Model inputs for sign reading. This is ml/signs/features.py in TypeScript:
// change one, change the other. features.test.ts checks they agree on
// fixtures that ml/signs/export.py writes.
//
// Points are in image units: pixel coordinates divided by the image height,
// so x and y share one scale. y points down. "Left" and "right" are the
// signer's own.

import type { HolisticLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";

export const FEATURE_VERSION = 1;

/** MediaPipe pose landmarks the model uses: nose, eyes, shoulders, elbows, wrists. */
export const MEDIAPIPE_POSE_INDEX = [0, 2, 5, 11, 12, 13, 14, 15, 16] as const;
const LEFT_SHOULDER = 3;
const RIGHT_SHOULDER = 4;
const LEFT_WRIST = 7;
const RIGHT_WRIST = 8;

const HAND_POINTS = 21;
const MIDDLE_MCP = 9; // wrist to middle-finger knuckle sets the hand's size

export const FEATURES = 9 * 2 + 2 * HAND_POINTS * 2 * 2 + 2; // 188
export const FRAMES = 32;

/** A frame is active when a visible wrist is higher than this many shoulder widths below the shoulder line. */
export const ACTIVE_BELOW_SHOULDERS = 0.85;
const CLIP = 6;

export type Point = readonly [number, number];

export interface Frame {
  pose: Point[]; // 9 points, MEDIAPIPE_POSE_INDEX order
  left: Point[] | null; // 21 points, or null when not seen
  right: Point[] | null;
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Picks the model's points out of a HolisticLandmarker result. Returns null
 * when no body is seen. Each hand goes to the side whose pose wrist it is
 * nearer, in case the tracker labels a hand with the wrong side.
 */
export function frameFromHolistic(result: HolisticLandmarkerResult, width: number, height: number): Frame | null {
  const body = result.poseLandmarks[0];
  if (!body) return null;
  const aspect = width / height;
  const toPoint = (p: NormalizedLandmark): Point => [p.x * aspect, p.y];
  const pose = MEDIAPIPE_POSE_INDEX.map((i) => toPoint(body[i]));
  const left = result.leftHandLandmarks[0]?.map(toPoint) ?? null;
  const right = result.rightHandLandmarks[0]?.map(toPoint) ?? null;

  const nearerLeft = (hand: Point[]) => distance(hand[0], pose[LEFT_WRIST]) < distance(hand[0], pose[RIGHT_WRIST]);
  if (left && right) {
    return !nearerLeft(left) && nearerLeft(right) ? { pose, left: right, right: left } : { pose, left, right };
  }
  if (left && !nearerLeft(left)) return { pose, left: null, right: left };
  if (right && nearerLeft(right)) return { pose, left: right, right: null };
  return { pose, left, right };
}

function bodyFrame(pose: Point[]) {
  const l = pose[LEFT_SHOULDER];
  const r = pose[RIGHT_SHOULDER];
  return {
    ox: (l[0] + r[0]) / 2,
    oy: (l[1] + r[1]) / 2,
    scale: Math.max(distance(l, r), 1e-6),
  };
}

const clip = (v: number) => Math.min(CLIP, Math.max(-CLIP, v));

/** Writes one frame's 188 features into out at offset. */
export function frameFeatures(frame: Frame, out = new Float32Array(FEATURES), offset = 0): Float32Array {
  const { ox, oy, scale } = bodyFrame(frame.pose);
  let i = offset;
  for (const p of frame.pose) {
    out[i++] = clip((p[0] - ox) / scale);
    out[i++] = clip((p[1] - oy) / scale);
  }
  const flags: number[] = [];
  for (const hand of [frame.left, frame.right]) {
    if (!hand) {
      out.fill(0, i, i + HAND_POINTS * 4);
      i += HAND_POINTS * 4;
      flags.push(0);
      continue;
    }
    for (const p of hand) {
      out[i++] = clip((p[0] - ox) / scale);
      out[i++] = clip((p[1] - oy) / scale);
    }
    const wrist = hand[0];
    const size = Math.max(distance(hand[MIDDLE_MCP], wrist), 1e-6);
    for (const p of hand) {
      out[i++] = clip((p[0] - wrist[0]) / size);
      out[i++] = clip((p[1] - wrist[1]) / size);
    }
    flags.push(1);
  }
  out[i++] = flags[0];
  out[i++] = flags[1];
  return out;
}

/** True when a visible hand is raised into signing space. */
export function isActive(frame: Frame): boolean {
  const { oy, scale } = bodyFrame(frame.pose);
  for (const hand of [frame.left, frame.right]) {
    if (hand && (hand[0][1] - oy) / scale < ACTIVE_BELOW_SHOULDERS) return true;
  }
  return false;
}

/** Evenly spaced frame indices, nearest frame; matches resample_indices() in Python. */
export function resampleIndices(length: number, frames = FRAMES): number[] {
  if (length <= 0) throw new Error("empty sequence");
  return Array.from({ length: frames }, (_, i) => Math.floor((i * (length - 1)) / Math.max(frames - 1, 1) + 0.5));
}

/**
 * Trims frames to the span from the first to the last active frame and
 * resamples it to FRAMES. Returns FRAMES × FEATURES values, or null if no
 * frame is active. With trim false, the whole sequence is used.
 */
export function sequenceFeatures(frames: Frame[], trim = true): Float32Array | null {
  let start = 0;
  let end = frames.length - 1;
  if (trim) {
    start = frames.findIndex(isActive);
    if (start < 0) return null;
    while (!isActive(frames[end])) end--;
  }
  if (end < start) return null;
  const out = new Float32Array(FRAMES * FEATURES);
  resampleIndices(end - start + 1).forEach((index, row) => frameFeatures(frames[start + index], out, row * FEATURES));
  return out;
}
