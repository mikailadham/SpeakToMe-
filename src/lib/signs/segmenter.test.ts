import { describe, expect, it } from "vitest";
import { activeFrames, type Frame, type Point } from "./features";
import { SignSegmenter, type HandsState, type Sign } from "./segmenter";

// Shoulders one unit apart at y = 0; a wrist at y = 0.5 is raised, at 1.25
// hanging down, at 0.7 resting on a table (above the activity line). x nudges
// a hand sideways, to make it move.
type Hand = number | [number, number] | null;
function frame(right: Hand, left: Hand = null): Frame {
  const pose: Point[] = Array.from({ length: 9 }, () => [0, 0] as const);
  pose[3] = [0.5, 0];
  pose[4] = [-0.5, 0];
  const hand = (h: Hand) => {
    if (h === null) return null;
    const [x, y] = typeof h === "number" ? [0, h] : h;
    return Array.from({ length: 21 }, () => [x, y] as const);
  };
  return { pose, left: hand(left), right: hand(right) };
}

const STEP = 1000 / 30;

function run(segmenter: SignSegmenter, frames: (Frame | null)[]) {
  const signs: Sign[] = [];
  const states: HandsState[] = [];
  frames.forEach((f, i) => {
    const sign = segmenter.push(f, i * STEP);
    states.push(segmenter.state);
    if (sign) signs.push(sign);
  });
  return { signs, states };
}

const heights = (hs: (number | null)[]) => hs.map((h) => (h === null ? null : frame(h)));
/** The frames training would keep: trimmed the same way as sequenceFeatures(). */
function trimmed(sign: Sign): Frame[] {
  const active = activeFrames(sign.frames, sign.times);
  return sign.frames.slice(active.indexOf(true), active.lastIndexOf(true) + 1);
}
const wristY = (f: Frame) => f.right![0][1];

describe("SignSegmenter", () => {
  it("cuts a sign from the first to the last raised frame once the hands drop", () => {
    const hs = [1.25, 1.25, 0.5, 0.4, 0.3, 0.4, 0.5, 0.6, 0.7, 0.5, 1.25, ...Array(15).fill(1.25)];
    const segmenter = new SignSegmenter();
    const { signs } = run(segmenter, heights(hs));
    expect(signs).toHaveLength(1);
    expect(trimmed(signs[0]).map(wristY)).toEqual([0.5, 0.4, 0.3, 0.4, 0.5, 0.6, 0.7, 0.5]);
    expect(signs[0].frames.at(-1)).toBe(trimmed(signs[0]).at(-1));
    expect(segmenter.signing).toBe(false);
  });

  it("keeps a sign together through a short dip", () => {
    const hs = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 1.0, 0.5, 0.5, 0.5, ...Array(15).fill(1.25)];
    expect(run(new SignSegmenter(), heights(hs)).signs).toHaveLength(1);
  });

  it("ignores a hand that only flicks up", () => {
    expect(run(new SignSegmenter(), heights([1.25, 0.5, 0.5, ...Array(15).fill(1.25)])).signs).toHaveLength(0);
  });

  it("treats a lost body like lowered hands", () => {
    const { signs } = run(new SignSegmenter(), heights([...Array(10).fill(0.5), ...Array(15).fill(null)]));
    expect(signs).toHaveLength(1);
    expect(trimmed(signs[0])).toHaveLength(10);
  });

  it("cuts off a sign that goes on too long", () => {
    const moving = Array.from({ length: 70 }, (_, i) => frame([0.3 * Math.sin(i / 3), 0.3]));
    expect(run(new SignSegmenter({ maxMs: 1000 }), moving).signs).toHaveLength(2);
  });

  it("doesn't read hands resting on a table as a sign", () => {
    const segmenter = new SignSegmenter();
    // A little tracking jitter, well within REST_EXTENT.
    const resting = Array.from({ length: 120 }, (_, i) => frame([0.02 * Math.sin(i), 0.7 + 0.02 * Math.cos(i * 1.7)]));
    const { signs, states } = run(segmenter, resting);
    expect(signs).toHaveLength(0);
    expect(segmenter.signing).toBe(false);
    expect(states.at(-1)).toBe("resting");
  });

  it("reads a sign made from the table and back", () => {
    const rest = () => frame(0.7);
    const sign = [0.6, 0.45, 0.3, 0.2, 0.25, 0.35, 0.2, 0.3, 0.45, 0.6].map((y, i) => frame([0.3 + 0.05 * i, y]));
    const { signs, states } = run(new SignSegmenter(), [
      ...Array.from({ length: 45 }, rest),
      ...sign,
      ...Array.from({ length: 45 }, rest),
    ]);
    expect(signs).toHaveLength(1);
    expect(trimmed(signs[0]).map(wristY)).toEqual([0.6, 0.45, 0.3, 0.2, 0.25, 0.35, 0.2, 0.3, 0.45, 0.6]);
    expect(states[44]).toBe("resting");
    expect(states[50]).toBe("signing");
    expect(states.at(-1)).toBe("resting");
  });

  it("reads one hand signing while the other rests on the table", () => {
    const sign = [0.6, 0.45, 0.3, 0.2, 0.25, 0.35, 0.2, 0.3, 0.45, 0.6].map((y, i) => frame([0.3 + 0.05 * i, y], 0.7));
    const { signs } = run(new SignSegmenter(), [
      ...Array.from({ length: 45 }, () => frame(1.25, 0.7)),
      ...sign,
      ...Array.from({ length: 20 }, () => frame(1.25, 0.7)),
    ]);
    expect(signs).toHaveLength(1);
    expect(trimmed(signs[0])).toHaveLength(10);
  });

  it("keeps the frames before a sign, so trimming sees how long the hands rested", () => {
    const sign = [0.6, 0.45, 0.3, 0.2, 0.3, 0.45, 0.6].map((y, i) => frame([0.3 + 0.05 * i, y]));
    const { signs } = run(new SignSegmenter(), [
      ...Array.from({ length: 90 }, () => frame(0.7)),
      ...sign,
      ...Array.from({ length: 40 }, () => frame(0.7)),
    ]);
    expect(signs).toHaveLength(1);
    const span = signs[0].times.at(-1)! - signs[0].times[0];
    expect(span).toBeGreaterThanOrEqual(2000);
    expect(span).toBeLessThan(2000 + 7 * STEP + 1);
  });
});
