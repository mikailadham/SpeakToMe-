// A recording of what the camera tracked, for sign check: MediaPipe's points
// for the body and hands, with timing and what was read. No video. It stays
// in memory until the user saves or shares it.

import type { HolisticLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";
import { FEATURE_VERSION } from "./features";
import type { Guess } from "./model";

/** About 10 minutes at 20 frames a second; older frames are dropped. */
const MAX_FRAMES = 12000;

export interface RecordedFrame {
  /** Milliseconds since the recording started. */
  t: number;
  /** Video size in pixels: points are fractions of it. */
  w: number;
  h: number;
  /** 33 pose points as [x, y, visibility], or null when no body is seen. */
  pose: number[][] | null;
  /** 21 points as [x, y, z], labelled the way MediaPipe labelled them. */
  left: number[][] | null;
  right: number[][] | null;
}

export interface RecordedSign {
  /** The MySign gloss the user meant to make, if they picked one. */
  target: string | null;
  /** Time span of the frames read, including the rest before it, in recording time. */
  from: number;
  to: number;
  guesses: Guess[];
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

export class Recording {
  readonly frames: RecordedFrame[] = [];
  readonly signs: RecordedSign[] = [];
  private origin: number | undefined;

  /** Recording time for a camera time in milliseconds. */
  time(now: number): number {
    this.origin ??= now;
    return Math.round(now - this.origin);
  }

  addFrame(result: HolisticLandmarkerResult, width: number, height: number, now: number): void {
    const hand = (points: NormalizedLandmark[] | undefined) => points?.map((p) => [round(p.x), round(p.y), round(p.z)]) ?? null;
    const pose = result.poseLandmarks[0];
    this.frames.push({
      t: this.time(now),
      w: width,
      h: height,
      pose: pose ? pose.map((p) => [round(p.x), round(p.y), round(p.visibility ?? 0)]) : null,
      left: hand(result.leftHandLandmarks[0]),
      right: hand(result.rightHandLandmarks[0]),
    });
    if (this.frames.length > MAX_FRAMES) this.frames.splice(0, this.frames.length - MAX_FRAMES);
  }

  addSign(target: string | null, times: number[], guesses: Guess[]): void {
    this.signs.push({
      target,
      from: this.time(times[0]),
      to: this.time(times.at(-1)!),
      guesses: guesses.map((g) => ({ ...g, p: round(g.p) })),
    });
  }

  clear(): void {
    this.frames.length = 0;
    this.signs.length = 0;
    this.origin = undefined;
  }

  /** The recording as a JSON file. */
  toFile(): File {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
    const body = JSON.stringify({
      format: "speaktome-sign-check",
      version: 1,
      createdAt: new Date().toISOString(),
      featureVersion: FEATURE_VERSION,
      browser: navigator.userAgent,
      signs: this.signs,
      frames: this.frames,
    });
    return new File([body], `speaktome-signs-${stamp}.json`, { type: "application/json" });
  }
}
