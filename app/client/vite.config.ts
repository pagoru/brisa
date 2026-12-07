import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  // Not `.pathname`, which is not a real path on Windows.
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/app/core/**"] } },
  build: { target: "safari16", outDir: "../../dist", emptyOutDir: true },
});
