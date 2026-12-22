import { assertEquals } from "jsr:@std/assert@1";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkable, Ignored } from "./ignored.ts";

const make = (git: boolean) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "brisa-ignored-")));
  if (git) execFileSync("git", ["init", "-q"], { cwd: root });
  const put = (p: string, text = "export {}") => {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), text);
    return join(root, p);
  };
  return { root, put };
};

Deno.test("skips files git ignores, in nested .gitignore files and info/exclude too", () => {
  const { root, put } = make(true);
  put(".gitignore", "generated/\n");
  put("pkg/.gitignore", "*.gen.ts\n");
  writeFileSync(join(root, ".git/info/exclude"), "local.ts\n");
  const files = [put("a.ts"), put("generated/b.ts"), put("pkg/c.ts"), put("pkg/d.gen.ts"), put("local.ts")];
  assertEquals(checkable(root, files), [files[0], files[2]]);
});

Deno.test("includes ignored files when asked, but never the noise folders", () => {
  const { root, put } = make(true);
  put(".gitignore", "generated/\n");
  const files = [put("a.ts"), put("generated/b.ts"), put("node_modules/x/i.ts")];
  assertEquals(checkable(root, files, true), [files[0], files[1]]);
});

Deno.test("outside git only the noise folders are skipped", () => {
  const { root, put } = make(false);
  const files = [put("a.ts"), put("dist/b.ts"), put("src/c.ts")];
  assertEquals(checkable(root, files), [files[0], files[2]]);
});

Deno.test("knows ignored files and folders, but not tracked ones, and asks again after a refresh", () => {
  const { root, put } = make(true);
  put(".gitignore", "generated/\nmixed/\n*.gen.ts\n");
  const tracked = put("mixed/tracked.ts");
  put("mixed/other.ts");
  put("src/b.gen.ts");
  put("src/generated/c.ts");
  execFileSync("git", ["add", "-f", "mixed/tracked.ts"], { cwd: root });
  const ignored = new Ignored(root);
  assertEquals([tracked, put("src/a.ts")].map((f) => ignored.has(f)), [false, false]);
  // A file made later in an ignored folder counts too.
  assertEquals([join(root, "mixed/other.ts"), join(root, "src/b.gen.ts"), put("src/generated/deep/new.ts")].map((f) => ignored.has(f)), [true, true, true]);
  put(".gitignore", "");
  assertEquals(ignored.has(join(root, "src/b.gen.ts")), true);
  ignored.refresh();
  assertEquals(ignored.has(join(root, "src/b.gen.ts")), false);
});

Deno.test("nothing is ignored outside git, or when the project is an ignored folder itself", () => {
  const outside = make(false);
  assertEquals(new Ignored(outside.root).has(outside.put("dist/a.ts")), false);
  const inside = make(true);
  inside.put(".gitignore", "copy/\n");
  const file = inside.put("copy/src/a.ts");
  assertEquals(new Ignored(join(inside.root, "copy")).has(file), false);
});
