/** Which parts of a stylesheet Tailwind's `@apply` and `@utility` give a color. Text in, ranges out. */
import { applied, classPart, rules, UTILITY } from "../../core/types/classText";

export type TailwindMark = { from: number; to: number; kind: "keyword" | "name" | "utility" | "variant" | "variable" | "string" };

/** In `text-(--strong)` and `content-['x']`, the variable and the string. */
const VALUE = /(--[\w-]+)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;

export function tailwindMarks(text: string): TailwindMark[] {
  const marks: TailwindMark[] = [];
  const add = (from: number, to: number, kind: TailwindMark["kind"]) => {
    if (to > from) marks.push({ from, to, kind });
  };
  if (text.includes("@utility")) {
    for (const rule of rules(text)) {
      const name = UTILITY.exec(rule.selector)?.[1];
      if (!name) continue;
      add(rule.from, rule.from + "@utility".length, "keyword");
      const from = rule.from + rule.selector.indexOf(name, "@utility".length);
      add(from, from + name.length, "name");
    }
  }
  let last = -1;
  for (const { token, from } of applied(text)) {
    // The CSS grammar does not color `@apply` everywhere, as in the hover card.
    const apply = text.lastIndexOf("@apply", from);
    if (apply !== last) add((last = apply), apply + "@apply".length, "keyword");
    const part = classPart(token);
    // Variants, with the `!` that may follow them.
    add(from, from + part.from, "variant");
    const name = token.slice(part.from, part.to);
    let at = 0;
    for (const m of name.matchAll(VALUE)) {
      add(from + part.from + at, from + part.from + m.index, "utility");
      at = m.index + m[0].length;
      add(from + part.from + m.index, from + part.from + at, m[1] ? "variable" : "string");
    }
    add(from + part.from + at, from + part.to, "utility");
    add(from + part.to, from + token.length, "keyword");
  }
  return marks.sort((a, b) => a.from - b.from);
}
