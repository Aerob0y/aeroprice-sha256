/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * In the built app, a Content Security Policy stops the page from sending data
 * anywhere: no network calls at all (connect-src 'none'). The dev server is left
 * without it because its hot reload needs inline scripts and a socket.
 */
const csp: Plugin = {
  name: "aeroprice-csp",
  apply: "build",
  transformIndexHtml: (html) =>
    html.replace(
      "<head>",
      `<head>\n    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'" />`,
    ),
};

export default defineConfig({
  plugins: [react(), csp],
  base: "./",
  build: { sourcemap: false, chunkSizeWarningLimit: 3000 },
  worker: { format: "es" },
  // Several tests run the whole Southlake chain more than once; CI runners are slower than a laptop.
  test: { testTimeout: 30_000 },
});
