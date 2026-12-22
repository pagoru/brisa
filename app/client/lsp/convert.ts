/** Between the Language Server Protocol and Brisa: places, problems, popups and renames. Pure. */
import type { Edit, Plan, Spot } from "../../core/types/usages.ts";
import type { Problem } from "../problems/store.ts";

/** Line and character from 0, in UTF-16 units as JavaScript counts them. */
export type At = { line: number; character: number };
export type Range = { start: At; end: At };
export type Place = { uri: string; range: Range };
export type LspDiagnostic = { range: Range; severity?: number; message: string; source?: string; code?: unknown };
export type TextEdit = { range: Range; newText: string };
export type WorkspaceEdit = {
  changes?: Record<string, TextEdit[]>;
  documentChanges?: ({ textDocument: { uri: string }; edits: TextEdit[] } | { kind: string })[];
};

export const toUri = (path: string) => {
  const parts = path.replace(/\\/g, "/").split("/").map(encodeURIComponent).join("/");
  // `C:/x` needs a slash before the drive.
  return `file://${parts.startsWith("/") ? "" : "/"}${parts}`;
};

export const toPath = (uri: string) => {
  const path = decodeURIComponent(uri.replace(/^file:\/\//, ""));
  return /^\/[A-Za-z]:/.test(path) ? path.slice(1) : path;
};

/** The part of CodeMirror's `Text` used here. */
type Doc = { lines: number; length: number; line(n: number): { from: number; to: number }; lineAt(offset: number): { number: number; from: number } };

export const toAt = (doc: Doc, offset: number): At => {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
};

/** An answer may be about an older text, so places past its end are brought back inside. */
export const toOffset = (doc: Doc, at: At) => {
  if (at.line >= doc.lines) return doc.length;
  const line = doc.line(at.line + 1);
  return Math.min(line.from + at.character, line.to);
};

const oneLine = ({ start, end }: Range) => (start.line === end.line ? end.character - start.character : 0);

/** Where to go in the editor: line from 1, column from 0. */
export const toLocation = ({ uri, range }: Place) => ({
  path: toPath(uri),
  line: range.start.line + 1,
  column: range.start.character,
  length: oneLine(range),
});

export const covers = (range: Range, at: At) =>
  (at.line > range.start.line || (at.line === range.start.line && at.character >= range.start.character)) &&
  (at.line < range.end.line || (at.line === range.end.line && at.character <= range.end.character));

/** Errors and warnings. Notes and hints are left out, as for the other languages. */
export function toProblems(found: LspDiagnostic[], doc?: Doc): Problem[] {
  return found.filter((d) => (d.severity ?? 1) <= 2).map(({ range, severity, message }) => {
    const from = doc ? toOffset(doc, range.start) : 0;
    return {
      from,
      to: doc ? toOffset(doc, range.end) : oneLine(range),
      line: range.start.line + 1,
      column: range.start.character,
      error: (severity ?? 1) === 1,
      message,
    };
  });
}

const BREAK = /\r\n|\r|\n/;

/** Where an offset of a text is, whatever its line endings. */
export function placeOf(text: string, offset: number): At {
  const lines = text.slice(0, offset).split(BREAK);
  return { line: lines.length - 1, character: lines.at(-1)!.length };
}

/** The text after the edits, which are all about the text before them. Keeps its line endings and a line break at its end. */
export function applyTextEdits(text: string, edits: TextEdit[]) {
  const lines: { from: number; to: number }[] = [];
  let from = 0;
  for (const end of text.matchAll(/\r\n|\r|\n/g)) {
    lines.push({ from, to: end.index });
    from = end.index + end[0].length;
  }
  lines.push({ from, to: text.length });
  const offset = ({ line, character }: At) => (lines[line] ? Math.min(lines[line].from + character, lines[line].to) : text.length);
  const lineBreak = text.includes("\r\n") ? "\r\n" : "\n";
  let after = "";
  let done = 0;
  const places = edits.map(({ range, newText }) => ({ from: offset(range.start), to: offset(range.end), newText }));
  // Edits at the same place keep their order.
  for (const { from, to, newText } of places.sort((a, b) => a.from - b.from)) {
    if (from < done) throw new Error("The language server changed the same place twice. Nothing was formatted.");
    after += text.slice(done, from) + newText.replace(/\r\n|\r|\n/g, lineBreak);
    done = to;
  }
  after += text.slice(done);
  return /[\r\n]$/.test(text) && after && !/[\r\n]$/.test(after) ? after + lineBreak : after;
}

type Markup = string | { value: string; language?: string };

/** The code blocks a hover starts with are the signature; the rest is documentation. */
export function toHover(contents: Markup | Markup[]) {
  const text = (Array.isArray(contents) ? contents : [contents])
    .map((c) => (typeof c === "string" ? c : c.language ? `\`\`\`${c.language}\n${c.value}\n\`\`\`` : c.value))
    .join("\n\n");
  const code: string[] = [];
  let rest = text.trim();
  for (let block; (block = /^```[^\n]*\n([\s\S]*?)\n?```\s*/.exec(rest)); rest = rest.slice(block[0].length)) code.push(block[1]);
  return { code: code.join("\n"), docs: rest.replace(/^-{3,}\s*/, "").replace(/\n-{3,}\n/g, "\n\n").trim() };
}

/** Completion kinds by the protocol's number, as the completion popup names them. */
const KINDS: Record<number, string> = {
  2: "method", 3: "function", 4: "function", 5: "property", 6: "var", 7: "class", 8: "interface", 9: "module",
  10: "property", 13: "enum", 14: "keyword", 20: "enum member", 21: "const", 22: "class", 25: "type parameter",
};

export type LspCompletion = {
  label: string;
  kind?: number;
  detail?: string;
  labelDetails?: { detail?: string; description?: string };
  documentation?: Markup;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  textEdit?: { newText: string; range?: Range; insert?: Range };
};

export function toCompletions(items: LspCompletion[]) {
  const key = (i: LspCompletion) => i.sortText ?? i.label;
  return [...items].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)).map((item) => ({
    // What is typed is compared with this; `shown` is what the row says.
    label: item.filterText ?? item.label,
    shown: item.label,
    kind: KINDS[item.kind ?? 0] ?? "",
    insert: item.textEdit?.newText ?? item.insertText ?? item.label,
    start: (item.textEdit?.range ?? item.textEdit?.insert)?.start,
    returns: item.detail ?? item.labelDetails?.description ?? "",
    docs: item.documentation === undefined ? "" : typeof item.documentation === "string" ? item.documentation : item.documentation.value,
  }));
}

