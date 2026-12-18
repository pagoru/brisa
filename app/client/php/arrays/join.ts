/** Joins the server's and the worker's suggestions in one CodeMirror popup. */
import type { CompletionResult } from "@codemirror/autocomplete";
import type { Option } from "../../editor/completion";

const plain = (label: string) => label.replace(/^['"]|['"]$|\(.*$/g, "").replace(/^\$/, "");

export function joined(server: CompletionResult | null, ours: { from: number; options: Option[] }, string = false): CompletionResult {
  if (!server?.options.length) return ours;
  const inferred = new Map(ours.options.map((it) => [it.label, it]));
  const theirs: Option[] = [];
  const seen = new Set<string>();
  for (const item of server.options as readonly Option[]) {
    const name = plain(item.label);
    const match = inferred.get(name);
    if (match) {
      if (seen.has(name)) continue;
      seen.add(name);
      // The server can include quotes or replace only part of a key. Keep the
      // worker's edit and type for strings, and the server's documentation.
      if (string) {
        theirs.push({ ...item, ...match, returns: match.returns || item.returns });
        continue;
      }
    }
    const row = match?.returns && !item.returns ? { ...item, returns: match.returns } : item;
    const { apply } = row;
    // One popup has one start. Server edits still replace from their own start.
    theirs.push(server.from !== ours.from && typeof apply === "function"
      ? { ...row, apply: (view, completion, _, to) => apply(view, completion, server.from, to) }
      : row);
  }
  const own = ours.options.filter((it) => !seen.has(it.label));
  return { from: ours.from, options: [...own, ...theirs] };
}
