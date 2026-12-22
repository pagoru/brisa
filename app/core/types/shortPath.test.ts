import { shortPath } from "./shortPath.ts";

const cases: [string, string][] = [
  ["/home/me/app/src/a.ts", "src/a.ts"],
  ["/home/me/app/node_modules/react/index.d.ts", "react/index.d.ts"],
  ["/home/me/app/.brisa/types/remote/jsr.io/@std/path/1.0.0/mod.ts", "jsr.io/@std/path/1.0.0/mod.ts"],
  ["/home/me/.local/deno-dir/npm/registry.npmjs.org/@types/nodemailer/6.4.1/index.d.ts", "@types/nodemailer/6.4.1/index.d.ts"],
  ["/Users/me/Library/Caches/deno/npm/registry.npmjs.org/zod/3.23.8/index.d.ts", "zod/3.23.8/index.d.ts"],
  ["/home/me/other/b.ts", "~/other/b.ts"],
  ["/opt/lib/c.ts", "/opt/lib/c.ts"],
];

Deno.test("files are named by project path, package path or home path", () => {
  for (const [file, want] of cases) {
    const got = shortPath("/home/me/app", file);
    if (got !== want) throw new Error(`${file}: ${got}, not ${want}`);
  }
});
