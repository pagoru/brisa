import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { EditorState } from "@codemirror/state";
import { selfClose } from "./selfClose.ts";

const tsx = javascript({ jsx: true, typescript: true });

/** `|` marks the cursor; the result shows the text after the slash edit, or null for a plain slash. */
const run = (support: typeof tsx, source: string) => {
  const pos = source.indexOf("|");
  const doc = source.replace("|", "");
  const state = EditorState.create({ doc, extensions: [support] });
  const edit = selfClose(state, pos);
  if (!edit) return null;
  const out = doc.slice(0, pos) + edit.insert + doc.slice(pos);
  return out.slice(0, edit.cursor) + "|" + out.slice(edit.cursor);
};
const eq = (a: unknown, b: unknown) => {
  if (a !== b) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

Deno.test("JSX tags self-close", () => {
  eq(run(tsx, "const a = <Button|"), "const a = <Button | />");
  eq(run(tsx, "const a = <div|"), "const a = <div | />");
  eq(run(tsx, "return <A.B|"), "return <A.B | />");
  eq(run(tsx, "const a = <Button disabled|"), "const a = <Button disabled />|");
  eq(run(tsx, "const a = <Button disabled |"), "const a = <Button disabled />|");
  eq(run(tsx, "f(<Foo|)"), "f(<Foo | />)");
});

Deno.test("code after the tag", () => {
  eq(run(tsx, "function A() {\n  return (\n    <div>\n      <Button|\n    </div>\n  );\n}\n"), "function A() {\n  return (\n    <div>\n      <Button | />\n    </div>\n  );\n}\n");
  eq(run(tsx, "function A() {\n  return <Button|\n}\n"), "function A() {\n  return <Button | />\n}\n");
  eq(run(tsx, 'const a = <Button |a="x">hi</Button>'), null);
});

Deno.test("plain slashes stay plain", () => {
  eq(run(tsx, "const a = b |"), null);
  eq(run(tsx, "const a = 1 < b|"), null);
  eq(run(tsx, "// <Button|"), null);
  eq(run(tsx, "const s = '<Button|'"), null);
  eq(run(tsx, "const a = <Button a={b|"), null);
  eq(run(tsx, 'const a = <Button a="x|'), null);
  eq(run(tsx, "const a = <Button|>"), null);
  eq(run(tsx, "const a = <p>text <|"), null);
});

Deno.test("HTML: only void elements", () => {
  eq(run(html(), "<br|"), "<br | />");
  eq(run(html(), '<img src="a.png"|'), '<img src="a.png" />|');
  eq(run(html(), "<div|"), null);
  eq(run(html(), "<!-- <br| -->"), null);
});
