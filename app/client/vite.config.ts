import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Not `.pathname`, which is not a real path on Windows.
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: here("."),
  plugins: [react()],
  // What the plugins that come with Brisa import. See docs/plugins/parts.md.
  resolve: {
    alias: [
      // With two React fixes the package lacks: docs/editor-generics.md.
      { find: /^@lezer\/javascript$/, replacement: here("./editor/javascript/parser.js") },
      { find: "@brisa/api", replacement: here("./plugins/host/own.ts") },
      { find: /^@brisa\/parts\//, replacement: here("./") },
      { find: /^@brisa\/core\//, replacement: here("../core/") },
    ],
  },
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/app/core/**"] } },
  build: { target: "safari16", outDir: "../../dist", emptyOutDir: true },
});
