/** What the editor and the type service tell each other about a pasted name (pasteImport.ts). */

/** A copied name that can be imported. */
export type Copied = {
  name: string;
  /** The file that declares it. */
  file: string;
  /** The module to import from when it is known already: the import it was used through, or an ambient module (`node:fs`). */
  spec?: string;
};
export type TextEdit = { from: number; to: number; insert: string };
