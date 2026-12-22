/**
 * Color schemes of the code: what a scheme file holds, reading one with its mistakes, and the CSS a
 * scheme becomes. No UI and no disk here. The format is documented in docs/color-schemes.md.
 */
import { parseTree, printParseErrorCode, type Node, type ParseError } from "jsonc-parser";
import { LANGUAGES, type Language } from "../editor/syntax";
import { bundled } from "./bundled";

/** Kinds of token a scheme colors. Each is `--syn-<name>` in tokens.css and a class in the editor (syntax.ts). */
export const KINDS = [
  "keyword", "string", "number", "comment", "doc", "function", "property", "type", "typeParameter", "tag",
  "attribute", "value", "punctuation", "global", "meta", "special", "link", "heading",
] as const;
export type Kind = (typeof KINDS)[number];

/**
 * Finer kinds. One that a scheme leaves out looks as the kind it is part of, or as it does with no scheme,
 * so none of them needs a color. A name has the classes of all it is, and the last rule wins: each goes after
 * the ones it is part of.
 */
export const EXTRAS = [
  "className", "variable", "parameter", "call", "escape", "regexp", "operator", "bracket", "docTag",
  "namespace", "abstractClass", "interface", "trait", "enum", "typeAlias", "primitive", "lifetime",
  "method", "staticMethod", "staticField", "enumMember", "constant", "reassignedVariable", "reassignedParameter",
] as const;
export type Extra = (typeof EXTRAS)[number];
/** What each of them is part of. */
export const PART_OF: Partial<Record<Kind | Extra, Kind | Extra>> = {
  namespace: "className", abstractClass: "className", interface: "className", trait: "interface", enum: "className", typeAlias: "className",
  primitive: "keyword", lifetime: "typeParameter", call: "function", method: "function", staticMethod: "method",
  staticField: "property", enumMember: "staticField", reassignedVariable: "variable", reassignedParameter: "parameter",
};
/** Those that only make sense once names are colored by what they are. */
const NAMES: Extra[] = EXTRAS.filter((kind) => !["escape", "regexp", "operator", "bracket", "docTag"].includes(kind));
const ALL = [...KINDS, ...EXTRAS];

export const PLACES = [
  "background", "text", "selection", "cursor", "activeLine", "lineNumbers", "searchMatch", "bracket", "bracketText",
] as const;
export type Place = (typeof PLACES)[number];

export type Token = { color?: string; bold?: boolean; italic?: boolean; underline?: boolean };
type Tokens = Partial<Record<Kind | Extra, Token>>;
/** A scheme as written: only what it changes over `base`. */
export type Scheme = {
  name: string;
  base?: string;
  editor: Partial<Record<Place, string>>;
  tokens: Tokens;
  /** What a language changes over `tokens`. */
  languages?: Partial<Record<Language, Tokens>>;
};
/** A scheme with everything its bases give it. */
export type Whole = {
  name: string;
  editor: Record<Place, string>;
  tokens: Record<Kind, Token & { color: string }> & Partial<Record<Extra, Token>>;
  languages: Partial<Record<Language, Tokens>>;
};

export type Problem = { from: number; to: number; line: number; message: string };
/** A file of `schemes/`. Its id is the file's name without `.json`. */
export type SchemeFile = { id: string; scheme: Scheme; problems: Problem[] };

/** The value of `editor.colorScheme` that follows `appearance.theme`. */
export const THEME = "theme";
const FALLBACK = "darcula";

/** The shape also keeps anything that is not a color out of the page's CSS. */
const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
export const isColor = (value: unknown): value is string => typeof value === "string" && COLOR.test(value);

const dash = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

type Rgb = [number, number, number];
export function rgb(color: string): Rgb {
  const hex = color.length === 4 ? color.replace(/[0-9a-f]/gi, "$&$&") : color;
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}
const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");

