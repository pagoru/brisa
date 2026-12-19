import { assertEquals } from "jsr:@std/assert@1";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkable } from "./ignored.ts";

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
