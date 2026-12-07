// Cuts the camera stream into single signs. A sign starts when a hand rises
// into signing space and ends once the hands have been lowered for a moment,
// the same rule ml/signs/features.py uses to trim training clips.

import { isActive, type Frame } from "./features";

export interface SegmenterOptions {
  /** End a sign after the hands have been down this long. MySign signs dip below the line for up to ~0.33 s mid-sign. */
  endAfterMs?: number;
  /** Signs longer than this are cut off. The longest MySign sign is ~3.5 s. */
  maxMs?: number;
  /** Ignore shorter movements: a hand passing through, not a sign. */
  minMs?: number;
}

export class SignSegmenter {
  private readonly endAfterMs: number;
  private readonly maxMs: number;
  private readonly minMs: number;
  private frames: Frame[] = [];
  private lastActive = -1;
  private startedAt = 0;
  private lastActiveAt = 0;

  constructor(options: SegmenterOptions = {}) {
    this.endAfterMs = options.endAfterMs ?? 400;
    this.maxMs = options.maxMs ?? 4500;
    this.minMs = options.minMs ?? 200;
  }

  /** True while a sign is being recorded. */
  get signing(): boolean {
    return this.frames.length > 0;
  }

  /**
   * Adds one camera frame (null when no body is seen), timed in milliseconds.
   * Returns a finished sign's frames, from the first to the last active frame,
   * or null.
   */
  push(frame: Frame | null, time: number): Frame[] | null {
    const active = frame !== null && isActive(frame);
    if (!this.signing) {
      if (!active) return null;
      this.frames = [frame];
      this.lastActive = 0;
      this.startedAt = this.lastActiveAt = time;
      return null;
    }
    if (frame) {
      this.frames.push(frame);
      if (active) {
        this.lastActive = this.frames.length - 1;
        this.lastActiveAt = time;
      }
    }
    if (time - this.lastActiveAt >= this.endAfterMs || time - this.startedAt >= this.maxMs) return this.finish();
    return null;
  }

  /** Drops any sign in progress. */
  reset(): void {
    this.frames = [];
    this.lastActive = -1;
  }

  private finish(): Frame[] | null {
    const sign = this.frames.slice(0, this.lastActive + 1);
    const long = this.lastActiveAt - this.startedAt >= this.minMs;
    this.reset();
    return long ? sign : null;
  }
}
