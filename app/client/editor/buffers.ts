/** The text of the open editors, which a rename or a usage search reads before the disk. */

export type Buffer = {
  root: string;
  text: () => string;
  /** Takes the new text as an undoable edit, and saves it. */
  apply: (text: string) => Promise<void>;
};

export const buffers = new Map<string, Buffer>();

/** What the type service is sent: its line endings are always `\n`. */
export const unsaved = (root: string) =>
  Object.fromEntries(
    [...buffers].filter(([, b]) => b.root === root).map(([path, b]) => [path, b.text().replace(/\r\n/g, "\n")]),
  );
