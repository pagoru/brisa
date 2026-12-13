import { javascript } from "@codemirror/lang-javascript";
import { inClassString } from "./classContext.ts";

const parser = javascript({ jsx: true, typescript: true }).language.parser;

/** `|` marks the cursor. */
const at = (source: string) => {
  const pos = source.indexOf("|");
  const doc = source.replace("|", "");
  return inClassString(parser.parse(doc), doc, pos);
};
const yes = (source: string) => {
  if (!at(source)) throw new Error(`should complete: ${source}`);
};
const no = (source: string) => {
  if (at(source)) throw new Error(`should not complete: ${source}`);
};

Deno.test("attributes", () => {
  yes(`<div className="a |b" />`);
  yes(`<div class='|' />`);
  yes(`<Card containerClassName="p-2 |" />`);
  yes("<div className={`flex |${x}`} />");
  yes(`<div className={cond ? "a |" : "b"} />`);
  yes(`<div className={ok && "a |"} />`);
  no(`<div id="a |" />`);
  no(`<div className={useMemo(() => "a |")} />`);
  no(`<div className=|"a" />`);
  no(`<div className="a"| />`);
});

Deno.test("class helpers", () => {
  yes(`const c = clsx("a", { "b |": on }, ["c"]);`);
  no(`const c = clsx("a", { b: "x |" });`);
  yes(`const c = cn("a", cond && "b |");`);
  yes(`const c = cva("base", { variants: { s: { sm: "text-sm |" } } });`);
  no(`const c = other("a |");`);
  no(`const c = "a |";`);
});
