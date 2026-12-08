import { describe, expect, it } from "vitest";
import type { HolisticLandmarkerResult } from "@mediapipe/tasks-vision";
import fixtures from "./fixtures/mysign.json";
import { FEATURES, FRAMES, frameFromHolistic, isActive, resampleIndices, sequenceFeatures, type Frame } from "./features";

const cases = fixtures.cases as unknown as { name: string; frames: Frame[]; features: number[] }[];

describe("sequenceFeatures matches ml/signs/features.py", () => {
  for (const c of cases) {
    it(c.name, () => {
      const x = sequenceFeatures(c.frames);
      expect(x).not.toBeNull();
      expect(x!.length).toBe(FRAMES * FEATURES);
      let worst = 0;
      x!.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - c.features[i]))));
      expect(worst).toBeLessThan(2e-4);
    });
  }
});

describe("resampleIndices", () => {
  it("spreads indices evenly and keeps both ends", () => {
    expect(resampleIndices(1, 4)).toEqual([0, 0, 0, 0]);
    expect(resampleIndices(4, 4)).toEqual([0, 1, 2, 3]);
    expect(resampleIndices(64)).toHaveLength(FRAMES);
    expect(resampleIndices(64).at(-1)).toBe(63);
  });
});

describe("sequenceFeatures", () => {
  it("returns null when no hand is raised", () => {
    const resting = cases[0].frames.filter((f) => !isActive(f));
    expect(resting.length).toBeGreaterThan(0);
    expect(sequenceFeatures(resting)).toBeNull();
    expect(sequenceFeatures(resting, { trim: false })).not.toBeNull();
  });
});

describe("frameFromHolistic", () => {
  const point = (x: number, y: number) => ({ x, y, z: 0, visibility: 1 });
  const pose = Array.from({ length: 33 }, () => point(0.5, 0.5));
  // Unmirrored front camera: the signer's left shoulder and wrist are on the image's right.
  pose[11] = point(0.6, 0.4);
  pose[12] = point(0.4, 0.4);
  pose[15] = point(0.7, 0.3);
  pose[16] = point(0.3, 0.6);
  const hand = (x: number, y: number) => Array.from({ length: 21 }, () => point(x, y));
  const result = (left: ReturnType<typeof hand> | null, right: ReturnType<typeof hand> | null) =>
    ({
      poseLandmarks: [pose],
      leftHandLandmarks: left ? [left] : [],
      rightHandLandmarks: right ? [right] : [],
    }) as unknown as HolisticLandmarkerResult;

  it("scales x by the aspect ratio so both axes use image heights", () => {
    const frame = frameFromHolistic(result(hand(0.7, 0.3), null), 640, 480)!;
    expect(frame.pose[3][0]).toBeCloseTo(0.6 * (640 / 480));
    expect(frame.pose[3][1]).toBeCloseTo(0.4);
    expect(frame.left![0][0]).toBeCloseTo(0.7 * (640 / 480));
  });

  it("gives each hand to the side of the nearer wrist", () => {
    const swapped = frameFromHolistic(result(hand(0.3, 0.6), hand(0.7, 0.3)), 480, 640)!;
    expect(swapped.left![0][1]).toBeCloseTo(0.3);
    expect(swapped.right![0][1]).toBeCloseTo(0.6);
    const lone = frameFromHolistic(result(null, hand(0.7, 0.3)), 480, 640)!;
    expect(lone.right).toBeNull();
    expect(lone.left).not.toBeNull();
  });

  it("returns null with no body", () => {
    expect(frameFromHolistic({ poseLandmarks: [], leftHandLandmarks: [], rightHandLandmarks: [] } as never, 640, 480)).toBeNull();
  });
});
