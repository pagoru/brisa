/** Puts the formatted text in an editor: its selection, or else the whole text. */
import type { Formatted, Request } from "../lsp/format";

/** Offsets in the text as it is saved. */
export type Range = { from: number; to: number };

export type Editor = {
  text: () => string;
  selection: () => Range | undefined;
  indent: () => Request["indent"];
  edit: (content: string, keepSelection?: boolean) => void;
};

/**
 * Returns what to tell the user, empty when all went well. `asked` is false on save, which formats the
 * whole text and says nothing about files that nothing formats.
 */
export async function formatInto(editor: Editor, root: string, path: string, asked: boolean, run: (request: Request) => Promise<Formatted>): Promise<string | undefined> {
  const before = editor.text();
  const range = asked ? editor.selection() : undefined;
  try {
    const result = await run({ root, path, text: before, range, indent: editor.indent(), asked });
    if ("missing" in result) return asked ? result.missing : undefined;
    // The text moved on while the formatter ran: keep the user's edits.
    if (result.text !== before && editor.text() === before) editor.edit(result.text, range !== undefined);
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