/** WCAG's relative luminance, 0 to 1. */
export function luminance(color: string) {
  const [r, g, b] = rgb(color).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const isDark = (scheme: Whole) => luminance(scheme.editor.background) < 0.3;

/**
 * The most transparent color that looks like `color` over `background`. The active line is painted over
 * the selection, so a solid one would hide what is selected on it.
 */
export function overlay(color: string, background: string) {
  if (color.length === 9) return color;
  const [to, from] = [rgb(color), rgb(background)];
  const alpha = Math.max(...to.map((t, i) => (t > from[i] ? (t - from[i]) / (255 - from[i]) : t < from[i] ? (from[i] - t) / from[i] : 0)));
  // Two digits of alpha: rounded up, so that no channel would have to leave 0 to 255.
  const a = Math.ceil(alpha * 255) / 255;
  if (a === 0) return "#00000000";
  return `#${to.map((t, i) => hex(Math.min(255, Math.max(0, (t - from[i]) / a + from[i])))).join("")}${hex(a * 255)}`;
}

/** Reads a scheme file. Each mistake is reported and the rest still counts. */
export function parseScheme(text: string, id: string): SchemeFile {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true });
  const problems: Problem[] = [];
  const report = ({ offset, length }: { offset: number; length: number }, message: string) =>
    problems.push({ from: offset, to: offset + length, line: text.slice(0, offset).split("\n").length, message });
  const scheme: Scheme = { name: id, editor: {}, tokens: {} };
  const done = () => ({ id, scheme, problems });

  if (errors.length) report(errors[0], `This is not valid JSON (${printParseErrorCode(errors[0].error)}). What can be read is used.`);
  if (id === THEME || id in bundled) report({ offset: 0, length: 1 }, `"${id}" is the name of a scheme of Brisa. Rename the file to use it.`);
  if (tree?.type !== "object") {
    if (!errors.length) report(tree ?? { offset: 0, length: 1 }, "The file must be an object: { ... }");
    return done();
  }

  const entries = (node: Node) =>
    (node.children ?? []).flatMap(({ children }) => (children?.[1] ? [{ name: children[0], node: children[1] }] : []));
  const color = (node: Node, of: string) => {
    if (isColor(node.value)) return node.value as string;
    report(node, `${of} must be a color like "#a9b7c6". It is ignored.`);
  };
  const known = <T extends string>(names: readonly T[], name: Node, what: string): name is Node & { value: T } => {
    if (names.includes(name.value)) return true;
    report(name, `Unknown ${what} "${name.value}". Known: ${names.join(", ")}.`);
    return false;
  };

  function token(node: Node, kind: string): Token {
    if (node.type !== "object") {
      const found = color(node, kind);
      return found ? { color: found } : {};
    }
    const out: Token = {};
    for (const { name, node: value } of entries(node)) {
      if (!known(["color", "bold", "italic", "underline"], name, "option")) continue;
      if (name.value === "color") out.color = color(value, kind) ?? out.color;
      else if (typeof value.value === "boolean") out[name.value as "bold" | "italic" | "underline"] = value.value;
      else report(value, `${name.value} must be true or false. It is ignored.`);
    }
    return out;
  }

  function tokens(node: Node): Tokens {
    const out: Tokens = {};
    for (const it of entries(node)) if (known(ALL, it.name, "kind of token")) out[it.name.value as Kind] = token(it.node, it.name.value);
    return out;
  }

  for (const { name, node } of entries(tree)) {
    if (name.value === "$schema") continue;
    if (!known(["name", "base", "editor", "tokens", "languages"], name, "entry")) continue;
    if (name.value === "name" || name.value === "base") {
      if (typeof node.value === "string" && node.value.trim()) scheme[name.value as "name" | "base"] = node.value.trim();
      else report(node, `${name.value} must be text in quotes. It is ignored.`);
    } else if (node.type !== "object") {
      report(node, `${name.value} must be an object: { ... }. It is ignored.`);
    } else if (name.value === "editor") {
      for (const it of entries(node)) {
        const found = known(PLACES, it.name, "part of the editor") && color(it.node, it.name.value);
        if (found) scheme.editor[it.name.value as Place] = found;
      }
    } else if (name.value === "tokens") {
      scheme.tokens = tokens(node);
    } else {
      for (const it of entries(node)) {
        if (!known(LANGUAGES, it.name, "language")) continue;
        if (it.node.type === "object") (scheme.languages ??= {})[it.name.value as Language] = tokens(it.node);
        else report(it.node, `${it.name.value} must be an object: { ... }. It is ignored.`);
      }
    }
  }
  return done();
}

/** Every scheme there is by id; Brisa's win over a file with the same name, which `parseScheme` reports. */
export const all = (files: SchemeFile[]): Record<string, Scheme> =>
  ({ ...Object.fromEntries(files.map((it) => [it.id, it.scheme])), ...bundled });

