// Puts MediaPipe's WASM runtime and the holistic landmark model in
// public/mediapipe/, so the app serves them itself. Self-hosting keeps them
// working under cross-origin isolation (COEP), which blocks most CDN files.
// Runs before `dev` and `build`; files already present are left alone.
import { copyFile, mkdir, rename, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const out = path.join(root, "public", "mediapipe");
const wasmSrc = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/1/holistic_landmarker.task";
const MODEL = path.join(out, "holistic_landmarker.task");

const exists = (p) => stat(p).then(() => true, () => false);

async function download(url, dest, attempts = 4) {
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(dest + ".part"));
      await rename(dest + ".part", dest);
      return;
    } catch (err) {
      if (i === attempts) throw err;
      console.warn(`Download failed (${err.message}), retrying...`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}

await mkdir(path.join(out, "wasm"), { recursive: true });
for (const file of [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_module_internal.js",
  "vision_wasm_module_internal.wasm",
]) {
  await copyFile(path.join(wasmSrc, file), path.join(out, "wasm", file));
}

if (!(await exists(MODEL))) {
  console.log("Downloading the MediaPipe holistic landmark model (14 MB)...");
  await download(MODEL_URL, MODEL);
}
console.log("MediaPipe assets ready in public/mediapipe/");
