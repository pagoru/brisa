import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { colorLine, cutAt, highlighterFor } from "./highlightLine";

Deno.test("the grammar colors a line with the editor's classes", async () => {
  const support = await LanguageDescription.matchFilename(languages, "a.ts")!.load();
  const spans = colorLine('const name = "x";', support.language.parser, highlighterFor("a.ts"));
  if (spans.map((s) => s.text).join("") !== 'const name = "x";') throw new Error("text changed");
  const keyword = spans.find((s) => s.text === "const")!;
  const string = spans.find((s) => s.text === '"x"')!;
  if (!keyword.className || !string.className || keyword.className === string.className) {
    throw new Error(JSON.stringify(spans));
  }
});

Deno.test("the match cuts through colored pieces", () => {
  const cut = cutAt([{ text: "const", className: "a" }, { text: " name", className: "" }], 3, 7);
  const shown = cut.map((s) => `${s.text}${s.inside ? "*" : ""}`).join("|");
  if (shown !== "con|st*| n*|ame") throw new Error(shown);
});
