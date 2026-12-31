/** The text of the open editors, which a rename or a usage search reads before the disk. */
import type { EditorView } from "@codemirror/view";

export type Buffer = {
  root: string;
  text: () => string;
  /** Takes the new text as an undoable edit, and saves it. */
  apply: (text: string) => Promise<void>;
  /** Takes the new text as if it was typed there: undoable, and saved when auto save would. */
  edit: (text: string) => void;
  /** The pane that had the focus last. */
  view: () => EditorView;
  /** Has edits that are not on disk yet. */
  dirty: () => boolean;
  save: () => Promise<void>;
  format: () => Promise<void>;
  /** Resolves when no write is under way. */
  settled: () => Promise<void>;
  /** Takes the text on disk, also over edits that are not saved. Rejects when the file cannot be read. */
  reload: () => Promise<void>;
};

export const buffers = new Map<string, Buffer>();

const listeners = new Set<(path: string) => void>();

/** Called with the path of an open file shortly after its text changed. Returns what stops it. */
export function onBuffer(listener: (path: string) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const bufferChanged = (path: string) => listeners.forEach((listener) => listener(path));

/** What the type service is sent: its line endings are always `\n`. */
export const unsaved = (root: string) =>
  Object.fromEntries(
    [...buffers].filter(([, b]) => b.root === root).map(([path, b]) => [path, b.text().replace(/\r\n/g, "\n")]),
  );
