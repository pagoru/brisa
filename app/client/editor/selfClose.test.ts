import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { EditorState } from "@codemirror/state";
import { endsVoid, selfClose } from "./selfClose";

const tsx = () => javascript({ jsx: true, typescript: true });
/** `|` marks the caret. */
const at = (marked: string, language = tsx()) => {
  const head = marked.indexOf("|");
  const state = EditorState.create({ doc: marked.replace("|", ""), extensions: [language] });
  return selfClose(state, head);
};
const same = (found: unknown, expected: unknown) => {
  if (found !== expected) throw new Error(`${found} != ${expected}`);
};

Deno.test("after a tag name", () => {
  same(at("const a = <div|"), " />");
  same(at("const a = <Button|"), " />");
  same(at("const a = <Foo.Bar|"), " />");
  same(at("const a = <div>\n  <Button|\n</div>"), " />");
});

Deno.test("after attributes", () => {
  same(at(`const a = <Button a="1"|`), " />");
  same(at(`const a = <Button a="1" |`), "/>");
  same(at("const a = <Button b={x}|"), " />");
  same(at("const a = <input disabled|"), " />");
});

Deno.test("not in other places", () => {
  same(at("const a = b|"), undefined);
  same(at("const a = x < y|"), undefined);
  same(at(`const a = "<div|"`), undefined);
  same(at("// <div|"), undefined);
  same(at(`const a = <Button a="x|`), undefined);
  same(at("const a = <Button a=|"), undefined);
  same(at("const a = <Button a={x|"), undefined);
  same(at("const a = <div>|</div>"), undefined);
  same(at("const a = <div|>"), undefined);
  same(at("const a = <div></|"), undefined);
});

Deno.test("html", () => {
  same(at("<div|", html()), " />");
  same(at(`<img src="a"|`, html()), " />");
  same(at("<p>text|", html()), undefined);
});

Deno.test("void elements get no closing tag", () => {
  const void_ = (marked: string) => endsVoid(EditorState.create({ doc: marked.replace("|", ""), extensions: [tsx()] }), marked.indexOf("|"));
  same(void_("const a = <input|"), true);
  same(void_("const a = <br|"), true);
  same(void_("const a = <div|"), false);
  same(void_("const a = <Input|"), false);
});
