/** What each token of a fixture ends up colored, both from the type service and from the grammar. */
import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightTree, tagHighlighter } from "@lezer/highlight";
import ts from "typescript";
import { colors } from "../../core/types/colors.ts";
import { syntaxSpecs } from "./syntax";

/** `name:kind` for every name and keyword the type service paints in `code`, and `+role` for each finer kind if `fine`. */
function typed(code: string, path = "/a.ts", fine = false) {
  const files: Record<string, string> = {
    [path]: code,
    "/lib.d.ts": "interface Console { log(a: unknown): void } declare var console: Console;",
    "/i18next.d.ts": `declare module "i18next" { export const version: string; export function init(): void; }`,
  };
  const service = ts.createLanguageService({
    getCompilationSettings: () => ({ noLib: true, experimentalDecorators: true, jsx: ts.JsxEmit.Preserve }),
    getScriptFileNames: () => Object.keys(files),
    getScriptVersion: () => "1",
    getScriptSnapshot: (f) => (f in files ? ts.ScriptSnapshot.fromString(files[f]) : undefined),
    getCurrentDirectory: () => "/",
    getDefaultLibFileName: () => "/lib.d.ts",
    fileExists: (f) => f in files,
    readFile: (f) => files[f],
  });
  const found = colors(service, path);
  return fine ? found.map(({ from, to, kind, roles = [] }) => [`${code.slice(from, to)}:${kind}`, ...roles].join("+")) : found.map(({ from, to, kind }) => `${code.slice(from, to)}:${kind}`);
}

const has = (found: string[], ...expected: string[]) => {
  for (const one of expected) {
    if (!found.includes(one)) throw new Error(`${one} missing in ${found.join(" ")}`);
  }
};

const never = (found: string[], name: string, kind: string) => {
  const wrong = found.filter((one) => one.startsWith(`${name}:`) && one !== `${name}:${kind}`);
  if (wrong.length || !found.includes(`${name}:${kind}`)) throw new Error(`${name} is not only ${kind}: ${wrong}`);
};

const i18n = Deno.readTextFileSync(new URL("./fixtures/i18n.ts.txt", import.meta.url));

Deno.test("react-i18next declarations", () => {
  const found = typed(i18n);
  never(found, "KPrefix", "typeParameter");
  never(found, "Ns", "typeParameter");
  has(found, "useTranslation:function", "const:keyword", "extends:keyword", "undefined:keyword", "boolean:keyword");
  has(found, "useSuspense:property", "keyPrefix:property", "t:property");
  // Interfaces and type aliases look like text, as in WebStorm, unless a scheme colors them.
  has(found, "UseTranslationOptions:className", "UseTranslationLegacy:className", "FlatNamespace:text");
});

Deno.test("values, members and globals", () => {
  const found = typed(`
    import { version, init } from "i18next";
    export const exported = 1;
    const local = 2;
    const arrow = (value: number) => value;
    class Store { static count = 0; static make() {} items = []; add() { this.items; Store.count; Store.make(); } }
    enum Color { Red }
    function run(callback: () => void) { callback(); console.log([exported, local, version, Color.Red, init, arrow]); }
  `);
  has(found, "version:global", "exported:global", "local:variable", "console:global", "log:function");
  has(found, "run:function", "arrow:function", "arrow:variable", "init:function", "value:parameter", "callback:parameter");
  has(found, "count:staticProperty", "make:staticFunction", "items:property", "add:function", "Red:staticProperty");
  has(found, "Store:className", "Color:className");
});

Deno.test("what each name is, for schemes that tell them apart", () => {
  const found = typed(`
    interface Place { open(): void } abstract class Room implements Place { static count = 0; static readonly MAX = 8; static make() {} open() {} size = 1; }
    class Hall extends Room {} enum Size { Small } type Sizes = Size[]; namespace Inner { export function go() {} }
    const LIMIT = -1; const made = Room.make(); export const NAME = "a";
    function run(kept: number, changed: string) {
      let total = 0; let once; once = 1; const same = kept; changed = "b"; total++;
      Inner.go(); run(total, changed); new Hall().open(); return [once, same, void 0, Size.Small, Room.MAX, Room.count, LIMIT, NAME, made] as unknown;
    }
  `, "/a.ts", true);
  has(found, "Place:className+interface", "Room:className+abstractClass", "Hall:className", "Size:className+enum", "Sizes:className+typeAlias", "Inner:className+namespace");
  has(found, "count:staticProperty+staticField", "MAX:staticProperty+staticField+constant", "Small:staticProperty+staticField+enumMember", "size:property");
  has(found, "make:staticFunction+method+staticMethod", "open:function+method", "run:function", "run:function+call", "go:function", "go:function+call");
  has(found, "LIMIT:variable+constant", "NAME:global+constant", "made:variable", "number:keyword+primitive", "unknown:keyword+primitive", "void:keyword+primitive", "void:keyword");
  never(found, "total", "variable+reassignedVariable");
  never(found, "changed", "parameter+reassignedParameter");
  never(found, "kept", "parameter");
  never(found, "once", "variable");
  never(found, "same", "variable");
});

Deno.test("decorators and JSX", () => {
  const found = typed(`function tag(a: number) { return (b: unknown) => b; } @tag(1) class A {}
    const Card = (props: { id: string }) => <div id={props.id} />; <Card id="x" />;`, "/a.tsx");
  has(found, "tag:meta", "Card:function", "id:property");
  if (found.includes("div:text")) throw new Error("JSX tags belong to the grammar");
});

/** `text=color` for each piece the grammar colors, by the color's variable name. */
async function painted(file: string, code: string) {
  const support = await LanguageDescription.matchFilename(languages, file)!.load();
  const style = tagHighlighter(
    syntaxSpecs(file).map(({ tag, color }) => ({ tag, class: color?.replace(/var\(--(syn-)?|\)/g, "") ?? "" })),
  );
  const found: string[] = [];
  highlightTree(support.language.parser.parse(code), style, (from, to, name) => {
    found.push(`${code.slice(from, to)}=${name}`);
  });
  return found;
}

Deno.test("each language's own colors", async () => {
  has(await painted("a.json", `{"a": [1, true]}`), `"a"=property`, "1=number", "true=keyword", ":=punctuation");
  has(await painted("a.json", `[null]`), "null=meta");
  has(
    await painted("a.css", "a.b:hover { color: red; width: 1px }"),
    "a=tag", "b=tag", "hover=tag", "color=attribute", "red=value", "px=value", "1=number",
  );
  has(await painted("a.html", `<p id="a">&amp;</p>`), "p=tag", "id=attribute", `"a"=value`, "&amp;=special");
  has(await painted("a.rs", "fn go() { vec![1]; }"), "fn=keyword", "go=function", "vec=special");
  has(await painted("a.toml", "name = 'x' # c"), "name=keyword", "'x'=string", "# c=comment");
  has(await painted("a.yaml", `key: "v" # c`), "key=property", `"v"=string`, "# c=doc");
  has(await painted("a.sh", `if ls "a"; then fi`), "if=keyword", "ls=keyword", `"a"=string`);
});
