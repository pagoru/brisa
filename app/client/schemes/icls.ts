/** Reads a color scheme exported by an IntelliJ IDE (`.icls`) as one of ours. No UI and no disk here. */
import type { Language } from "../editor/syntax";
import { EXTRAS, KINDS, luminance, PART_OF, type Extra, type Kind, type Place, type Scheme, type Token } from "./scheme";

/** Where each kind is in an `.icls`, the best name first. Old schemes lack the `DEFAULT_` ones. */
const ATTRIBUTES: Record<Kind | Extra, string[]> = {
  keyword: ["DEFAULT_KEYWORD", "JS.KEYWORD", "JAVA_KEYWORD"],
  string: ["DEFAULT_STRING", "JS.STRING", "JAVA_STRING"],
  number: ["DEFAULT_NUMBER", "JS.NUMBER", "JAVA_NUMBER"],
  comment: ["DEFAULT_LINE_COMMENT", "DEFAULT_BLOCK_COMMENT", "JS.LINE_COMMENT", "JAVA_LINE_COMMENT"],
  doc: ["DEFAULT_DOC_COMMENT", "JS.DOC_COMMENT", "JAVA_DOC_COMMENT"],
  function: ["DEFAULT_FUNCTION_DECLARATION", "JS.GLOBAL_FUNCTION", "METHOD_DECLARATION_ATTRIBUTES"],
  property: ["DEFAULT_INSTANCE_FIELD", "JS.INSTANCE_MEMBER_VARIABLE", "INSTANCE_FIELD_ATTRIBUTES"],
  type: ["DEFAULT_CLASS_REFERENCE", "TS.TYPE_ALIAS", "DEFAULT_CLASS_NAME", "CLASS_NAME_ATTRIBUTES"],
  typeParameter: ["TS.TYPE_PARAMETER", "TYPE_PARAMETER_NAME_ATTRIBUTES"],
  tag: ["DEFAULT_TAG", "HTML_TAG_NAME", "XML_TAG_NAME"],
  attribute: ["DEFAULT_ATTRIBUTE", "HTML_ATTRIBUTE_NAME", "XML_ATTRIBUTE_NAME"],
  value: ["HTML_ATTRIBUTE_VALUE", "XML_ATTRIBUTE_VALUE", "CSS.PROPERTY_VALUE"],
  punctuation: ["DEFAULT_COMMA", "DEFAULT_SEMICOLON", "JS.COMMA", "JAVA_COMMA"],
  global: ["JS.GLOBAL_VARIABLE", "DEFAULT_GLOBAL_VARIABLE"],
  meta: ["DEFAULT_METADATA", "ANNOTATION_NAME_ATTRIBUTES"],
  special: ["DEFAULT_ENTITY", "DEFAULT_VALID_STRING_ESCAPE"],
  link: ["HYPERLINK_ATTRIBUTES", "CTRL_CLICKABLE"],
  heading: ["MARKDOWN_HEADER_LEVEL_1"],
  className: ["DEFAULT_CLASS_REFERENCE", "DEFAULT_CLASS_NAME", "CLASS_NAME_ATTRIBUTES"],
  variable: ["DEFAULT_LOCAL_VARIABLE", "LOCAL_VARIABLE_ATTRIBUTES", "DEFAULT_IDENTIFIER"],
  parameter: ["DEFAULT_PARAMETER", "PARAMETER_ATTRIBUTES", "DEFAULT_IDENTIFIER"],
  constant: ["DEFAULT_CONSTANT", "STATIC_FINAL_FIELD_ATTRIBUTES"],
  call: ["DEFAULT_FUNCTION_CALL", "DEFAULT_FUNCTION_DECLARATION", "METHOD_CALL_ATTRIBUTES"],
  escape: ["DEFAULT_VALID_STRING_ESCAPE"],
  regexp: ["JS.REGEXP"],
  operator: ["DEFAULT_OPERATION_SIGN", "JAVA_OPERATION_SIGN"],
  bracket: ["DEFAULT_PARENTHS", "DEFAULT_BRACES", "DEFAULT_BRACKETS"],
  docTag: ["DEFAULT_DOC_COMMENT_TAG", "JAVA_DOC_TAG"],
  // Each is also part of a wider kind, so there is no need to look for that one's name here.
  namespace: [],
  abstractClass: ["ABSTRACT_CLASS_NAME_ATTRIBUTES", "KOTLIN_ABSTRACT_CLASS"],
  interface: ["DEFAULT_INTERFACE_NAME", "INTERFACE_NAME_ATTRIBUTES"],
  trait: ["KOTLIN_TRAIT"],
  enum: ["ENUM_NAME_ATTRIBUTES"],
  typeAlias: ["TS.TYPE_ALIAS", "KOTLIN_TYPE_ALIAS"],
  primitive: [],
  lifetime: [],
  method: ["DEFAULT_INSTANCE_METHOD", "METHOD_DECLARATION_ATTRIBUTES"],
  staticMethod: ["DEFAULT_STATIC_METHOD", "STATIC_METHOD_ATTRIBUTES"],
  staticField: ["DEFAULT_STATIC_FIELD", "STATIC_FIELD_ATTRIBUTES"],
  enumMember: ["KOTLIN_ENUM_ENTRY", "ENUM_CONST"],
  reassignedVariable: ["DEFAULT_REASSIGNED_LOCAL_VARIABLE", "REASSIGNED_LOCAL_VARIABLE_ATTRIBUTES"],
  reassignedParameter: ["DEFAULT_REASSIGNED_PARAMETER", "REASSIGNED_PARAMETER_ATTRIBUTES"],
};

