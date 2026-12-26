import { assertEquals } from "jsr:@std/assert@1";
import ts from "typescript";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { endingOf, exposed, fromNames, installedAt, libraryOf, libraryRows, ownRows, packageRows, tsconfigNames, tsconfigOf } from "./importPaths.ts";

function project(files: Record<string, unknown>) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "brisa-paths-")));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
}
const labels = (rows: { label: string }[]) => rows.map((r) => r.label);

Deno.test("paths and baseUrl lead to folders", () => {
  const root = project({
    "tsconfig.json": `{ // comment\n "compilerOptions": { "baseUrl": "./src", "paths": { "@/*": ["./*"], "config": ["./config/main.ts"] } } }`,
    "src/modules/setup/a.ts": "",
  });
  const names = tsconfigNames(tsconfigOf(join(root, "src/modules/setup/a.ts"), root)!);
  assertEquals(fromNames(names, "modules/setup/", root), { rows: [], folders: [join(root, "src/modules/setup/")] });
  assertEquals(fromNames(names, "modules/setup/a", root).folders, [join(root, "src/modules/setup/")]);
  assertEquals(fromNames(names, "@/modules/", root).folders, [join(root, "src/modules/"), join(root, "src/@/modules/")]);
  assertEquals(labels(fromNames(names, "", root).rows), ["@/", "config"]);
  assertEquals(labels(fromNames(names, "co", root).rows), ["config"]);
});

Deno.test("reads what a tsconfig extends and the configs it refers to", () => {
  const root = project({
    "web/tsconfig.json": { files: [], references: [{ path: "./tsconfig.app.json" }] },
    "web/tsconfig.app.json": { extends: "../base/tsconfig.json" },
    "base/tsconfig.json": { compilerOptions: { paths: { "modules/*": ["../web/src/modules/*"] } } },
  });
  const names = tsconfigNames(join(root, "web/tsconfig.json"));
  assertEquals(fromNames(names, "modules/", root).folders, [join(root, "web/src/modules/")]);
  assertEquals(labels(fromNames(names, "mod", root).rows), ["modules/"]);
});

Deno.test("a pattern with something after the star names the folders that have it", () => {
  const root = project({ "packages/ui/src/index.ts": "", "packages/api/src/index.ts": "", "packages/docs/readme.md": "" });
  const names = [{ name: "@app/*", targets: [join(root, "packages/*/src")] }];
  assertEquals(labels(fromNames(names, "@app/", root).rows), ["api", "ui"]);
  assertEquals(labels(fromNames(names, "", root).rows), ["@app/"]);
});

Deno.test("a library offers what its exports name, and nothing private", () => {
  const root = project({
    "node_modules/lib/package.json": {
      exports: {
        ".": "./index.js",
        "./package.json": "./package.json",
        "./style.css": "./dist/style.css",
        "./server": { types: "./dist/server.d.ts", import: "./dist/server.js" },
        "./icons/*": { types: "./dist/icons/*.d.ts", default: "./dist/icons/*.js" },
        "./raw/*": "./dist/raw/*",
        "./icons/secret": null,
        "./raw/internal/*": null,
      },
    },
    "node_modules/lib/dist/icons/a.js": "",
    "node_modules/lib/dist/icons/a.d.ts": "",
    "node_modules/lib/dist/icons/deep/b.js": "",
    "node_modules/lib/dist/icons/secret.js": "",
    "node_modules/lib/dist/raw/x.js": "",
    "node_modules/lib/dist/raw/x.js.map": "",
    "node_modules/lib/dist/raw/internal/y.js": "",
  });
  const dir = installedAt("lib", join(root, "src/deep/a.ts"))!;
  assertEquals(labels(packageRows("lib", dir, "lib/")), ["style.css", "server", "icons/", "raw/"]);
  assertEquals(labels(packageRows("lib", dir, "lib/icons/")), ["a", "deep/"]);
  assertEquals(labels(packageRows("lib", dir, "lib/icons/deep/")), ["b"]);
  assertEquals(labels(packageRows("lib", dir, "lib/raw/")), ["x.js"]);
  assertEquals(installedAt("other", join(root, "a.ts")), undefined);
});

Deno.test("a library without exports offers its files", () => {
  const root = project({ "package.json": { main: "a.js" }, "a.js": "", "a.d.ts": "", "README.md": "", "fp/add.js": "" });
  assertEquals(labels(packageRows("lib", root, "lib/")), ["a.js", "fp/"]);
  assertEquals(labels(packageRows("lib", root, "lib/fp/")), ["add.js"]);
  assertEquals(packageRows("lib", root, "lib/../"), []);
  assertEquals(packageRows("lib", project({ "package.json": { exports: "./a.js" }, "a.js": "" }), "lib/"), []);
});

Deno.test("JSR subpaths and own #names", () => {
  assertEquals(labels(libraryRows("@std/cli", [".", "./parse-args", "./unstable/spinner"], "@std/cli/")), ["parse-args", "unstable/"]);
  const root = project({ "package.json": { imports: { "#lib/*": "./src/lib/*.ts", "#env": { default: "./env.ts" } } }, "src/lib/a.ts": "" });
  assertEquals(labels(ownRows(join(root, "src/x.ts"), root, "#")), ["lib/", "env"].map((l) => `#${l}`));
  assertEquals(labels(ownRows(join(root, "src/x.ts"), root, "#lib/")), ["a"]);
  assertEquals(exposed({ "./old/": "./src/lib/" }, root), ["./old/a.ts"]);
});

Deno.test("finds which part of a path is the library", () => {
  const imports = { "@std/cli": "jsr:@std/cli@^1", "local": "./src/local.ts", "modules/": "./src/modules/" };
  assertEquals(libraryOf("@std/cli/pa", imports), { name: "@std/cli", spec: "jsr:@std/cli@^1" });
  assertEquals(libraryOf("local/", imports), undefined);
  assertEquals(libraryOf("react-dom/", imports), { name: "react-dom" });
  assertEquals(libraryOf("@types/node/f", {}), { name: "@types/node" });
  assertEquals(["react", "@std/", "node:fs/", "https://x/", ""].map((t) => libraryOf(t, {})), [undefined, undefined, undefined, undefined, undefined]);
});

Deno.test("files are named as the config allows", () => {
  assertEquals(endingOf({ allowImportingTsExtensions: true }), "ts");
  assertEquals(endingOf({ moduleResolution: ts.ModuleResolutionKind.Bundler }), "none");
  assertEquals(endingOf({ module: ts.ModuleKind.NodeNext }), "js");
});
