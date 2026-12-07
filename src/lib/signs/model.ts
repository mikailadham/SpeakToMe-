// The sign classifier from ml/signs/model.py, run in plain TypeScript. The
// network has about a million weights and runs once per sign, so this takes
// tens of milliseconds and saves downloading a 15 MB inference runtime.
// model.test.ts checks it against logits from PyTorch.

import { FEATURES, FEATURE_VERSION, FRAMES } from "./features";

export interface SignEntry {
  gloss: string; // MySign's label, e.g. "ANGRY(II)"
  en: string;
  ms: string;
}

export interface ModelManifest {
  format: number;
  featureVersion: number;
  frames: number;
  features: number;
  config: { classes: number; dim: number; convs: number; layers: number; heads: number; kernel: number };
  layerNormEps: number;
  weights: string;
  dtype: "float16";
  tensors: { name: string; shape: number[]; offset: number }[];
  signs: SignEntry[];
  source: string;
  license: string;
}

/** Decodes IEEE half floats (little-endian). */
export function decodeFloat16(bytes: ArrayBuffer): Float32Array {
  const half = new Uint16Array(bytes);
  const out = new Float32Array(half.length);
  for (let i = 0; i < half.length; i++) {
    const h = half[i];
    const sign = h & 0x8000 ? -1 : 1;
    const exponent = (h >> 10) & 0x1f;
    const fraction = h & 0x3ff;
    out[i] =
      exponent === 0
        ? sign * 2 ** -14 * (fraction / 1024)
        : exponent === 31
          ? fraction
            ? NaN
            : sign * Infinity
          : sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
  }
  return out;
}

// erf to ~1.5e-7 (Abramowitz and Stegun 7.1.26), for PyTorch's exact GELU.
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return sign * y;
}

const gelu = (x: Float32Array) => {
  for (let i = 0; i < x.length; i++) x[i] = 0.5 * x[i] * (1 + erf(x[i] / Math.SQRT2));
  return x;
};

/** rows × inDim times PyTorch's weight (outDim × inDim), plus bias. */
function linear(x: Float32Array, rows: number, weight: Float32Array, bias: Float32Array): Float32Array {
  const outDim = bias.length;
  const inDim = weight.length / outDim;
  const y = new Float32Array(rows * outDim);
  for (let r = 0; r < rows; r++) {
    const xr = r * inDim;
    for (let o = 0; o < outDim; o++) {
      const wo = o * inDim;
      let s = bias[o];
      for (let i = 0; i < inDim; i++) s += weight[wo + i] * x[xr + i];
      y[r * outDim + o] = s;
    }
  }
  return y;
}

function layerNorm(x: Float32Array, rows: number, gain: Float32Array, bias: Float32Array, eps: number): Float32Array {
  const dim = gain.length;
  const y = new Float32Array(x.length);
  for (let r = 0; r < rows; r++) {
    const o = r * dim;
    let mean = 0;
    for (let i = 0; i < dim; i++) mean += x[o + i];
    mean /= dim;
    let variance = 0;
    for (let i = 0; i < dim; i++) variance += (x[o + i] - mean) ** 2;
    const inv = 1 / Math.sqrt(variance / dim + eps);
    for (let i = 0; i < dim; i++) y[o + i] = (x[o + i] - mean) * inv * gain[i] + bias[i];
  }
  return y;
}

function addInPlace(x: Float32Array, y: Float32Array): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] += y[i];
  return x;
}

export class SignNet {
  private readonly tensors = new Map<string, Float32Array>();

  constructor(
    readonly manifest: ModelManifest,
    weights: Float32Array,
  ) {
    if (manifest.format !== 1 || manifest.featureVersion !== FEATURE_VERSION) {
      throw new Error(`Unsupported sign model (format ${manifest.format}, features ${manifest.featureVersion})`);
    }
    if (manifest.frames !== FRAMES || manifest.features !== FEATURES) throw new Error("Sign model input shape mismatch");
    for (const { name, shape, offset } of manifest.tensors) {
      const size = shape.reduce((a, b) => a * b, 1);
      this.tensors.set(name, weights.subarray(offset, offset + size));
    }
  }

  private w(name: string): Float32Array {
    const t = this.tensors.get(name);
    if (!t) throw new Error(`Sign model is missing ${name}`);
    return t;
  }

  private lin(x: Float32Array, rows: number, name: string) {
    return linear(x, rows, this.w(`${name}.weight`), this.w(`${name}.bias`));
  }

  private norm(x: Float32Array, rows: number, name: string) {
    return layerNorm(x, rows, this.w(`${name}.weight`), this.w(`${name}.bias`), this.manifest.layerNormEps);
  }

