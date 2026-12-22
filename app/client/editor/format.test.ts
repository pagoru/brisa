import { assertEquals } from "jsr:@std/assert";
import type { Request } from "../lsp/format";
import { formatInto, type Range } from "./format";

const fake = (text: string, selection?: Range) => {
  const edits: [string, boolean | undefined][] = [];
  return {
    edits,
    text: () => text,
    selection: () => selection,
    indent: () => ({ tabSize: 2, insertSpaces: true }),
    edit: (next: string, keep?: boolean) => void edits.push([next, keep]),
    type: (next: string) => void (text = next),
  };
};

Deno.test("formats the selection when asked, and keeps it selected", async () => {
  const editor = fake("a  b", { from: 1, to: 3 });
  let got: Request | undefined;
  const error = await formatInto(editor, "/p", "/p/a.ts", true, async (request) => ((got = request), { text: "a b" }));
  assertEquals([got?.range, error, editor.edits], [{ from: 1, to: 3 }, "", [["a b", true]]]);
});

Deno.test("saving formats the whole text, whatever is selected", async () => {
  const editor = fake("a  b", { from: 1, to: 3 });
  let got: Request | undefined;
  await formatInto(editor, "/p", "/p/a.css", false, async (request) => ((got = request), { text: "a b" }));
  assertEquals([got?.range, got?.asked, editor.edits], [undefined, false, [["a b", false]]]);
});

Deno.test("what was typed while the formatter ran stays", async () => {
  const editor = fake("a  b");
  await formatInto(editor, "/p", "/p/a.rs", true, async () => (editor.type("a  bc"), { text: "a b" }));
  assertEquals([editor.text(), editor.edits], ["a  bc", []]);
});

Deno.test("reports a missing formatter only when asked, and failures always", async () => {
  const none = async () => ({ missing: "no rustfmt" });
  assertEquals(await formatInto(fake("a"), "/p", "a.rs", false, none), undefined);
  assertEquals(await formatInto(fake("a"), "/p", "a.rs", true, none), "no rustfmt");
  assertEquals(await formatInto(fake("a"), "/p", "a.rs", false, () => Promise.reject("boom")), "boom");
});