/** Asked as the new name, to see in the answer what stands around it at each place. */
export const PLACEHOLDER = "brisa_new_name";

const lineOf = (text: string, line: number) => text.split(/\r\n|\r|\n/)[line] ?? "";

export function toSpot(path: string, range: Range, text: string): Spot {
  return { path, line: range.start.line + 1, column: range.start.character, length: oneLine(range), text: lineOf(text, range.start.line) };
}

/** Every file a rename to `PLACEHOLDER` changes, or why Brisa cannot apply it. */
export function editsByFile(edit: WorkspaceEdit): Map<string, TextEdit[]> | { error: string } {
  const files = new Map<string, TextEdit[]>();
  const add = (uri: string, edits: TextEdit[]) => files.set(toPath(uri), [...(files.get(toPath(uri)) ?? []), ...edits]);
  for (const change of edit.documentChanges ?? []) {
    if ("kind" in change) return { error: "Renaming this also renames a file. Rename the file in the Project card, then its uses." };
    add(change.textDocument.uri, change.edits);
  }
  if (!edit.documentChanges) for (const [uri, edits] of Object.entries(edit.changes ?? {})) add(uri, edits);
  return files;
}

/**
 * One change of a rename as Brisa shows and applies it: the old name, with what goes around the new one.
 * A server may write `new: name` for a shorthand field by only inserting `new: `, which becomes a change of the name.
 */
export function toEdit(path: string, { range, newText }: TextEdit, name: string, text: string): Edit | undefined {
  const around = newText.split(PLACEHOLDER);
  if (around.length !== 2 || range.start.line !== range.end.line) return;
  const [prefix, suffix] = around;
  const spot = toSpot(path, range, text);
  const at = spot.column;
  if (spot.text.slice(at, at + spot.length) === name) return { ...spot, prefix, suffix };
  if (spot.length) return;
  if (spot.text.slice(at, at + name.length) === name) return { ...spot, length: name.length, prefix, suffix: suffix + name };
  if (at >= name.length && spot.text.slice(at - name.length, at) === name) {
    return { ...spot, column: at - name.length, length: name.length, prefix: name + prefix, suffix };
  }
}

export const bySpot = (a: Spot, b: Spot) => a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column;

/** The whole rename, or why not: a place that cannot be shown must not be left out in silence. */
export function toPlan(name: string, files: Map<string, TextEdit[]>, texts: Map<string, string>, inProject: (path: string) => boolean): Plan {
  const edits: Edit[] = [];
  for (const [path, changes] of files) {
    if (!inProject(path)) return { error: `${name} is also used outside the project, in ${path}.` };
    for (const change of changes) {
      const edit = toEdit(path, change, name, texts.get(path) ?? "");
      if (!edit) return { error: `${name} cannot be renamed here: ${path}:${change.range.start.line + 1} needs more than a new name.` };
      edits.push(edit);
    }
  }
  return edits.length ? { name, edits: edits.sort(bySpot) } : { error: "There is no name here to rename." };
}
