import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { yamlTokens } from "./yamlTokens";

Deno.test("each YAML value has its type", async () => {
  const code = `n: -2.5\nb: [true, null, ~, plain text, !!str 3, yes]\nm: |\n  4\n`;
  const support = await LanguageDescription.matchFilename(languages, "a.yaml")!.load();
  const found = yamlTokens(support.language.parser.parse(code), (a, b) => code.slice(a, b))
    .map((t) => `${code.slice(t.from, t.to).trim()}:${t.type}`).join(" ");
  const expected = "-2.5:number true:boolean null:null ~:null plain text:string 3:string yes:string 4:string";
  if (found !== expected) throw new Error(found);
});
