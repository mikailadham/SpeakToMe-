// Production entry for Railway. Wraps Astro's Node handler so every
// response, static files included, gets the same security headers.
import http from "node:http";

process.env.ASTRO_NODE_AUTOSTART = "disabled";
const { handler } = await import("./dist/server/entry.mjs");

const HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  // Camera and microphone only for this site; nothing else.
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=()",
};

const host = process.env.HOST ?? "0.0.0.0";
const port = Number(process.env.PORT ?? 4321);

const server = http.createServer((req, res) => {
  for (const [name, value] of Object.entries(HEADERS)) res.setHeader(name, value);
  if (req.url?.startsWith("/mediapipe/")) {
    res.setHeader("Cache-Control", "public, max-age=604800");
  } else if (req.url?.startsWith("/models/")) {
    // Sign models keep their names when retrained: check for a new one on each visit.
    res.setHeader("Cache-Control", "public, no-cache");
  }
  handler(req, res);
});

server.listen(port, host, () => {
  console.log(`Speak To Me listening on http://${host}:${port}`);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
