import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: decodeURIComponent(new URL(".", import.meta.url).pathname),
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/app/core/**"] } },
  build: { target: "safari16", outDir: "../../dist", emptyOutDir: true },
});
