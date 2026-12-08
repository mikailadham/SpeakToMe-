// Model inputs for sign reading. This is ml/signs/features.py in TypeScript:
// change one, change the other. features.test.ts checks they agree on
// fixtures that ml/signs/export.py writes.
//
// Points are in image units: pixel coordinates divided by the image height,
// so x and y share one scale. y points down. "Left" and "right" are the
// signer's own.

import type { HolisticLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";

export const FEATURE_VERSION = 2; // 2: hands resting on a table don't count as signing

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

// Seated signers often rest their hands on a table, above that line. A hand
// that stays still, lower than REST_BELOW_SHOULDERS, for REST_STILL_MS or more
// is resting, not signing: its palm centre moves less than REST_EXTENT shoulder
// widths. Same values as features.py.
export const REST_BELOW_SHOULDERS = 0.45;
export const REST_STILL_MS = 700;
export const REST_EXTENT = 0.2;
/** How far back a still stretch is traced. */
export const REST_LOOKBACK_MS = 2000;
const PALM = [0, 5, 9, 13, 17]; // wrist and knuckles: their centre ignores finger movement
/** MySign's frame rate, which times frames when no times are given. */
export const FPS = 30;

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

/** True when a visible hand is raised past the activity line. Ignores resting: see activeFrames() for that. */
export function isActive(frame: Frame): boolean {
  const { oy, scale } = bodyFrame(frame.pose);
  for (const hand of [frame.left, frame.right]) {
    if (hand && (hand[0][1] - oy) / scale < ACTIVE_BELOW_SHOULDERS) return true;
  }
  return false;
}

/** Where one hand is, in shoulder widths from the shoulders' midpoint, or null when not seen. */
export interface HandPlace {
  seen: boolean;
  /** Wrist raised past the activity line. */
  raised: boolean;
  /** Low enough to be resting. */
  low: boolean;
  /** Palm centre. */
  cx: number;
  cy: number;
}

/** Each hand's place in a frame: left, then right. */
export function handPlaces(frame: Frame): [HandPlace, HandPlace] {
  const { ox, oy, scale } = bodyFrame(frame.pose);
  const place = (hand: Point[] | null): HandPlace => {
    if (!hand) return { seen: false, raised: false, low: false, cx: 0, cy: 0 };
    const wristY = (hand[0][1] - oy) / scale;
    let sx = 0;
    let sy = 0;
    for (const i of PALM) {
      sx += hand[i][0];
      sy += hand[i][1];
    }
    return {
      seen: true,
      raised: wristY < ACTIVE_BELOW_SHOULDERS,
      low: wristY > REST_BELOW_SHOULDERS,
      cx: (sx / PALM.length - ox) / scale,
      cy: (sy / PALM.length - oy) / scale,
    };
  };
  return [place(frame.left), place(frame.right)];
}

/**
 * Walks back from frame i while the hand stays low and its palm centre stays
 * within REST_EXTENT, skipping frames where it isn't seen. Returns the first
 * frame of that still stretch if it lasts REST_STILL_MS or more, else -1.
 * restingFrames() and the segmenter both use this; features.py's _resting()
 * computes the same thing with arrays.
 */
export function stillSince(places: readonly HandPlace[], times: readonly number[], i: number): number {
  const here = places[i];
  if (!here.seen || !here.low) return -1;
  let minX = here.cx;
  let maxX = here.cx;
  let minY = here.cy;
  let maxY = here.cy;
  let start = i;
  for (let j = i - 1; j >= 0 && times[i] - times[j] <= REST_LOOKBACK_MS; j--) {
    const p = places[j];
    if (!p.seen) continue;
    if (!p.low) break;
    const x0 = Math.min(minX, p.cx);
    const x1 = Math.max(maxX, p.cx);
    const y0 = Math.min(minY, p.cy);
    const y1 = Math.max(maxY, p.cy);
    if (Math.max(x1 - x0, y1 - y0) >= REST_EXTENT) break;
    [minX, maxX, minY, maxY, start] = [x0, x1, y0, y1, j];
  }
  return times[i] - times[start] >= REST_STILL_MS ? start : -1;
}

/** Frames where a hand rests: part of a still stretch at least REST_STILL_MS long. */
function restingFrames(places: readonly HandPlace[], times: readonly number[]): boolean[] {
  const marks = new Int32Array(places.length + 1);
  for (let i = 0; i < places.length; i++) {
    const start = stillSince(places, times, i);
    if (start < 0) continue;
    marks[start]++;
    marks[i + 1]--;
  }
  let depth = 0;
  return places.map((_, i) => (depth += marks[i]) > 0);
}

/** Times for frames FPS apart, as training assumes. */
export const evenTimes = (n: number) => Array.from({ length: n }, (_, i) => (i * 1000) / FPS);

/** For each frame: a hand is raised past the activity line and isn't resting. Matches active_frames() in Python. */
export function activeFrames(frames: readonly Frame[], times: readonly number[] = evenTimes(frames.length)): boolean[] {
  const places = frames.map(handPlaces);
  const active = frames.map(() => false);
  for (const side of [0, 1]) {
    const hand = places.map((p) => p[side]);
    const resting = restingFrames(hand, times);
    hand.forEach((p, i) => (active[i] ||= p.raised && !resting[i]));
  }
  return active;
}

/** Evenly spaced frame indices, nearest frame; matches resample_indices() in Python. */
export function resampleIndices(length: number, frames = FRAMES): number[] {
  if (length <= 0) throw new Error("empty sequence");
  return Array.from({ length: frames }, (_, i) => Math.floor((i * (length - 1)) / Math.max(frames - 1, 1) + 0.5));
}

/**
 * Trims frames to the span from the first to the last active frame and
 * resamples it to FRAMES. Returns FRAMES × FEATURES values, or null if no
 * frame is active. times are in milliseconds (FPS apart if not given). With
 * trim false, the whole sequence is used.
 */
export function sequenceFeatures(
  frames: readonly Frame[],
  { times, trim = true }: { times?: readonly number[]; trim?: boolean } = {},
): Float32Array | null {
  let start = 0;
  let end = frames.length - 1;
  if (trim) {
    const active = activeFrames(frames, times);
    start = active.indexOf(true);
    if (start < 0) return null;
    end = active.lastIndexOf(true);
  }
  if (end < start) return null;
  const out = new Float32Array(FRAMES * FEATURES);
  resampleIndices(end - start + 1).forEach((index, row) => frameFeatures(frames[start + index], out, row * FEATURES));
  return out;
}
