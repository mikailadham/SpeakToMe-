import { describe, expect, it } from "vitest";
import type { Frame, Point } from "./features";
import { SignSegmenter } from "./segmenter";

// Shoulders one unit apart at y = 0; a wrist at y = 0.5 is raised, at 1.25 resting.
function frame(wristY: number | null): Frame {
  const pose: Point[] = Array.from({ length: 9 }, () => [0, 0] as const);
  pose[3] = [0.5, 0];
  pose[4] = [-0.5, 0];
  const right = wristY === null ? null : Array.from({ length: 21 }, () => [0, wristY] as const);
  return { pose, left: null, right };
}

function run(segmenter: SignSegmenter, heights: (number | null)[], step = 33) {
  const signs: Frame[][] = [];
  heights.forEach((h, i) => {
    const sign = segmenter.push(frame(h), i * step);
    if (sign) signs.push(sign);
  });
  return signs;
}

describe("SignSegmenter", () => {
  it("cuts a sign from the first to the last raised frame once the hands drop", () => {
    const heights = [1.25, 1.25, 0.5, 0.4, 0.3, 0.4, 0.5, 0.6, 0.7, 0.5, 1.25, ...Array(15).fill(1.25)];
    const segmenter = new SignSegmenter();
    const signs = run(segmenter, heights);
    expect(signs).toHaveLength(1);
    expect(signs[0].map((f) => f.right![0][1])).toEqual([0.5, 0.4, 0.3, 0.4, 0.5, 0.6, 0.7, 0.5]);
    expect(segmenter.signing).toBe(false);
  });

  it("keeps a sign together through a short dip", () => {
    const heights = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 1.0, 0.5, 0.5, 0.5, ...Array(15).fill(1.25)];
    expect(run(new SignSegmenter(), heights)).toHaveLength(1);
  });

  it("ignores a hand that only flicks up", () => {
    expect(run(new SignSegmenter(), [1.25, 0.5, 0.5, ...Array(15).fill(1.25)])).toHaveLength(0);
  });

  it("treats a lost body like lowered hands", () => {
    const signs = run(new SignSegmenter(), [...Array(10).fill(0.5), ...Array(15).fill(null)]);
    expect(signs).toHaveLength(1);
    expect(signs[0]).toHaveLength(10);
  });

  it("cuts off a sign that goes on too long", () => {
    const signs = run(new SignSegmenter({ maxMs: 1000 }), Array(70).fill(0.5));
    expect(signs.length).toBe(2);
  });
});
