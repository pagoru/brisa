import react from "@vitejs/plugin-react";
const here = import.meta.dirname;
export default { root: here, base: "./", publicDir: "../public", plugins: [react(), { name: "mock", enforce: "pre", transform(code, id) {
  if (id.endsWith("/client/Workspace.tsx")) return code.replace("api.current = event.api;", "api.current = event.api; window.dock = event.api;");
} }],
 build: { outDir: "/tmp/mockout", emptyOutDir: true, rollupOptions: { output: { codeSplitting: false, entryFileNames: "app.js", assetFileNames: "app[extname]" }, input: here + "/app.html" }, target: "es2022", assetsInlineLimit: 1e8, modulePreload: false } };
