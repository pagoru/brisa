import { assertEquals } from "jsr:@std/assert";
import { formatEditor, formatsSelection, type Range } from "./format";

const fake = (text: string, selection?: Range) => {
  const edits: [string, boolean | undefined][] = [];
  return { edits, text: () => text, selection: () => selection, edit: (next: string, keep?: boolean) => void edits.push([next, keep]) };
};

Deno.test("formats the selection when asked, and keeps it selected", async () => {
  const editor = fake("a  b", { from: 1, to: 3 });
  let got: unknown;
  const error = await formatEditor(editor, "/p", "/p/a.ts", true, async (_root, _path, _text, range) => ((got = range), "a b"));
  assertEquals([got, error, editor.edits], [{ from: 1, to: 3 }, "", [["a b", true]]]);
});

Deno.test("saving formats the whole text, whatever is selected", async () => {
  const editor = fake("a  b", { from: 1, to: 3 });
  let got: unknown = "unset";
  await formatEditor(editor, "/p", "/p/a.css", false, async (_root, _path, _text, range) => ((got = range), "a b"));
  assertEquals([got, editor.edits], [undefined, [["a b", false]]]);
});

Deno.test("says so where Prettier cannot format a selection, without running it", async () => {
  const editor = fake("a{}", { from: 0, to: 2 });
  let ran = false;
  const error = await formatEditor(editor, "/p", "/p/a.css", true, async () => ((ran = true), ""));
  assertEquals([ran, error?.includes("selection"), editor.edits], [false, true, []]);
  assertEquals(["a.tsx", "a.mjs", "a.JSON", "a.yml", "a.md", "a.html"].map(formatsSelection), [true, true, true, false, false, false]);
});

Deno.test("reports a missing Prettier only when asked, and failures always", async () => {
  const none = async () => null;
  assertEquals(await formatEditor(fake("a"), "/p", "a.ts", false, none), undefined);
  assertEquals((await formatEditor(fake("a"), "/p", "a.ts", true, none))?.includes("not pinned"), true);
  assertEquals(await formatEditor(fake("a"), "/p", "a.ts", false, () => Promise.reject("boom")), "boom");
});