  private feedForward(x: Float32Array, rows: number, name: string) {
    return this.lin(gelu(this.lin(x, rows, `${name}.0`)), rows, `${name}.2`);
  }

  /** features: FRAMES × FEATURES. Returns one logit per sign. */
  logits(features: Float32Array): Float32Array {
    const { dim, convs, layers, heads, kernel } = this.manifest.config;
    const T = FRAMES;
    let x = gelu(this.norm(this.lin(features, T, "embed.0"), T, "embed.1"));
    addInPlace(x, this.w("position"));

    for (let b = 0; b < convs; b++) {
      const p = `convs.${b}`;
      const w = this.w(`${p}.depthwise.weight`);
      const bias = this.w(`${p}.depthwise.bias`);
      const pad = Math.floor(kernel / 2);
      const y = new Float32Array(T * dim);
      for (let t = 0; t < T; t++) {
        for (let c = 0; c < dim; c++) {
          let s = bias[c];
          for (let j = 0; j < kernel; j++) {
            const src = t + j - pad;
            if (src >= 0 && src < T) s += w[c * kernel + j] * x[src * dim + c];
          }
          y[t * dim + c] = s;
        }
      }
      x = addInPlace(x, this.feedForward(this.norm(y, T, `${p}.norm`), T, `${p}.ff`));
    }

    const hd = dim / heads;
    const scale = 1 / Math.sqrt(hd);
    const scores = new Float32Array(T);
    for (let b = 0; b < layers; b++) {
      const p = `attention.${b}`;
      const qkv = this.lin(this.norm(x, T, `${p}.norm1`), T, `${p}.qkv`);
      const y = new Float32Array(T * dim);
      for (let h = 0; h < heads; h++) {
        const q0 = h * hd;
        const k0 = dim + h * hd;
        const v0 = 2 * dim + h * hd;
        for (let i = 0; i < T; i++) {
          let max = -Infinity;
          for (let j = 0; j < T; j++) {
            let s = 0;
            for (let d = 0; d < hd; d++) s += qkv[i * 3 * dim + q0 + d] * qkv[j * 3 * dim + k0 + d];
            scores[j] = s * scale;
            if (scores[j] > max) max = scores[j];
          }
          let total = 0;
          for (let j = 0; j < T; j++) total += scores[j] = Math.exp(scores[j] - max);
          for (let d = 0; d < hd; d++) {
            let s = 0;
            for (let j = 0; j < T; j++) s += scores[j] * qkv[j * 3 * dim + v0 + d];
            y[i * dim + h * hd + d] = s / total;
          }
        }
      }
      addInPlace(x, this.lin(y, T, `${p}.out`));
      addInPlace(x, this.feedForward(this.norm(x, T, `${p}.norm2`), T, `${p}.ff`));
    }

    const pooled = new Float32Array(dim);
    for (let t = 0; t < T; t++) for (let c = 0; c < dim; c++) pooled[c] += x[t * dim + c] / T;
    return this.lin(this.norm(pooled, 1, "head.0"), 1, "head.2");
  }
}

export interface Guess {
  /** The word to show and say, in the language asked for. */
  word: string;
  /** Probability, with the variants of one word (ANGRY(I), ANGRY(II)) added together. */
  p: number;
  glosses: string[];
}

/** The k likeliest words, most likely first. */
export function topGuesses(manifest: ModelManifest, logits: Float32Array, lang: "en" | "ms", k = 5): Guess[] {
  let max = -Infinity;
  for (const v of logits) max = Math.max(max, v);
  let total = 0;
  const p = Array.from(logits, (v) => {
    const e = Math.exp(v - max);
    total += e;
    return e;
  });
  const byWord = new Map<string, Guess>();
  manifest.signs.forEach((sign, i) => {
    const word = sign[lang];
    const guess = byWord.get(word) ?? { word, p: 0, glosses: [] };
    guess.p += p[i] / total;
    guess.glosses.push(sign.gloss);
    byWord.set(word, guess);
  });
  return [...byWord.values()].sort((a, b) => b.p - a.p).slice(0, k);
}

/** Loads model.json and its weights from base, e.g. "/models/bim/". */
export async function loadSignNet(base: string): Promise<SignNet> {
  const response = await fetch(`${base}model.json`);
  if (!response.ok) throw new Error(`Sign model unavailable (${response.status})`);
  const manifest = (await response.json()) as ModelManifest;
  const weights = await fetch(new URL(manifest.weights, new URL(base, location.href)));
  if (!weights.ok) throw new Error(`Sign model weights unavailable (${weights.status})`);
  return new SignNet(manifest, decodeFloat16(await weights.arrayBuffer()));
}