/** Reports bases that do not exist or that lead back to the same file. Needs all files, so it is apart from `parseScheme`. */
export function baseProblem(id: string, schemes: Record<string, Scheme>): string | undefined {
  const seen = [id];
  for (let base = schemes[id]?.base; base; base = schemes[base].base) {
    if (!Object.hasOwn(schemes, base)) return `There is no scheme "${base}" to use as base. Darcula is used.`;
    if (seen.includes(base)) return `The bases go around in a circle: ${[...seen, base].join(" → ")}.`;
    seen.push(base);
  }
}

/** The scheme over its bases, the last of which is one of Brisa's themes and so has every color. */
export function resolve(id: string, schemes: Record<string, Scheme>): Whole | undefined {
  if (!Object.hasOwn(schemes, id)) return;
  const chain: Scheme[] = [];
  const seen = new Set<string>();
  for (let at: string | undefined = id; at && Object.hasOwn(schemes, at) && !seen.has(at); at = schemes[at].base) {
    seen.add(at);
    chain.unshift(schemes[at]);
  }
  if (!seen.has("darcula") && !seen.has("dark") && !seen.has("light")) chain.unshift(bundled[FALLBACK]);
  const out = { name: schemes[id].name, editor: {}, tokens: {}, languages: {} } as Whole;
  const over = (into: Tokens, tokens: Tokens) => {
    for (const kind of ALL) if (tokens[kind]) into[kind] = { ...into[kind], ...tokens[kind] };
  };
  for (const { editor, tokens, languages } of chain) {
    Object.assign(out.editor, editor);
    over(out.tokens, tokens);
    for (const language of LANGUAGES) if (languages?.[language]) over(out.languages[language] ??= {}, languages[language]);
  }
  return out;
}

/** How each kind looks with no scheme: these are in syntax.ts, the rest is plain. */
const USUAL: Partial<Record<Kind, Token>> = { doc: { italic: true }, heading: { bold: true } };

/** Where regular expressions take their colors from, as the themes do. */
const REGEX: Record<string, Kind> = {
  text: "number", group: "tag", class: "value", quantifier: "property",
  anchor: "keyword", escape: "special", alternation: "function", flag: "meta",
};

/** What shows code: these take the scheme, the rest of the window keeps the theme. */
export const SURFACES = [
  ".cm-editor", ".editor-popups", ".diff-body", ".markdown-body pre", ".find-files .results", ".code-sample",
];

/** The variables of tokens.css, inside the code, with the scheme's colors. */
export function variables(scheme: Whole): Record<string, string> {
  const { editor, tokens } = scheme;
  const { background: bg, text } = editor;
  const mix = (percent: number) => `color-mix(in srgb, ${text} ${percent}%, ${bg})`;
  return {
    "color-scheme": isDark(scheme) ? "dark" : "light",
    "--island": bg,
    "--window": bg,
    "--editor-text": text,
    "--editor-line": editor.activeLine.length === 9 ? mix(6) : editor.activeLine,
    "--active-line": overlay(editor.activeLine, bg),
    "--editor-gutter": editor.lineNumbers,
    "--caret": editor.cursor,
    "--selection": editor.selection,
    "--match": editor.searchMatch,
    "--brace-match": editor.bracket,
    "--brace-match-text": editor.bracketText,
    // Popups and bars inside the editor, around the same background.
    "--text": text,
    "--text-strong": text,
    "--text-dim": mix(65),
    "--raised": mix(9),
    "--border": mix(18),
    "--hover": `color-mix(in srgb, ${text} 8%, transparent)`,
    "--syn-code-bg": mix(10),
    ...Object.fromEntries(KINDS.map((kind) => [`--syn-${dash(kind)}`, tokens[kind].color])),
    "--syn-global-style": tokens.global.italic ? "italic" : "normal",
    "--syn-global-weight": tokens.global.bold ? "bold" : "normal",
    ...Object.fromEntries(Object.entries(REGEX).map(([part, kind]) => [`--regex-${part}`, tokens[kind].color])),
    ...(tokens.regexp?.color ? { "--regex-text": tokens.regexp.color } : {}),
  };
}

