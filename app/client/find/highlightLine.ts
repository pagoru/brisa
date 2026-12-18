/** Syntax colors for one line of a search result, from the grammar and the palette the editor uses. */
import { highlightCode, tagHighlighter, type Highlighter } from "@lezer/highlight";
import type { Parser } from "@lezer/common";
import { languageFor } from "../editor/language";
import { classOf, type Spec, syntaxSpecs } from "../editor/syntax";

export type Span = { text: string; className: string };

const extensionOf = (name: string) => name.split(".").pop()!.toLowerCase();

const camel = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const declarations = ({ color, backgroundColor, fontStyle, fontWeight, textDecoration }: Spec) =>
  Object.entries({ color, backgroundColor, fontStyle, fontWeight, textDecoration })
    .filter(([, value]) => value)
    .map(([name, value]) => `${camel(name)}:${value}`)
    .join(";");

/** One highlighter per file type, with the rules for its classes added to the page once. */
const highlighters = new Map<string, Highlighter>();
export function highlighterFor(name: string): Highlighter {
  const extension = extensionOf(name);
  const known = highlighters.get(extension);
  if (known) return known;
  const specs = syntaxSpecs(name);
  const classes = specs.map((_, i) => `sx-${extension}-${i}`);
  if (typeof document !== "undefined") {
    const style = document.createElement("style");
    style.textContent = specs.map((spec, i) => `.${classes[i]}{${declarations(spec)}}`).join("\n");
    document.head.append(style);
  }
  const made = tagHighlighter(specs.map((it, i) => ({ tag: it.tag, class: `${classes[i]} ${classOf(it)}`.trim() })));
  highlighters.set(extension, made);
  return made;
}

/** `text` cut into pieces with the class of each, as the grammar colors it. */
export function colorLine(text: string, parser: Parser, highlighter: Highlighter): Span[] {
  const spans: Span[] = [];
  highlightCode(
    text,
    parser.parse(text),
    highlighter,
    (piece, className) => spans.push({ text: piece, className }),
    () => spans.push({ text: "\n", className: "" }),
  );
  return spans;
}

/** Cuts the spans at `from` and `to`, which are offsets into the joined text, and tells which pieces lie inside. */
export function cutAt(spans: Span[], from: number, to: number): (Span & { inside: boolean })[] {
  const out: (Span & { inside: boolean })[] = [];
  let at = 0;
  for (const span of spans) {
    const end = at + span.text.length;
    for (const [a, b] of [[at, Math.min(end, from)], [Math.max(at, from), Math.min(end, to)], [Math.max(at, to), end]]) {
      if (b > a) out.push({ text: span.text.slice(a - at, b - at), className: span.className, inside: a >= from && b <= to });
    }
    at = end;
  }
  return out;
}

const parsers = new Map<string, Promise<Parser | undefined>>();
/** The parser for a file name; loads its grammar on first use. */
export function parserFor(name: string): Promise<Parser | undefined> {
  const extension = extensionOf(name);
  let found = parsers.get(extension);
  if (!found) {
    found = Promise.resolve(languageFor(name)).then((support) => support?.language.parser, () => undefined);
    parsers.set(extension, found);
  }
  return found;
}
