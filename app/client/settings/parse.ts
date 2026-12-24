/** Reading, checking and editing the JSONC of a settings file. No UI and no disk here. */
import { applyEdits, modify, parseTree, printParseErrorCode, type Node, type ParseError } from "jsonc-parser";
import { isActionId, keyProblem } from "../keymap/bindings";
import { entriesOf, isVersion, plain, retired, VERSION, versionOf, winner } from "./migrations";
import { isHex, MOST } from "../projectColors";
import { definition, keys, onlyYours, type Key, type Values } from "./schema";

export type Problem = {
  from: number;
  to: number;
  line: number;
  message: string;
  /** Only a name this version does not know. */
  unknown?: boolean;
  /** Not a mistake: from another version of Brisa, and kept. */
  note?: boolean;
};
export type Parsed = {
  /** Only the settings that are present and valid. */
  values: Partial<Values>;
  problems: Problem[];
  /** The version the file says it has; 1 without one. */
  version: number;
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

export const isKey = (name: string): name is Key => (keys as string[]).includes(name);

/** Why `value` cannot be used for `key`, or nothing if it can. */
function reject(key: Key, value: unknown): string | undefined {
  const it = definition(key);
  const got = JSON.stringify(value);
  if (it.type === "boolean") return typeof value === "boolean" ? undefined : `must be true or false, not ${got}`;
  if (it.type === "font") return typeof value === "string" ? undefined : `must be a font name in quotes, not ${got}`;
  if (it.type === "text" || it.type === "field" || it.type === "scheme") return typeof value === "string" ? undefined : `must be text in quotes, not ${got}`;
  if (it.type === "keys") return value && typeof value === "object" && !Array.isArray(value) ? undefined : `must be an object: { "Action": ["Mod-k"] }, not ${got}`;
  if (it.type === "projectColors") return value && typeof value === "object" && !Array.isArray(value) ? undefined : `must be an object: { "my-project": ["#3574f0"] }, not ${got}`;
  if (it.type === "choice") {
    if (typeof value === "string" && Object.hasOwn(it.options, value)) return;
    return `must be one of ${Object.keys(it.options).map((o) => `"${o}"`).join(", ")}, not ${got}`;
  }
  if (typeof value === "number" && value >= it.min && value <= it.max) return;
  return `must be a number from ${it.min} to ${it.max}, not ${got}`;
}

/** Whether one letter more, less or different, at most twice, makes `a` into `b`. */
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length] <= 2;
}

const letters = (name: string) => name.toLowerCase().replace(/[^a-z]/g, "");

function suggestion(name: string) {
  const wanted = letters(name);
  return keys.find((key) => letters(key) === wanted || letters(key.split(".")[1]) === wanted) ??
    keys.find((key) => near(letters(key), wanted));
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
    if (!isActionId(name.value) && !ofPlugin(name.value)) {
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

/** The projects with valid colors; each mistake is reported where it is. */
function projectColors(node: Node, report: (from: number, length: number, message: string) => void) {
  const out: [string, string[]][] = [];
  for (const entry of node.children ?? []) {
    const [name, value] = entry.children ?? [];
    if (!value) continue;
    const colors = plain(value);
    if (Array.isArray(colors) && colors.length > 0 && colors.length <= MOST && colors.every(isHex)) out.push([name.value, colors]);
    else report(value.offset, value.length, `The colors of "${name.value}" must be a list of 1 to ${MOST} like ["#3574f0"]. They are ignored.`);
  }
  // Not by assignment: a folder can be called __proto__.
  return Object.fromEntries(out);
}

let ofPlugin: (name: string) => boolean = () => false;
/** Settings that plugins add are no mistakes. */
export const knowPlugins = (known: typeof ofPlugin) => void (ofPlugin = known);

/** `section` names the object that holds the settings: `settings` in brisa.json, none in settings.json. */
export function parse(text: string, section?: string): Parsed {
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { allowTrailingComma: true });
  const problems: Problem[] = [];
  const values: Record<string, unknown> = {};
  const report = (from: number, length: number, message: string, more?: Partial<Problem>) =>
    problems.push({ from, to: from + length, line: lineAt(text, from), message, ...more });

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
  const entries = entriesOf(object);
  const version = versionOf(entries);
  // A newer Brisa may take values that this one does not.
  const newer = version > VERSION;
  const refuse = (from: number, length: number, message: string) =>
    newer
      ? report(from, length, `${message} It is kept for the newer Brisa that wrote this file.`, { note: true })
      : report(from, length, message);

  if (object && object.type !== "object") {
    report(object.offset, object.length, `${section ? `"${section}"` : "The file"} must be an object: { ... }`);
  }
  for (const { name: written, key, value: node } of entries) {
    if (written === "$schema") continue;
    // Moved out of the file on the next start.
    if (!section && written.startsWith("views.")) continue;
    if (written === "version") {
      if (!isVersion(node.value)) report(node.offset, node.length, "version must be a whole number from 1. Brisa writes it.");
      continue;
    }
    const old = retired(written);
    if (old && !old.to) {
      report(key.offset, key.length, `"${written}" is no longer a setting. It is ignored.`, { note: true });
      continue;
    }
    const name = old?.to ?? written;
    if (!isKey(name)) {
      if (ofPlugin(name)) continue;
      const close = suggestion(name);
      if (close && !newer) report(key.offset, key.length, `Unknown setting "${name}". Did you mean "${close}"?`, { unknown: true });
      else {
        report(key.offset, key.length, `This Brisa does not know "${name}". It is kept, since another version may use it.`,
          { unknown: true, note: true });
      }
      continue;
    }
    if (section && onlyYours(name)) {
      report(key.offset, key.length, `${name} can only be set in your own settings. It is ignored.`);
      continue;
    }
    const rivals = entries.filter((it) => it.name === name || retired(it.name)?.to === name);
    if (rivals[winner(rivals.map((it) => it.name), version)].key !== key) continue;
    if (old) report(key.offset, key.length, `"${written}" is now "${name}". The old name still works.`, { note: true });
    const value = old ? old.value(plain(node)) : valueOf(node);
    if (value === undefined) continue;
    const why = reject(name, value);
    if (why) refuse(node.offset, node.length, `${name} ${why}. It is ignored.`);
    else if (definition(name).type === "keys") values[name] = keyOverrides(node, refuse);
    else if (definition(name).type === "projectColors") values[name] = projectColors(node, refuse);
    else values[name] = value;
  }
  return { values: values as Partial<Values>, problems, version, broken };
}

/** Sets or removes (`undefined`) one setting, or one entry of it, keeping comments and the other lines. */
export function edit(text: string, key: Key | "version" | `views.${string}` | [Key, string], value: unknown) {
  const formattingOptions = { insertSpaces: true, tabSize: 2, eol: text.includes("\r\n") ? "\r\n" : "\n" };
  const source = text.trim() ? text : "{}\n";
  return applyEdits(source, modify(source, [key].flat(), value, { formattingOptions }));
}