/** Classes of each kind apart from the grammar's `syn-<kind>`: popups, Markdown, and what the type service paints. */
const ALSO: Partial<Record<Kind, string[]>> = {
  keyword: ["hl-keyword", "tok-keyword", "tok-bool", "tok-atom"],
  string: ["hl-string", "tok-string", "tok-string2"],
  number: ["hl-number", "tok-number"],
  comment: ["tok-comment"],
  function: ["hl-function"],
  property: ["hl-property", "tok-propertyName"],
  type: ["hl-type", "tok-typeName"],
  tag: ["hl-parameter"],
  link: ["hl-link"],
  meta: ["tok-meta"],
};
/** Painted over the grammar's, so their rules go last. Static members stay italic. */
const OVER: [string, Kind][] = [
  ["cm-js-keyword", "keyword"], ["cm-js-function", "function"], ["cm-js-typeParameter", "typeParameter"], ["cm-js-meta", "meta"],
  ["cm-js-doc", "doc"], ["cm-ts-keyword", "keyword"], ["cm-ts-function", "function"], ["cm-ts-property", "property"],
  ["cm-ts-typeParameter", "typeParameter"], ["cm-ts-meta", "meta"], ["cm-ts-global", "global"],
];
const OVER_EXTRA: Partial<Record<Extra, string[]>> = {
  docTag: ["cm-js-docTag"],
};
/** Classes of a finer kind on what the type service paints over the grammar. */
const over = (kind: Extra) => OVER_EXTRA[kind] ?? [`cm-ts-${kind}`];
/** What a language server says of names, for schemes that color them by what they are. Without one they look as the grammar says. */
export const ROLE_KINDS = ["keyword", "function", "property", "typeParameter", "meta", "special", "global"] as const satisfies readonly Kind[];

const block = (selector: string, rules: Record<string, string>) =>
  `${selector} {\n${Object.entries(rules).map(([name, value]) => `  ${name}: ${value};`).join("\n")}\n}`;

/**
 * The rules inside `within` for what `own` says of bold, italic and the finer kinds; `tokens` is all there is to know.
 * The grammar's finer kinds get a weak rule for the color, as what the type service paints outweighs the grammar.
 */
function looks(within: string, own: Tokens, tokens: Tokens, names: boolean): string[] {
  const out: string[] = [];
  const look = (kind: Kind | Extra, token = tokens[kind]) => {
    const usual = USUAL[kind as Kind];
    const { bold = usual?.bold ?? false, italic = usual?.italic ?? false, underline } = token ?? {};
    return {
      "font-weight": `${bold ? "bold" : "normal"} !important`,
      "font-style": `${italic ? "italic" : "normal"} !important`,
      ...(underline === undefined ? {} : { "text-decoration": `${underline ? "underline" : "none"} !important` }),
    };
  };
  const reach = (classes: string[]) =>
    classes.flatMap((name) => [`${within} .${name}`, ...(name.startsWith("cm-") ? [`${within} .${name} *`] : [])]).join(",\n");
  const styled = (kind: Kind | Extra) => own[kind]?.bold !== undefined || own[kind]?.italic !== undefined || own[kind]?.underline !== undefined;

  const special = KINDS.filter((kind) => kind !== "global" && styled(kind));
  const extras = EXTRAS.filter((kind) => own[kind]);
  for (const kind of special) out.push(block(reach([`syn-${dash(kind)}`, ...(ALSO[kind] ?? [])]), look(kind)));
  for (const kind of extras) {
    const { color } = own[kind]!;
    if (color) out.push(block(`:where(${within}) span.syn-${dash(kind)}`, { color }));
    if (styled(kind)) out.push(block(reach([`syn-${dash(kind)}`]), look(kind)));
  }
  // Most schemes only change colors, and then the editor's own rules stand.
  if (special.length || extras.some(styled)) for (const [name, kind] of OVER) out.push(block(reach([name]), look(kind)));
  if (own.global?.underline !== undefined) out.push(block(reach(["syn-global", "cm-ts-global"]), { "text-decoration": look("global")["text-decoration"]! }));
  if (names) {
    for (const kind of ROLE_KINDS) if (own[kind]) out.push(block(reach([`cm-role-${kind}`]), { color: `var(--syn-${dash(kind)}) !important`, ...look(kind) }));
  }
  if (names) {
    // A name is not always what the grammar took it for, so these also undo its bold and italic.
    for (const kind of NAMES) {
      if (!own[kind]) continue;
      const from: Token = {};
      for (let at: Kind | Extra | undefined = kind; at; at = PART_OF[at]) {
        for (const style of ["bold", "italic", "underline"] as const) from[style] ??= tokens[at]?.[style];
      }
      const { color } = own[kind];
      out.push(block(reach([`cm-role-${kind}`]), { ...(color ? { color: `${color} !important` } : {}), ...look(kind, from) }));
    }
  }
  for (const kind of extras) {
    const { color } = own[kind]!;
    const rules = { ...(color ? { color: `${color} !important` } : {}), ...(styled(kind) ? look(kind) : {}) };
    if (Object.keys(rules).length) out.push(block(reach(over(kind)), rules));
  }
  return out;
}

