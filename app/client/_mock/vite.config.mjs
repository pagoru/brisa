import react from "@vitejs/plugin-react";
import base from "../vite.config";
export default { resolve: base.resolve, root: import.meta.dirname, base: "./", publicDir: "../public", plugins: [react(), { name: "dock", transform(code, id) { if (id.endsWith("/client/Workspace.tsx")) return code.replace("api.current = event.api;", "api.current = event.api; window.dock = event.api;"); }, enforce: "pre" }],
 build: { outDir: "/tmp/mockout", emptyOutDir: true, rollupOptions: { output: { codeSplitting: false, entryFileNames: "app.js", assetFileNames: "app[extname]" }, input: import.meta.dirname + "/app.html" }, target: "es2022", assetsInlineLimit: 1e8, modulePreload: false } };
