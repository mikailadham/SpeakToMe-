// Reads signs from HolisticLandmarker results: cuts the stream into signs,
// then classifies each one.

import type { HolisticLandmarkerResult } from "@mediapipe/tasks-vision";
import { frameFromHolistic, sequenceFeatures } from "./features";
import { loadSignNet, topGuesses, type Guess, type SignNet } from "./model";
import { SignSegmenter, type HandsState, type Sign } from "./segmenter";

export const BIM_MODEL = "/models/bim/";

let shared: Promise<SignNet> | undefined;

/** Loads the BIM model once per page. */
export function loadBimModel(): Promise<SignNet> {
  shared ??= loadSignNet(BIM_MODEL);
  shared.catch(() => (shared = undefined));
  return shared;
}

export interface ReaderHandlers {
  /** A sign started or ended. */
  onSigning(signing: boolean): void;
  /** Likeliest words for a finished sign, most likely first, and the frames they were read from. */
  onSign(guesses: Guess[], sign: Sign): void;
}

export class SignReader {
  private readonly segmenter = new SignSegmenter();
  private signing = false;

  constructor(
    private readonly net: SignNet,
    private readonly lang: "en" | "ms",
    private readonly handlers: ReaderHandlers,
  ) {}

  /** What the hands were doing in the latest frame. */
  get state(): HandsState {
    return this.segmenter.state;
  }

  /** Call for every tracked camera frame. time is in milliseconds. */
  push(result: HolisticLandmarkerResult, width: number, height: number, time: number): void {
    const sign = this.segmenter.push(frameFromHolistic(result, width, height), time);
    if (this.segmenter.signing !== this.signing) {
      this.signing = this.segmenter.signing;
      this.handlers.onSigning(this.signing);
    }
    if (!sign) return;
    const features = sequenceFeatures(sign.frames, { times: sign.times });
    if (!features) return;
    // Classify after this frame is drawn, so the camera view doesn't stutter.
    setTimeout(() => this.handlers.onSign(topGuesses(this.net.manifest, this.net.logits(features), this.lang), sign));
  }

  reset(): void {
    this.segmenter.reset();
    if (this.signing) {
      this.signing = false;
      this.handlers.onSigning(false);
    }
  }
}
