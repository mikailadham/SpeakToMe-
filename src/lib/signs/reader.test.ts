import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { HolisticLandmarkerResult } from "@mediapipe/tasks-vision";
import fixtures from "./fixtures/mysign.json";
import { isActive, type Frame, type Point } from "./features";
import { decodeFloat16, SignNet, topGuesses, type Guess, type ModelManifest } from "./model";
import { SignReader } from "./reader";

const manifest = JSON.parse(readFileSync(fixtures.model, "utf8")) as ModelManifest;
const bytes = readFileSync(fixtures.model.replace("model.json", manifest.weights));
const net = new SignNet(manifest, decodeFloat16(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));

// Turns a fixture frame (image units) back into what HolisticLandmarker reports.
const WIDTH = 480;
const HEIGHT = 640;
function toResult(frame: Frame): HolisticLandmarkerResult {
  const landmark = ([x, y]: Point) => ({ x: (x * HEIGHT) / WIDTH, y, z: 0, visibility: 1 });
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  [0, 2, 5, 11, 12, 13, 14, 15, 16].forEach((index, i) => (pose[index] = landmark(frame.pose[i])));
  return {
    poseLandmarks: [pose],
    leftHandLandmarks: frame.left ? [frame.left.map(landmark)] : [],
    rightHandLandmarks: frame.right ? [frame.right.map(landmark)] : [],
  } as unknown as HolisticLandmarkerResult;
}

describe("SignReader", () => {
  for (const c of fixtures.cases) {
    it(`reads ${c.name} like the Python pipeline`, async () => {
      vi.useFakeTimers();
      const frames = c.frames as unknown as Frame[];
      const signs: Guess[][] = [];
      const signing: boolean[] = [];
      const reader = new SignReader(net, "en", { onSign: (g) => signs.push(g), onSigning: (s) => signing.push(s) });
      // MySign clips stop mid-sign, so lower the hands: repeat the resting
      // first frame. A seated clip starts with the hands on the table, above
      // the activity line, and already ends resting there.
      const seated = isActive(frames[0]);
      const stream = [...frames, ...Array(20).fill(seated ? frames.at(-1) : frames[0])];
      stream.forEach((frame, i) => reader.push(toResult(frame), WIDTH, HEIGHT, (i * 1000) / 30));
      vi.runAllTimers();
      vi.useRealTimers();

      // Hands resting on the table look like a sign until they have been still for a moment.
      if (seated) expect(signing.slice(-2)).toEqual([true, false]);
      else expect(signing).toEqual([true, false]);
      expect(signs).toHaveLength(1);
      const expected = topGuesses(manifest, Float32Array.from(c.logits), "en");
      expect(signs[0][0].word).toBe(expected[0].word);
      expect(signs[0][0].p).toBeCloseTo(expected[0].p, 3);
    });
  }
});
