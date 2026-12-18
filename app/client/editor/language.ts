import { LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { http } from "../http/language";
import { isHttpFile } from "../http/parse";
import { isPhp } from "../php/files";

/** The grammar for a file name, if there is one. Grammars load on demand, so they cost nothing at startup. */
export function languageFor(name: string) {
  if (isHttpFile(name)) return Promise.resolve(http());
  const known = isPhp(name) ? "a.php" : name.replace(/\.jsonc$/, ".json").replace(/\.svg$/, ".xml");
  const grammar = LanguageDescription.matchFilename(languages, known);
  // Markdown also gets the grammar of each fenced block.
  return grammar?.name === "Markdown"
    ? import("@codemirror/lang-markdown").then(({ markdown, markdownLanguage }) =>
      markdown({ base: markdownLanguage, codeLanguages: languages })
    )
    : grammar?.load();
}
