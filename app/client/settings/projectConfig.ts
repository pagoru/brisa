/** Reading and editing the `toolchain` and `prettier` sections of a project's brisa.json. No UI, no disk. */
import { applyEdits, modify, parse, parseTree, type ParseError } from "jsonc-parser";
import type { Definition } from "./schema";

export const TOOLS = [
  { key: "deno", label: "Deno", hint: "2.9.6" },
  { key: "node", label: "Node", hint: "22.11.0" },
  { key: "typescript", label: "TypeScript", hint: "5.9.3" },
  { key: "prettier", label: "Prettier", hint: "3.6.2" },
] as const;
export type ToolKey = (typeof TOOLS)[number]["key"];

const choose = (label: string, options: Record<string, string>, description: string): Definition =>
  ({ type: "choice", label, default: Object.keys(options)[0], options, description });
const toggle = (label: string, value: boolean, description: string): Definition =>
  ({ type: "boolean", label, default: value, description });
const count = (label: string, value: number, min: number, max: number, description: string): Definition =>
  ({ type: "number", label, default: value, min, max, step: 1, description });

/** Prettier options with Prettier's own defaults first. */
export const PRETTIER = {
  printWidth: count("Print width", 80, 20, 200, "Line length Prettier wraps at."),
  tabWidth: count("Tab width", 2, 1, 8, "Spaces per indentation level."),
  useTabs: toggle("Indent with tabs", false, "Indent with tabs instead of spaces."),
  semi: toggle("Semicolons", true, "Print a semicolon at the end of statements."),
  singleQuote: toggle("Single quotes", false, "Use 'single' instead of \"double\" quotes."),
  quoteProps: choose("Quote properties", { "as-needed": "As needed", consistent: "Consistent", preserve: "Preserve" },
    "When to quote object property names."),
  trailingComma: choose("Trailing commas", { all: "All", es5: "ES5", none: "None" },
    "Where to print a comma after the last item."),
  bracketSpacing: toggle("Bracket spacing", true, "Print spaces inside object braces: { a }."),
  arrowParens: choose("Arrow parentheses", { always: "Always", avoid: "Avoid" }, "Parentheses around a single arrow parameter."),
  proseWrap: choose("Prose wrap", { preserve: "Preserve", always: "Always", never: "Never" }, "How to wrap Markdown text."),
  endOfLine: choose("Line endings", { lf: "LF", crlf: "CRLF", cr: "CR", auto: "Keep existing" }, "Which line ending to print."),
} satisfies Record<string, Definition>;
export type PrettierKey = keyof typeof PRETTIER;

export type Config = {
  toolchain: Partial<Record<ToolKey, string>>;
  prettier: Partial<Record<PrettierKey, string | number | boolean>>;
  /** `detect`: read listening ports and render pages in the Web Preview. On unless false. */
  preview: { detect: boolean };
  /** The text is not valid JSON, so nothing may be written. */
  broken: boolean;
};

/** An exact version such as `2.9.6` or `23.0.0-rc.1`, as the toolchain requires. */
export const isVersion = (text: string) => /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(text);

const fits = (key: PrettierKey, value: unknown) => {
  const it = PRETTIER[key];
  if (it.type === "boolean") return typeof value === "boolean";
  if (it.type === "number") return Number.isInteger(value) && (value as number) >= it.min && (value as number) <= it.max;
  return typeof value === "string" && it.type === "choice" && Object.hasOwn(it.options, value);
};

export function read(text: string): Config {
  const errors: ParseError[] = [];
  const json = text.trim() ? parse(text, errors, { allowTrailingComma: true }) : {};
  const config: Config = { toolchain: {}, prettier: {}, preview: { detect: true }, broken: errors.length > 0 || typeof json !== "object" || json === null };
  if (config.broken) return config;
  if (json.preview?.detect === false) config.preview.detect = false;
  for (const { key } of TOOLS) {
    const value = json.toolchain?.[key];
    if (typeof value === "string") config.toolchain[key] = value;
  }
  for (const key of Object.keys(PRETTIER) as PrettierKey[]) {
    const value = json.prettier?.[key];
    if (fits(key, value)) config.prettier[key] = value;
  }
  return config;
}

/** Adds a section that is not there yet at the end of the root object, in the file's own layout. */
function addSection(source: string, section: string, key: string, value: unknown, indent: string, eol: string) {
  const body = `{${eol}${indent}${indent}${JSON.stringify(key)}: ${JSON.stringify(value)}${eol}${indent}}`;
  const property = `${indent}${JSON.stringify(section)}: ${body}`;
  const root = parseTree(source, [], { allowTrailingComma: true });
  const last = root?.children?.at(-1);
  if (root?.type !== "object") return undefined;
  if (!last) return `{${eol}${property}${eol}}${eol}`;
  const end = last.offset + last.length;
  const comma = /^[ \t]*,/.exec(source.slice(end));
  const [at, text] = comma ? [end + comma[0].length, `${eol}${property},`] : [end, `,${eol}${property}`];
  return source.slice(0, at) + text + source.slice(at);
}

/** Sets or removes (`undefined`) one value, keeping comments, other keys and the file's layout. */
export function edit(text: string, path: [section: "toolchain" | "prettier" | "preview" | "mysql", key: string], value: unknown) {
  const source = text.trim() ? text : "{}\n";
  const indent = /^\n?([ \t]+)"/m.exec(source)?.[1] ?? "  ";
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const exists = (parse(source, [], { allowTrailingComma: true }) ?? {})[path[0]];
  if (value !== undefined && (typeof exists !== "object" || exists === null)) {
    // A new section, or a wrong value in its place.
    const added = exists === undefined ? addSection(source, path[0], path[1], value, indent, eol) : undefined;
    if (added) return added;
  }
  let next = applyEdits(source, modify(source, path, value, {
    formattingOptions: { insertSpaces: !indent.includes("\t"), tabSize: indent.includes("\t") ? 1 : indent.length, eol },
  }));
  // Do not leave an empty section behind.
  const left = parse(next, [], { allowTrailingComma: true })?.[path[0]];
  if (value === undefined && left && Object.keys(left).length === 0) {
    next = applyEdits(next, modify(next, [path[0]], undefined, {}));
  }
  return next;
}
