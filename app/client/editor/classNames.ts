/** Completion of CSS class names inside `className`, `class` and class helpers such as `clsx`. */
import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import type { Answer } from "../../core/types/classTypes.ts";

/** A row of the popup; `completion.ts` draws the kind icon and the right edge. */
export type Option = Completion & { kind?: string; returns?: string };

/** Characters of a class name; whitespace, quotes and `${}` end one. */
const TOKEN = /[^\s"'`${}]*/;

type Sheet = NonNullable<Answer["sheets"]>[number];

/** The part of the token before its last top-level colon: `md:hover:` of `md:hover:bg-`. */
export function variantPrefix(token: string) {
  let depth = 0;
  let last = -1;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth = Math.max(0, depth - 1);
    else if (c === ":" && depth === 0) last = i;
  }
  return token.slice(0, last + 1);
}

/** Rows for a set of answers: project classes by nearness, then Tailwind utilities and variants. */
export function optionsFor(
  answer: Answer,
  css: (name: string, sheet?: string) => Promise<unknown>,
): Option[] {
  const options: Option[] = [];
  const own = new Map<string, Sheet>();
  const better = (a: Sheet, b: Sheet) =>
    Number(b.imported) - Number(a.imported) || Number(a.module) - Number(b.module) || a.near - b.near;
  for (const sheet of answer.sheets ?? []) {
    for (const name of sheet.classes) {
      const old = own.get(name);
      if (!old || better(sheet, old) < 0) own.set(name, sheet);
    }
  }
  for (const [name, sheet] of own) {
    const rank = sheet.imported ? 2 : -0.5 - Math.min(sheet.near, 20) * 0.02;
    options.push({
      label: name,
      kind: "selector",
      // At the right edge, as TypeScript shows a type.
      returns: sheet.file.split("/").pop(),
      boost: rank - (sheet.module ? 1 : 0),
      info: (() => css(name, sheet.file)) as Option["info"],
    });
  }
  const tailwind = answer.tailwind;
  if (tailwind) {
    for (const name of tailwind.names) {
      if (own.has(name)) continue;
      options.push({ label: name, kind: "utility", boost: 0, info: (() => css(name)) as Option["info"] });
    }
    for (const label of tailwind.variants) {
      options.push({
        label,
        kind: "variant",
        boost: -0.5,
        // A variant is followed by the class it applies to.
        apply: (view, _, from, to) => {
          view.dispatch({ changes: { from, to, insert: label }, selection: { anchor: from + label.length }, userEvent: "input.complete" });
          startCompletion(view);
        },
      });
    }
  }
  return options;
}

/** How well a class matches what was typed: starts with it, then a word starts with it, then it appears. */
export function matchScore(label: string, typed: string) {
  if (!typed) return 0;
  const at = label.toLowerCase().indexOf(typed);
  if (at < 0) return undefined;
  return at === 0 ? 3 : /[-:/]/.test(label[at - 1]) ? 2 : 1;
}

/** Plain text matching, not letter skipping: with thousands of utilities, `hov` must not find `shadow-olive`. */
export function pick(options: Option[], typed: string, limit = 300): Option[] {
  const found: { option: Option; score: number }[] = [];
  for (const option of options) {
    const score = matchScore(option.label, typed);
    if (score !== undefined) found.push({ option, score: score * 10 + (option.boost ?? 0) });
  }
  found.sort((a, b) => b.score - a.score || a.option.label.length - b.option.label.length);
  // Rows keep this order: the list is not filtered again.
  return found.slice(0, limit).map(({ option }, i) => ({ ...option, boost: -i / 1000 }));
}

/** How long the lists are trusted before the service is asked whether they changed. */
const FRESH_MS = 2000;

/**
 * The completion source for class strings. `ask` returns the lists the service holds; sending back the
 * stamp of the last answer makes the service reply `same`, so nothing big travels while typing.
 */
export function classSource(
  ask: (known?: string) => Promise<Answer>,
  css: (name: string, sheet?: string) => Promise<unknown>,
) {
  let held: Answer | undefined;
  let options: Option[] = [];
  let asked = 0;
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const token = context.matchBefore(TOKEN)!;
    const prefix = variantPrefix(token.text);
    if (!context.explicit && token.from === token.to) return null;
    if (!held || Date.now() - asked > FRESH_MS) {
      const answer = await ask(held?.stamp).catch(() => undefined);
      if (context.aborted) return null;
      asked = Date.now();
      if (answer && !answer.same) {
        held = answer;
        options = optionsFor(answer, css);
      }
    }
    if (!held) return null;
    const typed = token.text.slice(prefix.length).toLowerCase();
    return {
      from: token.from + prefix.length,
      options: pick(options, typed),
      filter: false,
      // Bold the typed letters, as the filtered popups do.
      getMatch: (c) => {
        const at = typed ? c.label.toLowerCase().indexOf(typed) : -1;
        return at < 0 ? [] : [at, at + typed.length];
      },
    };
  };
}
