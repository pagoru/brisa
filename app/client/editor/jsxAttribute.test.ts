import { javascript } from "@codemirror/lang-javascript";
import { componentAttribute } from "./jsxAttribute.ts";

const parser = javascript({ jsx: true, typescript: true }).language.parser;

/** `|` marks the cursor. */
const at = (source: string) => {
  const pos = source.indexOf("|");
  const doc = source.replace("|", "");
  return componentAttribute(parser.parse(doc), doc, pos);
};
const yes = (source: string) => {
  if (!at(source)) throw new Error(`should wrap: ${source}`);
};
const no = (source: string) => {
  if (at(source)) throw new Error(`should not wrap: ${source}`);
};

Deno.test("component attributes", () => {
  yes(`<Card ke| />`);
  yes(`<Card a="1" ke| />`);
  yes(`<Card ke|>x</Card>`);
  yes(`<ui.Card ke| />`);
  yes(`<Card | />`);
  yes(`<Card a={1} | />`);
});

Deno.test("not component attributes", () => {
  no(`<div ke| />`);
  no(`<div | />`);
  no(`<Card a=|"x" />`);
  no(`<Card a={x|} />`);
  no(`const x = ke|`);
});
