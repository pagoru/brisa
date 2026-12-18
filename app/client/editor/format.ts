/** Formats what an editor holds with the project's Prettier: the selection, or else the whole text. */
import { formatText } from "../backend";

/** Offsets in the text as it is saved. */
export type Range = { from: number; to: number };

type Editor = {
  text: () => string;
  selection: () => Range | undefined;
  edit: (content: string, keepSelection?: boolean) => void;
};

/** Where Prettier knows ranges. It leaves one of any other file as it was, without saying so. */
export const formatsSelection = (path: string) => /\.([cm]?[jt]sx?|json[c5]?|graphql|gql|vue)$/i.test(path);

/**
 * Returns what to tell the user, empty when all went well. `asked` is false on save, which formats the
 * whole text and says nothing about files Prettier does not know.
 */
export async function formatEditor(editor: Editor, root: string, path: string, asked: boolean, run = formatText): Promise<string | undefined> {
  const before = editor.text();
  const range = asked ? editor.selection() : undefined;
  if (range && !formatsSelection(path)) return "Prettier cannot format only a selection in this file type. Clear the selection to format the file.";
  try {
    const after = await run(root, path, before, range);
    if (after === null) return asked ? "Prettier is not pinned for this project (Settings > This project > Project), or does not support this file type." : undefined;
    // The text moved on while Prettier ran: keep the user's edits.
    if (after !== before && editor.text() === before) editor.edit(after, range !== undefined);
    return "";
  } catch (e) {
    return String(e);
  }
}
