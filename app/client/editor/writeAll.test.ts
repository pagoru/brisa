import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { buffers } from "./buffers.ts";
import { writeAll } from "./writeAll.ts";

/** Files on a disk of its own; `refuses` cannot be written with new text. */
function disk(files: Record<string, string>, refuses = "") {
  Object.assign(globalThis, { window: globalThis });
  return {
    read: async (path: string) => files[path],
    write: async (path: string, text: string, expected?: string) => {
      if (path === refuses) throw new Error(`${path} is read-only`);
      if (expected !== undefined && files[path] !== expected) throw new Error(`${path} changed`);
      files[path] = text;
    },
  };
}

/** An open editor, which saves what it is given to `files` unless `fails`. */
function editor(files: Record<string, string>, path: string, fails = false) {
  let text = files[path];
  const apply = async (next: string) => {
    text = next;
    if (fails && next.includes("new")) throw new Error("disk full");
    files[path] = next;
  };
  buffers.set(path, { root: "/p", text: () => text, apply } as never);
  return { text: () => text, type: (more: string) => (text += more) };
}

const renew = (_: string, text: string) => text.replace("old", "new");

Deno.test("writes closed files and open editors", async () => {
  const files = { a: "old a", b: "old b" };
  const open = editor(files, "b");
  await writeAll("/p", ["a", "b", "a"], renew, disk(files));
  buffers.clear();
  assertEquals([files, open.text()], [{ a: "new a", b: "new b" }, "new b"]);
});

Deno.test("when a file cannot be written, the ones before go back", async () => {
  const files = { a: "old a", b: "old b" };
  await assertRejects(() => writeAll("/p", ["a", "b"], renew, disk(files, "b")), Error, "read-only");
  assertEquals(files, { a: "old a", b: "old b" });
});

Deno.test("when an editor cannot be saved, everything goes back", async () => {
  const files = { a: "old a", b: "old b", c: "old c" };
  const [b, c] = [editor(files, "b"), editor(files, "c", true)];
  await assertRejects(() => writeAll("/p", ["a", "b", "c"], renew, disk(files)), Error, "disk full");
  buffers.clear();
  assertEquals([files, b.text(), c.text()], [{ a: "old a", b: "old b", c: "old c" }, "old b", "old c"]);
});

Deno.test("what another program wrote meanwhile stays", async () => {
  const files: Record<string, string> = { a: "old a", b: "old b" };
  const change = (path: string, text: string) => {
    if (path === "b") files.b = "theirs";
    return renew(path, text);
  };
  await assertRejects(() => writeAll("/p", ["a", "b"], change, disk(files)), Error, "b changed");
  assertEquals(files, { a: "old a", b: "theirs" });
});

Deno.test("what is typed meanwhile stays, and it says so", async () => {
  const files = { b: "old b", c: "old c" };
  const b = editor(files, "b");
  editor(files, "c");
  const slow = buffers.get("c")!;
  slow.apply = async () => {
    if (b.text() === "new b") b.type("!");
    throw new Error("disk full");
  };
  await assertRejects(() => writeAll("/p", ["b", "c"], renew, disk(files)), Error, "could not be put back");
  buffers.clear();
  assertEquals(b.text(), "new b!");
});
