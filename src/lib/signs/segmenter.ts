// Cuts the camera stream into single signs. A sign starts when a hand rises
// into signing space and ends once the hands have been lowered, or have come
// to rest on a table, for a moment: the same rule ml/signs/features.py uses
// to trim training clips.

import { handPlaces, REST_LOOKBACK_MS, stillSince, type Frame, type HandPlace } from "./features";

export interface SegmenterOptions {
  /** End a sign after the hands have been down this long. MySign signs dip below the line for up to ~0.33 s mid-sign. */
  endAfterMs?: number;
  /** Signs longer than this are cut off. The longest MySign sign is ~3.5 s. */
  maxMs?: number;
  /** Ignore shorter movements: a hand passing through, not a sign. */
  minMs?: number;
}

/** A finished sign with the frames before it, as sequenceFeatures() takes them. */
export interface Sign {
  frames: Frame[];
  /** Milliseconds, one per frame. */
  times: number[];
}

/** What the hands are doing now. */
export type HandsState = "away" | "down" | "resting" | "signing";

interface Entry {
  frame: Frame;
  time: number;
}

export class SignSegmenter {
  private readonly endAfterMs: number;
  private readonly maxMs: number;
  private readonly minMs: number;
  // Recent frames: the sign so far, and REST_LOOKBACK_MS before it, so that
  // trimming sees how long the hands had been resting.
  private entries: Entry[] = [];
  private places: [HandPlace[], HandPlace[]] = [[], []];
  private resting: [boolean[], boolean[]] = [[], []];
  private recording = false;
  private startTime = 0;
  private lastState: HandsState = "away";

  constructor(options: SegmenterOptions = {}) {
    this.endAfterMs = options.endAfterMs ?? 400;
    this.maxMs = options.maxMs ?? 4500;
    this.minMs = options.minMs ?? 200;
  }

  /** True while a sign is being recorded. */
  get signing(): boolean {
    return this.recording;
  }

  /** What the hands were doing in the latest frame. */
  get state(): HandsState {
    return this.lastState;
  }

  /**
   * Adds one camera frame (null when no body is seen), timed in milliseconds.
   * Returns a finished sign, or null.
   */
  push(frame: Frame | null, time: number): Sign | null {
    if (frame) this.add(frame, time);
    else this.lastState = "away";

    if (!this.recording) {
      this.forget(time - REST_LOOKBACK_MS);
      if (frame && this.active(this.entries.length - 1)) {
        this.recording = true;
        this.startTime = time;
      }
      return null;
    }

    // A hand that looked like it was signing may turn out to have been settling onto the table.
    let first = -1;
    let last = -1;
    for (let i = 0; i < this.entries.length; i++) {
      if (this.entries[i].time < this.startTime || !this.active(i)) continue;
      if (first < 0) first = i;
      last = i;
    }
    if (first < 0) {
      this.recording = false;
      return null;
    }
    const firstTime = this.entries[first].time;
    const lastTime = this.entries[last].time;
    this.startTime = firstTime;
    if (time - lastTime < this.endAfterMs && time - firstTime < this.maxMs) return null;

    this.recording = false;
    const from = this.entries.findIndex((e) => e.time >= firstTime - REST_LOOKBACK_MS);
    const kept = this.entries.slice(from, last + 1);
    // The next sign starts after this one: drop its frames.
    this.drop(last + 1);
    if (lastTime - firstTime < this.minMs) return null;
    return { frames: kept.map((e) => e.frame), times: kept.map((e) => e.time) };
  }

  /** Drops any sign in progress and the frames before it. */
  reset(): void {
    this.drop(this.entries.length);
    this.recording = false;
    this.lastState = "away";
  }

  private add(frame: Frame, time: number): void {
    this.entries.push({ frame, time });
    const times = this.entries.map((e) => e.time);
    const now = handPlaces(frame);
    for (const side of [0, 1] as const) {
      const places = this.places[side];
      const resting = this.resting[side];
      places.push(now[side]);
      resting.push(false);
      const start = stillSince(places, times, places.length - 1);
      if (start >= 0) resting.fill(true, start);
    }
    const i = this.entries.length - 1;
    this.lastState = this.active(i)
      ? "signing"
      : now.some((p, side) => p.raised && this.resting[side][i])
        ? "resting"
        : "down";
  }

  private active(i: number): boolean {
    return (
      (this.places[0][i].raised && !this.resting[0][i]) || (this.places[1][i].raised && !this.resting[1][i])
    );
  }

  /** Drops frames older than time. */
  private forget(time: number): void {
    let n = 0;
    while (n < this.entries.length && this.entries[n].time < time) n++;
    this.drop(n);
  }

  private drop(n: number): void {
    if (n <= 0) return;
    this.entries.splice(0, n);
    for (const side of [0, 1]) {
      this.places[side].splice(0, n);
      this.resting[side].splice(0, n);
    }
  }
}