/** What a language has of its own, for the same kinds. */
const LANGUAGE: Record<Language, Partial<Record<Kind | Extra, string[]>>> = {
  js: {
    keyword: ["JS.KEYWORD"], string: ["JS.STRING"], number: ["JS.NUMBER"], comment: ["JS.LINE_COMMENT"], doc: ["JS.DOC_COMMENT"],
    function: ["JS.INSTANCE_MEMBER_FUNCTION"], property: ["JS.INSTANCE_MEMBER_VARIABLE"], variable: ["JS.LOCAL_VARIABLE"],
    parameter: ["JS.PARAMETER"], escape: ["JS.VALID_STRING_ESCAPE"], method: ["JS.INSTANCE_MEMBER_FUNCTION"],
    staticMethod: ["JS.STATIC_MEMBER_FUNCTION"], staticField: ["JS.STATIC_MEMBER_VARIABLE"],
  },
  php: {
    keyword: ["PHP_KEYWORD"], string: ["PHP_STRING"], number: ["PHP_NUMBER"], comment: ["PHP_COMMENT"], doc: ["PHP_DOC_COMMENT_ID"],
    variable: ["PHP_VAR"], parameter: ["PHP_PARAMETER", "PHP_VAR"], constant: ["PHP_CONSTANT"], className: ["PHP_CLASS"],
    escape: ["PHP_ESCAPE_SEQUENCE"],
  },
  css: {
    tag: ["CSS.CLASS_NAME", "CSS.TAG_NAME", "CSS.IDENT"], attribute: ["CSS.PROPERTY_NAME"], value: ["CSS.PROPERTY_VALUE"],
    number: ["CSS.NUMBER"], string: ["CSS.STRING"], comment: ["CSS.COMMENT"], keyword: ["CSS.KEYWORD"], call: ["CSS.FUNCTION"],
  },
  html: {
    tag: ["HTML_TAG_NAME", "XML_TAG_NAME"], attribute: ["HTML_ATTRIBUTE_NAME", "XML_ATTRIBUTE_NAME"], value: ["HTML_ATTRIBUTE_VALUE", "XML_ATTRIBUTE_VALUE"],
    comment: ["HTML_COMMENT", "XML_COMMENT"], special: ["HTML_ENTITY_REFERENCE", "XML_ENTITY_REFERENCE"],
  },
  json: { property: ["JSON.PROPERTY_KEY"], keyword: ["JSON.KEYWORD"], string: ["JSON.STRING"], number: ["JSON.NUMBER"] },
  yaml: { property: ["YAML_SCALAR_KEY"], string: ["YAML_SCALAR_VALUE", "YAML_TEXT", "YAML_SCALAR_STRING"], doc: ["YAML_COMMENT"] },
  rust: {
    function: ["org.rust.FUNCTION"], call: ["org.rust.FUNCTION_CALL", "org.rust.FUNCTION"], variable: ["org.rust.VARIABLE", "DEFAULT_IDENTIFIER"],
    parameter: ["org.rust.PARAMETER"], special: ["org.rust.MACRO"], typeParameter: ["org.rust.TYPE_PARAMETER"], lifetime: ["org.rust.LIFETIME"],
    className: ["org.rust.STRUCT"], interface: ["org.rust.TRAIT"], trait: ["org.rust.TRAIT"], enum: ["org.rust.ENUM", "DEFAULT_CLASS_NAME"],
    enumMember: ["org.rust.ENUM_VARIANT", "DEFAULT_STATIC_FIELD"], typeAlias: ["org.rust.TYPE_ALIAS", "DEFAULT_CLASS_NAME"],
    namespace: ["org.rust.MODULE", "DEFAULT_IDENTIFIER"], primitive: ["org.rust.PRIMITIVE_TYPE"], property: ["org.rust.FIELD"],
    constant: ["org.rust.CONSTANT"], global: ["org.rust.STATIC", "org.rust.VARIABLE", "DEFAULT_IDENTIFIER"],
    method: ["org.rust.METHOD"], staticMethod: ["org.rust.ASSOC_FUNCTION"],
    reassignedVariable: ["org.rust.MUT_BINDING"], reassignedParameter: ["org.rust.MUT_PARAMETER"],
  },
  python: {
    keyword: ["PY.KEYWORD"], string: ["PY.STRING.B", "PY.STRING.U", "PY.STRING"], number: ["PY.NUMBER"], comment: ["PY.LINE_COMMENT"],
    function: ["PY.FUNC_DEFINITION"], call: ["PY.FUNCTION_CALL"], className: ["PY.CLASS_DEFINITION"], meta: ["PY.DECORATOR"], parameter: ["PY.PARAMETER"],
  },
  lua: {
    keyword: ["LUA_KEYWORD"], string: ["LUA_STRING"], number: ["LUA_NUMBER"], comment: ["LUA_COMMENT", "LUA_SHORT_COMMENT"],
    function: ["LUA_GLOBAL_FUNCTION", "LUA_GLOBAL_FUNCTION_ID"], className: ["LUA_CLASS_REFERENCE"], global: ["LUA_GLOBAL_VAR"],
    property: ["LUA_FIELD"], method: ["LUA_INSTANCE_METHOD"], staticMethod: ["LUA_STATIC_METHOD"], primitive: ["LUA_PRIMITIVE_TYPE"], variable: ["LUA_LOCAL_VAR"], parameter: ["LUA_PARAMETER"],
  },
};

