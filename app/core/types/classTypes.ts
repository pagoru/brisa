/** What the type service answers to `classes`; the editor imports only this file. */
export type Answer = {
  stamp: string;
  /** The client already holds this stamp's lists. */
  same?: true;
  tailwind?: { version: string; names: string[]; variants: string[] } | null;
  sheets?: { file: string; module: boolean; imported: boolean; near: number; classes: string[] }[];
};

/** What the type service answers to `utility`: a custom Tailwind `@utility`. */
export type Utility = { path: string; file: string; line: number; code: string; css: string | null };
