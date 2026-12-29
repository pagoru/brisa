/**
 * Which color each kind of token gets, per language, after WebStorm's Darcula scheme.
 * Kept apart from the theme so tests can read it without an editor.
 */
import { Tag, tags as t } from "@lezer/highlight";
import { separatorTag } from "../http/language";
import { isPhp } from "../php/files";

/** What a name declares, for the grammars that tell (language.ts). Each looks like its parent when a scheme says nothing. */
export const interfaceTag = Tag.define("interface", t.typeName);
export const traitTag = Tag.define("trait", interfaceTag);
export const enumTag = Tag.define("enum", t.typeName);
export const aliasTag = Tag.define("typeAlias", t.typeName);
export const enumMemberTag = Tag.define("enumMember", t.variableName);

export type Spec = {
  tag: Tag | readonly Tag[];
  /** Which `--syn-*` it uses. Also its class, `syn-<kind>`, for a scheme to make it bold or italic. */
  kind?: string;
  /** Finer kinds that only some schemes color, the widest first: one more class each, `syn-<extra>`, with no rule otherwise. */
  extra?: string;
  color?: string;
  backgroundColor?: string;
  fontStyle?: string;
  fontWeight?: string;
  textDecoration?: string;
};

const color = (name: string) => `var(--${name.startsWith("editor") ? name : `syn-${name}`})`;
const paint = (tag: Spec["tag"], name: string, more?: Omit<Spec, "tag" | "color">): Spec =>
  ({ tag, kind: name, color: color(name), ...more });

const base: Spec[] = [
  { tag: [t.variableName, t.definition(t.variableName)], extra: "variable" },
  { tag: t.function(t.variableName), extra: "call" },
  { tag: [t.typeName, t.className, t.definition(t.className), t.namespace], extra: "class-name" },
  { tag: t.constant(t.name), extra: "constant" },
  { tag: interfaceTag, extra: "class-name interface" },
  { tag: traitTag, extra: "class-name interface trait" },
  { tag: enumTag, extra: "class-name enum" },
  { tag: aliasTag, extra: "class-name type-alias" },
  { tag: enumMemberTag, extra: "enum-member" },
  { tag: t.operator, extra: "operator" },
  { tag: t.bracket, extra: "bracket" },
  paint([t.keyword, t.bool, t.null, t.self, t.atom], "keyword"),
  paint([t.string, t.special(t.string), t.attributeValue], "string"),
  paint(t.escape, "keyword", { extra: "escape" }),
  paint(t.number, "number"),
  paint(t.regexp, "number", { extra: "regexp" }),
  paint(t.separator, "punctuation"),
  paint(t.comment, "comment"),
  paint(t.docComment, "doc", { fontStyle: "italic" }),
  paint([t.function(t.definition(t.variableName)), t.definition(t.function(t.variableName))], "function"),
  paint(t.function(t.propertyName), "function"),
  paint([t.propertyName, t.definition(t.propertyName)], "property"),
  paint([t.meta, t.annotation], "meta"),
  paint([t.tagName, t.angleBracket], "tag"),
  paint(t.attributeName, "attribute"),
  paint(t.character, "special"),
  paint(t.heading, "heading", { backgroundColor: color("code-bg"), fontWeight: "bold" }),
  { tag: t.strong, fontWeight: "bold" },
  { tag: t.emphasis, fontStyle: "italic" },
  paint([t.link, t.url], "link", { textDecoration: "underline" }),
];

const css: Spec[] = [
  paint([t.tagName, t.className, t.labelName, t.attributeName, t.operatorKeyword, t.definitionOperator], "tag"),
  paint([t.propertyName, t.variableName], "attribute"),
  paint([t.atom, t.unit], "value"),
  paint(t.color, "number"),
  paint(t.modifier, "keyword", { fontWeight: "bold" }),
  paint(t.special(t.variableName), "special"),
];

const http: Spec[] = [
  paint(t.null, "meta"),
  paint(separatorTag, "doc", { fontWeight: "bold" }),
  paint(t.attributeName, "tag"),
];

/** Overrides by file extension, where a language uses a tag for something else than JavaScript does. */
const byExtension: Record<string, Spec[]> = {
  css,
  json: [paint(t.null, "meta")],
  http,
  rest: http,
  scss: css,
  sass: css,
  less: css,
  html: [paint(t.attributeValue, "value"), paint(t.documentMeta, "tag")],
  md: [paint(t.monospace, "editor-text", { backgroundColor: color("code-bg") }), { tag: t.processingInstruction }],
  rs: [{ tag: t.local(t.variableName), extra: "parameter" }, paint(t.macroName, "special"), paint(t.special(t.variableName), "type-parameter", { fontStyle: "italic", extra: "lifetime" })],
  php: [
    paint([t.variableName, t.definition(t.variableName)], "property", { extra: "variable" }),
    paint(t.local(t.variableName), "property", { extra: "parameter" }),
    paint(t.function(t.variableName), "property", { extra: "call" }),
    paint(t.constant(t.propertyName), "property", { extra: "constant" }),
    // `<?php` and `?>`, apart from the HTML around them.
    paint(t.processingInstruction, "keyword"),
    paint(t.documentMeta, "tag"),
  ],
  toml: [paint([t.propertyName, t.atom], "keyword")],
  yaml: [
    paint(t.labelName, "tag"),
    paint(t.separator, "editor-text"),
    paint(t.comment, "doc", { fontStyle: "italic" }),
  ],
  sh: [
    paint(t.standard(t.variableName), "keyword"),
    paint([t.definition(t.variableName), t.attributeName], "editor-text"),
    paint(t.meta, "comment"),
  ],
};

const aliases: Record<string, string> = { htm: "html", markdown: "md", yml: "yaml", jsonc: "json", bash: "sh", zsh: "sh" };

export function syntaxSpecs(path: string): Spec[] {
  const extension = isPhp(path) ? "php" : path.split(".").pop()!.toLowerCase();
  return [...base, ...(byExtension[aliases[extension] ?? extension] ?? [])];
}

/** The classes of a token, for color schemes. */
export const classOf = ({ kind, extra }: Spec) => [kind, ...(extra?.split(" ") ?? [])].flatMap((it) => (it ? [`syn-${it}`] : [])).join(" ");

/** Languages that a scheme can color apart. */
export const LANGUAGES = ["js", "php", "css", "html", "json", "yaml", "rust", "lua", "python"] as const;
export type Language = (typeof LANGUAGES)[number];

export function languageOf(path: string): Language | undefined {
  if (isPhp(path)) return "php";
  const extension = path.split(".").pop()!.toLowerCase();
  if (/^[cm]?[jt]sx?$/.test(extension)) return "js";
  if (/^(css|scss|sass|less)$/.test(extension)) return "css";
  if (/^(html?|xml|svg|vue|svelte)$/.test(extension)) return "html";
  if (/^json[c5]?$/.test(extension)) return "json";
  if (/^ya?ml$/.test(extension)) return "yaml";
  if (extension === "lua") return "lua";
  if (extension === "py" || extension === "pyi") return "python";
  return extension === "rs" ? "rust" : undefined;
}