const COLORS: Partial<Record<Place, string>> = {
  selection: "SELECTION_BACKGROUND",
  cursor: "CARET_COLOR",
  activeLine: "CARET_ROW_COLOR",
  lineNumbers: "LINE_NUMBERS_COLOR",
};

const PARENTS: Record<string, string> = {
  darcula: "darcula", default: "light", "intellij light": "light", light: "light", "islands light": "light",
  dark: "dark", "new dark": "dark", "islands dark": "dark", "islands darcula": "darcula", "high contrast": "dark",
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : dec ? Number(dec) : undefined;
    if (code !== undefined) return code <= 0x10ffff ? String.fromCodePoint(code) : "";
    return ENTITIES[name] ?? all;
  });

type Attribute = Record<string, string>;

/** IntelliJ leaves out leading zeros: `800` is `#000800`. */
const color = (value: string | undefined) =>
  value && /^[0-9a-f]{1,8}$/i.test(value) ? `#${value.toLowerCase().padStart(value.length > 6 ? 8 : 6, "0")}` : undefined;

/** Throws with what to tell the person when the text is not a scheme. */
export function readIcls(text: string): Scheme {
  const colors: Record<string, string> = {};
  const attributes: Record<string, { base?: string; own?: Attribute }> = {};
  let scheme: Attribute | undefined;
  let section = "";
  /** The attribute being read: its options are inside a <value>. */
  let current: { base?: string; own?: Attribute } | undefined;

  for (const [, close, tag, rest, empty] of text.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<(\/?)([\w-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    const at: Attribute = {};
    for (const [, name, a, b] of rest.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) at[name] = plain(a ?? b);
    if (tag === "scheme" && !close) scheme ??= at;
    else if (tag === "colors" || tag === "attributes") section = close || empty ? "" : tag;
    else if (tag === "value" && current) {
      if (close) current = undefined;
      else current.own = {};
      if (empty) current = undefined;
    } else if (tag === "option" && !close && at.name) {
      if (current?.own) current.own[at.name] = at.value ?? "";
      else if (section === "colors") colors[at.name] = at.value ?? "";
      else if (section === "attributes") {
        attributes[at.name] = { base: at.baseAttributes };
        current = empty ? undefined : attributes[at.name];
      }
    }
  }
  if (!scheme) throw new Error("This is not an IntelliJ color scheme: it has no <scheme>.");

  /** An attribute's own values, or those of the one it takes after. */
  const look = (name: string): Attribute | undefined => {
    const seen = new Set<string>();
    for (let at: string | undefined = name; at && !seen.has(at); at = attributes[at]?.base) {
      seen.add(at);
      if (attributes[at]?.own) return attributes[at].own;
    }
  };

  const editor: Scheme["editor"] = {};
  const put = (place: Place, value: string | undefined) => value && (editor[place] = value);
  put("background", color(look("TEXT")?.BACKGROUND));
  put("text", color(look("TEXT")?.FOREGROUND));
  for (const [place, name] of Object.entries(COLORS)) put(place as Place, color(colors[name]));
  put("searchMatch", color(look("TEXT_SEARCH_RESULT_ATTRIBUTES")?.BACKGROUND));
  put("bracket", color(look("MATCHED_BRACE_ATTRIBUTES")?.BACKGROUND));
  // Without one of its own, the bracket is not painted in another color.
  put("bracketText", color(look("MATCHED_BRACE_ATTRIBUTES")?.FOREGROUND) ?? (editor.bracket && editor.text));

  const read = (names: string[]): Token | undefined => {
    const found = names.map(look).find((it) => it && (color(it.FOREGROUND) || it.FONT_TYPE));
    if (!found) return;
    const token: Token = {};
    // Without a color of its own, IntelliJ writes it like the rest of the text.
    const own = color(found.FOREGROUND) ?? editor.text;
    if (own) token.color = own;
    const font = Number(found.FONT_TYPE ?? 0);
    token.bold = (font & 1) > 0;
    token.italic = (font & 2) > 0;
    // 1 is a line under the text and 4 a thick one, drawn only when they have a color. Waves and boxes are left out.
    if (color(found.EFFECT_COLOR) && ["1", "4"].includes(found.EFFECT_TYPE)) token.underline = true;
    return token;
  };
  const tokens: Scheme["tokens"] = {};
  for (const kind of [...KINDS, ...EXTRAS]) {
    const token = read(ATTRIBUTES[kind]);
    if (token) tokens[kind] = token;
  }
  // A part looks as the whole does unless it says so.
  const lined = (own: Scheme["tokens"], rest: Scheme["tokens"]) => {
    for (const kind of EXTRAS) {
      for (let at: Kind | Extra | undefined = kind; at && own[kind] && !own[kind].underline; at = PART_OF[at]) if ((own[at]?.underline ?? rest[at]?.underline)) own[kind].underline = false;
    }
  };
  lined(tokens, {});
  const languages: NonNullable<Scheme["languages"]> = {};
  for (const [language, kinds] of Object.entries(LANGUAGE)) {
    for (const [kind, names] of Object.entries(kinds)) {
      const token = read(names);
      if (token && JSON.stringify(token) !== JSON.stringify(tokens[kind as Kind])) (languages[language as Language] ??= {})[kind as Kind] = token;
    }
  }
  for (const own of Object.values(languages)) lined(own, tokens);
  if (!Object.keys(tokens).length && !Object.keys(editor).length) throw new Error("This scheme has no colors that Brisa uses.");

  // Colors left out come from a base as dark or as light as this one.
  const parent = PARENTS[scheme.parent_scheme?.toLowerCase() ?? ""];
  const base = editor.background
    ? luminance(editor.background) > 0.3 ? "light" : parent === "dark" ? "dark" : "darcula"
    : parent ?? "darcula";
  return { name: scheme.name?.replace(/^_@user_/, "").trim() || "Imported", base, editor, tokens, ...(Object.keys(languages).length ? { languages } : {}) };
}
