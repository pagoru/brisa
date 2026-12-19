import { changeRows } from "./changeTree.ts";
import type { Change } from "./api.ts";

const assertEquals = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

const c = (path: string): Change => ({ path, old: null, kind: "modified", staged: false, unstaged: true });

Deno.test("folders first, single-folder chains joined", () => {
  const rows = changeRows([c("z.ts"), c("a/b/c/x.ts"), c("a/b/c/y.ts"), c("src/m.ts"), c("src/n/o.ts")], new Set());
  assertEquals(rows.map((r) => (r.type === "folder" ? `${r.depth}:${r.name}/` : `${r.depth}:${r.change.path}`)), [
    "0:a/b/c/",
    "1:a/b/c/x.ts",
    "1:a/b/c/y.ts",
    "0:src/",
    "1:n/",
    "2:src/n/o.ts",
    "1:src/m.ts",
    "0:z.ts",
  ]);
});

Deno.test("a closed folder hides its content but keeps every file", () => {
  const rows = changeRows([c("a/x.ts"), c("a/b/y.ts")], new Set(["a"]));
  assertEquals(rows.length, 1);
  assertEquals(rows[0].type === "folder" && rows[0].files.length, 2);
});
