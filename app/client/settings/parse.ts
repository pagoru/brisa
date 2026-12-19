/** Reading, checking and editing the JSONC of a settings file. No UI and no disk here. */
import { applyEdits, modify, parseTree, printParseErrorCode, type Node, type ParseError } from "jsonc-parser";
import { isActionId, keyProblem } from "../keymap/bindings";
import { definition, keys, onlyYours, type Key, type Values } from "./schema";

export type Problem = {
  from: number;
  to: number;
  line: number;
  message: string;
  /** Only a name this version does not know. */
  unknown?: boolean;
};
export type Parsed = {
  /** Only the settings that are present and valid. */
  values: Partial<Values>;
  problems: Problem[];
  /** The text is not valid JSON, so `values` may be incomplete. */
  broken: boolean;
};

const SYNTAX: Record<string, string> = {
  InvalidSymbol: "Unexpected text. Strings need double quotes",
  InvalidNumberFormat: "Invalid number",
  PropertyNameExpected: "Expected a setting name in double quotes",
  ValueExpected: "Expected a value",
  ColonExpected: "Expected a colon after the name",
  CommaExpected: "Expected a comma between settings",
  CloseBraceExpected: "Missing a closing }",
  CloseBracketExpected: "Missing a closing ]",
  EndOfFileExpected: "Unexpected text after the closing }",
  UnexpectedEndOfComment: "Unclosed comment",
  UnexpectedEndOfString: "Unclosed string",
};

const lineAt = (text: string, offset: number) => text.slice(0, offset).split("\n").length;

const isKey = (name: string): name is Key => (keys as string[]).includes(name);

/** Why `value` cannot be used for `key`, or nothing if it can. */
function reject(key: Key, value: unknown): string | undefined {
  const it = definition(key);
  const got = JSON.stringify(value);
  if (it.type === "boolean") return typeof value === "boolean" ? undefined : `must be true or false, not ${got}`;
  if (it.type === "font") return typeof value === "string" ? undefined : `must be a font name in quotes, not ${got}`;
  if (it.type === "text" || it.type === "field" || it.type === "scheme" || it.type === "button") return typeof value === "string" ? undefined : `must be text in quotes, not ${got}`;
  if (it.type === "keys") return value && typeof value === "object" && !Array.isArray(value) ? undefined : `must be an object: { "Action": ["Mod-k"] }, not ${got}`;
  if (it.type === "choice") {
    if (typeof value === "string" && Object.hasOwn(it.options, value)) return;
    return `must be one of ${Object.keys(it.options).map((o) => `"${o}"`).join(", ")}, not ${got}`;
  }
  if (typeof value === "number" && value >= it.min && value <= it.max) return;
  return `must be a number from ${it.min} to ${it.max}, not ${got}`;
}

const letters = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "");

function suggestion(name: string) {
  const wanted = letters(name);
  const close = keys.find((key) => letters(key) === wanted || letters(key.split(".")[1]) === wanted);
  return close ? ` Did you mean "${close}"?` : "";
}

const valueOf = (node: Node): unknown =>
  node.type === "object" ? {} : node.type === "array" ? [] : node.value;

/** A `views.<id>` entry, where an earlier Brisa kept views. */
export const isView = (value: unknown): boolean => {
  const view = value as { name?: unknown; grid?: { root?: unknown } } | null;
  return typeof view?.name === "string" && typeof view.grid?.root === "object";
};

/** The valid entries of a keymap overrides object; each mistake is reported where it is. */
function keyOverrides(node: Node, report: (from: number, length: number, message: string) => void) {
  const out: Record<string, string[]> = {};
  for (const entry of node.children ?? []) {
    const [name, value] = entry.children ?? [];
    if (!value) continue;
    if (!isActionId(name.value)) {
      report(name.offset, name.length, `Unknown action "${name.value}". Names are IntelliJ action ids, listed in the Shortcuts doc.`);
      continue;
    }
    const list = value.type === "string" ? [value] : value.type === "array" ? value.children ?? [] : undefined;
    if (!list || list.some((k) => k.type !== "string")) {
      report(value.offset, value.length, `${name.value} must be a key in quotes or a list of them, like ["Mod-k"]. It is ignored.`);
      continue;
    }
    const good: string[] = [];
    for (const k of list) {
      const problem = keyProblem(k.value);
      if (problem) report(k.offset, k.length, `${problem}. It is ignored.`);
      else good.push(k.value);
    }
    // A list of only mistakes keeps the keymap's keys; an empty list unbinds.
    if (list.length && !good.length) continue;
    out[name.value] = good;
  }
  return out;
}

/** `section` names the object that holds the settings: `settings` in brisa.json, none in settings.json. */
export function parse(text: string, section?: string): Parsed {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true });
  const problems: Problem[] = [];
  const values: Record<string, unknown> = {};
  const report = (from: number, length: number, message: string) =>
    problems.push({ from, to: from + length, line: lineAt(text, from), message });

  // An empty file is an empty set of settings, not a mistake.
  const broken = errors.length > 0 && text.trim() !== "";
  if (broken) {
    const first = errors[0];
    const code = printParseErrorCode(first.error);
    report(first.offset, first.length, SYNTAX[code] ?? code);
  }

  let object = tree;
  if (object && section) {
    object = object.children?.find((p) => p.children?.[0].value === section)?.children?.[1];
  }
  if (object && object.type !== "object") {
    report(object.offset, object.length, `${section ? `"${section}"` : "The file"} must be an object: { ... }`);
  } else {
    for (const property of object?.children ?? []) {
      const [name, node] = property.children ?? [];
      if (!node || name.value === "$schema") continue;
      // Moved out of the file on the next start.
      if (!section && name.value.startsWith("views.")) continue;
      if (!isKey(name.value)) {
        report(name.offset, name.length, `Unknown setting "${name.value}".${suggestion(name.value)}`);
        problems[problems.length - 1].unknown = true;
        continue;
      }
      if (section && onlyYours(name.value)) {
        report(name.offset, name.length, `${name.value} can only be set in your own settings. It is ignored.`);
        continue;
      }
      const value = valueOf(node);
      const why = reject(name.value, value);
      if (why) report(node.offset, node.length, `${name.value} ${why}. It is ignored.`);
      else if (definition(name.value).type === "keys") values[name.value] = keyOverrides(node, report);
      else values[name.value] = value;
    }
  }
  return { values: values as Partial<Values>, problems, broken };
}

/** Sets or removes (`undefined`) one setting, or one entry of it, keeping comments and the other lines. */
export function edit(text: string, key: Key | `views.${string}` | [Key, string], value: unknown) {
  const formattingOptions = { insertSpaces: true, tabSize: 2, eol: text.includes("\r\n") ? "\r\n" : "\n" };
  const source = text.trim() ? text : "{}\n";
  return applyEdits(source, modify(source, [key].flat(), value, { formattingOptions }));
}
