/** Puts the inferred keys in the popup beside what the language server says, and follows a key to where it is set. */
import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { readFile } from "../../backend";
import { buffers } from "../../editor/buffers";
import type { Option } from "../../editor/completion";
import type { Location } from "../../editor/typescript";
import type { Suggestions } from "./ask";
import { joined } from "./join";
import { infersArrays, keyDefinitions, suggestKeys } from "./service";

/** The server may still be starting, or be busy: with keys to show, it is not waited for longer. */
const PATIENCE = 800;

/** Where a question may have an answer. Cheap, as it runs at every key typed. */
const ASKS = /(?:->\s*\w*|\[\s*|(?:\[|=|\(|,|\{|case\s)\s*(?:'[^'\n]*|"[^"\n]*))$/;

const source = (root: string, path: string, context: CompletionContext) => {
  const before = context.state.doc.sliceString(Math.max(0, context.pos - 512), context.pos);
  if (!ASKS.test(before)) return Promise.resolve(null);
  return suggestKeys(root, path, context.state.doc.toString(), context.pos, () => context.aborted).catch(() => null);
};

const options = ({ to, quote, options }: Suggestions, pos: number): Option[] =>
  options.map(({ label, kind, returns }, i) => ({
    label,
    kind: kind === "method" ? "method" : kind === "text" ? "enum member" : "property",
    displayLabel: kind === "method" ? `${label}()` : label,
    returns,
    // Ahead of the server's: inside these quotes its words are guesses.
    boost: 1 - i / 1000,
    apply: (view: EditorView, _: unknown, start: number, end: number) => {
      const double = !quote && start > 0 && view.state.sliceDoc(start - 1, start) === '"';
      const escaped = kind === "method" || kind === "property" ? label : label.replace(double ? /[\\$"]/g : /[\\']/g, "\\$&");
      const insert = quote ? `'${escaped}'` : escaped;
      // What was typed since the question moved the end.
      const until = Math.min(to + (end - pos), view.state.doc.length);
      view.dispatch({ changes: { from: start, to: Math.max(start, until), insert }, selection: { anchor: start + insert.length }, userEvent: "input.complete" });
    },
  }));

/** The server's completion with ours in it. */
export function withKeys(root: string, path: string, server: (context: CompletionContext) => Promise<CompletionResult | null>) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    if (!infersArrays(path)) return server(context);
    const theirs = server(context).catch(() => null);
    const found = await source(root, path, context);
    if (!found) return theirs;
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<null>((done) => { timer = setTimeout(done, PATIENCE, null); });
    const result = await Promise.race([theirs, late]).finally(() => clearTimeout(timer));
    if (context.aborted) return null;
    return joined(result, { from: found.from, options: options(found, context.pos) }, found.options[0].kind === "key" || found.options[0].kind === "text");
  };
}

/** Where the key at `offset` is set: the last place that counts. */
export async function keyLocation(root: string, path: string, view: EditorView, offset: number): Promise<Location | undefined> {
  if (!infersArrays(path)) return;
  const { doc } = view.state;
  const line = doc.lineAt(offset);
  if (!/['"]/.test(line.text)) return;
  const [first] = await keyDefinitions(root, path, doc.toString(), offset).catch(() => []);
  if (!first || doc !== view.state.doc) return;
  const text = first.path === path ? doc.toString() : (buffers.get(first.path)?.text() ?? (await readFile(first.path).catch(() => undefined)))?.replace(/\r\n/g, "\n");
  if (!text || doc !== view.state.doc) return;
  const before = text.slice(0, first.from).split("\n");
  return { path: first.path, line: before.length, column: before[before.length - 1].length };
}
