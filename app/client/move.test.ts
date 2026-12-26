import { copied, copyName, dragSet, inverse, named, refusal } from "./move.ts";

const same = (actual: unknown, expected: unknown) => {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`${a} is not ${e}`);
};

Deno.test("a folder takes its selected contents along", () => {
  same(dragSet(["/p/a", "/p/a/b.ts", "/p/ab.ts"]), ["/p/a", "/p/ab.ts"]);
});

Deno.test("refuses its own subtree and the folder it is already in", () => {
  same(refusal(["/p/a"], "/p/a/b"), "Can't move into itself");
  same(refusal(["/p/a"], "/p/a"), "Can't move into itself");
  same(refusal(["/p/a/x.ts", "/p/a/y.ts"], "/p/a"), "Already here");
  same(refusal(["/p/a/x.ts", "/p/y.ts"], "/p/a"), null);
  same(refusal(["/p/ab"], "/p/a"), null);
});

Deno.test("keeps both under a free name", () => {
  same(copyName("a.ts", new Set(["a.ts"])), "a copy.ts");
  same(copyName("a.ts", new Set(["a copy.ts"])), "a copy 2.ts");
  same(copyName(".env", new Set()), ".env copy");
});

Deno.test("undo reverses the order", () => {
  same(inverse([{ from: "/p/a", to: "/p/x/a" }, { from: "/p/b", to: "/p/x/b" }]), [
    { from: "/p/x/b", to: "/p/b" },
    { from: "/p/x/a", to: "/p/a" },
  ]);
});

Deno.test("what was skipped is not trashed after a cut", () => {
  same(copied(["/a/x", "/a/f.ts"], ["/a/x", "/a/f.ts"], []), ["/a/x", "/a/f.ts"]);
  same(copied(["/a/f.ts", "/a/g.ts"], ["/a/g.ts"], ["/a/f.ts"]), ["/a/g.ts"]);
  same(copied(["/a/x", "/a/xy"], ["/a/x/1.ts", "/a/x/in/2.ts", "/a/xy"], ["/a/x/3.ts"]), ["/a/x/1.ts", "/a/x/in/2.ts", "/a/xy"]);
});

Deno.test("one item goes under the name typed for it", () => {
  const taken = new Set(["a.ts", "b.ts"]);
  same(named("/p/a.ts", "/p", "c.ts", taken, true), { from: "/p/a.ts", to: "/p/c.ts", exists: false });
  same(named("/p/a.ts", "/p", "b.ts", taken, true), { from: "/p/a.ts", to: "/p/b.ts", exists: true });
  same(named("/p/a.ts", "/p", "a.ts", taken, true), { from: "/p/a.ts", to: "/p/a copy.ts" });
  same(named("/p/a.ts", "/p", "a.ts", taken, false), null);
});

Deno.test("a typed name stays in its folder", () => {
  for (const name of ["..", ".", "../a.ts", "x/a.ts", "x\\a.ts"]) {
    let refused = "";
    try { named("/p/a.ts", "/p", name, new Set(), true); } catch (e) { refused = String(e); }
    same(refused, `"${name}" is not a valid name`);
  }
});
