import { LanguageDescription, LanguageSupport, type LRLanguage } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { styleTags, tags as t } from "@lezer/highlight";
import { http } from "../http/language";
import { isHttpFile } from "../http/parse";
import { isPhp } from "../php/files";
import { aliasTag, enumMemberTag, enumTag, interfaceTag, traitTag } from "./syntax";

/** What a name in PHP is by its place, which the grammar leaves out: a class, a constant or a parameter. */
const phpNames = styleTags(Object.fromEntries([
  ...["NewExpression", "ScopedExpression", "BaseClause", "ClassInterfaceClause", "UseDeclaration", "NamedType", "CatchDeclarator", "Attribute"]
    .flatMap((parent) => [[`${parent}/Name`, t.className], [`${parent}/QualifiedName/Name`, t.className]]),
  ["Name", t.constant(t.name)],
  ["ScopedExpression/ClassMemberName/Name", t.constant(t.propertyName)],
  ["Parameter/VariableName PropertyParameter/VariableName VariadicParameter/VariableName", t.local(t.variableName)],
]));
const rustNames = styleTags({
  "TraitItem/TypeIdentifier": traitTag,
  "EnumItem/TypeIdentifier": enumTag,
  "TypeItem/TypeIdentifier": aliasTag,
  "EnumVariant/Identifier": enumMemberTag,
  "ConstItem/BoundIdentifier": t.constant(t.name),
  "Parameter/BoundIdentifier": t.local(t.variableName),
});
let php: Promise<LanguageSupport> | undefined;
let rust: Promise<LanguageSupport> | undefined;
const withNames = (names: typeof phpNames) => ({ language, support }: LanguageSupport) =>
  new LanguageSupport((language as LRLanguage).configure({ props: [names] }), support);

/** The grammar for a file name, if there is one. Grammars load on demand, so they cost nothing at startup. */
export function languageFor(name: string) {
  if (isHttpFile(name)) return Promise.resolve(http());
  if (isPhp(name)) return php ??= LanguageDescription.matchFilename(languages, "a.php")!.load().then(withNames(phpNames));
  if (name.endsWith(".rs")) return rust ??= LanguageDescription.matchFilename(languages, "a.rs")!.load().then(withNames(rustNames));
  // React code is often in plain .js files, so they get the JSX grammar too.
  const known = name.replace(/\.jsonc$/, ".json").replace(/\.svg$/, ".xml").replace(/\.[mc]?js$/, ".jsx");
  const grammar = LanguageDescription.matchFilename(languages, known);
  // Markdown also gets the grammar of each fenced block.
  return grammar?.name === "Markdown"
    ? import("@codemirror/lang-markdown").then(({ markdown, markdownLanguage }) =>
      markdown({ base: markdownLanguage, codeLanguages: languages })
    )
    : grammar?.load();
}