/** The style sheet of a scheme. */
export function css(scheme: Whole): string {
  const within = `:is(${SURFACES.join(", ")})`;
  const { tokens, languages } = scheme;
  // What is as usual needs no rule.
  const own: Tokens = Object.fromEntries(ALL.flatMap((kind) => {
    const { color, bold, italic, underline } = tokens[kind] ?? {};
    const usual = USUAL[kind as Kind];
    const changed = (bold ?? usual?.bold ?? false) !== (usual?.bold ?? false) || (italic ?? usual?.italic ?? false) !== (usual?.italic ?? false);
    return tokens[kind] ? [[kind, changed || underline !== undefined || EXTRAS.includes(kind as Extra) ? { color, bold, italic, underline } : { color }]] : [];
  }));
  const names = [tokens, ...Object.values(languages)].some((it) => NAMES.some((kind) => it[kind]));
  const out = [block(within, { ...variables(scheme), color: "var(--text)" }), ...looks(within, own, tokens, names)];

  for (const language of LANGUAGES) {
    const given = languages[language];
    if (!given) continue;
    const inside = `.cm-editor[data-language="${language}"]`;
    const vars = Object.fromEntries(KINDS.flatMap((kind) => (given[kind]?.color ? [[`--syn-${dash(kind)}`, given[kind].color]] : [])));
    if (given.regexp?.color) vars["--regex-text"] = given.regexp.color;
    if (Object.keys(vars).length) out.push(block(inside, vars));
    const whole: Tokens = { ...tokens };
    for (const kind of ALL) if (given[kind]) whole[kind] = { ...tokens[kind], ...given[kind] };
    // The language's rules go after the general ones: without these again, its color for a kind would hide those of its parts.
    const parts: Tokens = { ...given };
    if (names) for (const kind of NAMES) if (whole[kind]) parts[kind] = whole[kind];
    out.push(...looks(inside, parts, whole, names));
  }
  return out.join("\n");
}

/** The text of a new file that starts as a copy of `scheme`, with every color there is to change. */
export function copyText(name: string, base: string, { editor, tokens, languages }: Whole) {
  const token = ({ color, bold, italic, underline }: Token) =>
    (bold === undefined && italic === undefined && underline === undefined ? color : { color, bold, italic, underline });
  const listed = (tokens: Tokens) => Object.fromEntries(ALL.flatMap((kind) => (tokens[kind] ? [[kind, token(tokens[kind])]] : [])));
  const own = LANGUAGES.filter((it) => languages[it]);
  const ordered = {
    name,
    base,
    editor: Object.fromEntries(PLACES.map((place) => [place, editor[place]])),
    tokens: listed(tokens),
    ...(own.length ? { languages: Object.fromEntries(own.map((it) => [it, listed(languages[it]!)])) } : {}),
  };
  return `// A color scheme of Brisa. Saved changes apply at once. What you delete comes from the base.\n${JSON.stringify(ordered, null, 2)}\n`;
}

/** A file name, without `.json`, that the core accepts and that is free. */
export function freeId(name: string, taken: string[]) {
  const plain = name.normalize("NFC").replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").replace(/^[ -]+/, "").slice(0, 60).trim() || "Scheme";
  const used = new Set([THEME, ...Object.keys(bundled), ...taken].map((it) => it.toLowerCase()));
  for (let n = 1; ; n++) {
    const id = n === 1 ? plain : `${plain} ${n}`;
    if (!used.has(id.toLowerCase())) return id;
  }
}
