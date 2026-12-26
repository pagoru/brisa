/** What the type service answers about an import path being typed, shared with the editor. */

/** How a TypeScript file is named in an import: with its own extension, with the one it compiles to, or without. */
export type Ending = "ts" | "js" | "none";

/** `label` replaces what follows the last `/` of the typed path. A `dir` ends in `/` and goes on. */
export type PathRow = { label: string; dir: boolean; detail: string };

/** `folders`: absolute paths whose files and folders go on with the typed path; the editor lists them. */
export type PathsAnswer = { ending: Ending; rows: PathRow[]; folders: string[] };
