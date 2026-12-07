// @ts-check
import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import svelte from "@astrojs/svelte";

// Cross-origin isolation lets the in-browser models use WASM threads.
// server.mjs sends these in production; this sends them in `astro dev`.
const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  // Standalone mode serves static files and on-demand routes from one
  // handler. server.mjs wraps it, so auto-start is disabled there.
  adapter: node({ mode: "standalone" }),
  integrations: [svelte()],
  server: { host: true, headers: isolationHeaders },
  i18n: {
    locales: ["en", "ms"],
    defaultLocale: "en",
    routing: { prefixDefaultLocale: false },
  },
  vite: {
    // MediaPipe ships its own WASM loader; bundling it again breaks it.
    optimizeDeps: { exclude: ["@mediapipe/tasks-vision"] },
  },
});
