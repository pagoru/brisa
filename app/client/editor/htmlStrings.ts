/** The HTML in the strings of a syntax tree, read by the grammar and the completion of HTML files. */
import { CompletionContext, type CompletionResult, type CompletionSource } from "@codemirror/autocomplete";
import { ensureSyntaxTree, type LanguageSupport, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { type Parser, type SyntaxNode, type Tree, TreeFragment } from "@lezer/common";
import { type Highlighter, highlightTree } from "@lezer/highlight";
import { attrEquals } from "./attrEquals";
import { type Content, contentAt, contentOf, HOLE, type Host, type Slice, STRINGS } from "./hostStrings";
import { isHtml, startsHtml } from "./htmlText";
import { selfClose } from "./selfClose";
import { holdsSql } from "./sqlStrings";

/** A string as the page it is, without the backslashes of its escapes. */
export type Html = {
  content: Content;
  text: string;
  /** Where in `text` an escape is one character, and how many more it takes in the file. */
  escapes: { at: number; more: number }[];
};

const ESCAPE = /\\(?:u\{[\da-f]+\}|u[\da-f]{4}|x[\da-f]{2}|[\s\S])/gi;
const PARTS = new RegExp(`[^${HOLE}\\\\]+|${ESCAPE.source}`, "gi");
const SPACES: Record<string, string> = { n: "\n", r: " ", t: " ", "\n": " " };

function readHtml(content: Content): Html {
  const escapes: Html["escapes"] = [];
  if (content.raw || !content.text.includes("\\")) return { content, text: content.text, escapes };
  let less = 0;
  const text = content.text.replace(ESCAPE, (whole, at: number) => {
    escapes.push({ at: at - less, more: whole.length - 1 });
    less += whole.length - 1;
    return whole.length > 2 ? HOLE : SPACES[whole[1]] ?? whole[1];
  });
  return { content, text, escapes };
}

/** From a place in the page to the one in the file. */
export function toFile({ content, escapes }: Html, at: number) {
  let pos = content.from + at;
  for (const escape of escapes) {
    if (escape.at >= at) break;
    pos += escape.more;
  }
  return pos;
}

function fromFile({ content, escapes }: Html, pos: number) {
  let at = pos - content.from;
  for (const escape of escapes) {
    if (escape.at >= at) break;
    at = Math.max(escape.at, at - escape.more);
  }
  return at;
}

export type HtmlMark = { from: number; to: number; classes: string };

/** What turned `before` into `after`, as one change. */
function changeOf(before: string, after: string) {
  const shortest = Math.min(before.length, after.length);
  let from = 0;
  while (from < shortest && before[from] === after[from]) from++;
  let end = 0;
  while (end < shortest - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}

/** Below this, reading a page again takes less than finding what changed in it. */
const SHORT = 2000;

/** Reads a page, with what is still the same in the most similar one of `kept`. */
function parsePage(parser: Parser, text: string, kept: Map<string, Tree>) {
  let before: string | undefined;
  if (text.length > SHORT) {
    for (const one of kept.keys()) {
      if (before === undefined || Math.abs(one.length - text.length) < Math.abs(before.length - text.length)) before = one;
    }
  }
  if (before === undefined) return parser.parse(text);
  const { from, to, insert } = changeOf(before, text);
  const fragments = TreeFragment.applyChanges(TreeFragment.addTree(kept.get(before)!), [{ fromA: from, toA: to, fromB: from, toB: from + insert.length }]);
  return parser.parse(text, fragments);
}

/**
 * The colors of the HTML in the strings that touch `from`..`to`. `texts` are the parts that belong to the page, without
 * interpolations and escapes; `tokens` have a color of their own. `kept` holds what the last call read, by text.
 */
export function htmlMarks(
  tree: Tree,
  slice: Slice,
  host: Host,
  parser: Parser,
  highlighters: readonly Highlighter[],
  from = 0,
  to = tree.length,
  kept = new Map<string, Tree>(),
) {
  const texts: { from: number; to: number }[] = [];
  const tokens: HtmlMark[] = [];
  const used = new Map<string, Tree>();
  tree.iterate({
    from,
    to,
    enter: (ref) => {
      if (!STRINGS.has(ref.name)) return;
      const content = contentOf(ref.node, slice, host);
      if (!content?.text.includes("<")) return;
      const html = readHtml(content);
      if (!isHtml(html.text) || holdsSql(content)) return;
      const page = used.get(html.text) ?? kept.get(html.text) ?? parsePage(parser, html.text, kept);
      used.set(html.text, page);
      // Interpolations and escapes keep the color their own language gives them.
      const parts = [...content.text.matchAll(content.raw ? /[^\u00a4]+/g : PARTS)]
        .filter(([part]) => content.raw || part[0] !== "\\")
        .map((part) => ({ from: content.from + part.index, to: content.from + part.index + part[0].length }))
        .filter((part) => part.to > from && part.from < to);
      texts.push(...parts);
      let first = 0;
      highlightTree(page, highlighters, (tokenFrom, tokenTo, classes) => {
        const start = toFile(html, tokenFrom);
        const end = toFile(html, tokenTo);
        while (first < parts.length && parts[first].to <= start) first++;
        for (let i = first; i < parts.length && parts[i].from < end; i++) {
          tokens.push({ from: Math.max(start, parts[i].from), to: Math.min(end, parts[i].to), classes });
        }
      }, fromFile(html, Math.max(from, content.from)), fromFile(html, Math.min(to, content.to)));
      // On into the interpolations, whose strings may be HTML too: `<ul>${items.map((it) => `<li>${it}</li>`)}</ul>`.
    },
  });
  kept.clear();
  for (const [text, page] of used) kept.set(text, page);
  return { texts, tokens };
}

/** The page of a string with the cursor of the file in it. */
export type Page = { state: EditorState; pos: number; html: Html };

let last: { text: string; support: LanguageSupport; state: EditorState } | undefined;

function pageState(text: string, support: LanguageSupport) {
  if (last?.text === text && last.support === support) return last.state;
  // Typing in a long page reads only what is new.
  let state = last?.support === support && text.length > SHORT
    ? last.state.update({ changes: changeOf(last.text, text) }).state
    : EditorState.create({ doc: text, extensions: support });
  // A new state reads only the first lines by itself, and shows the rest from its next one on.
  if (syntaxTree(state).length < text.length && ensureSyntaxTree(state, text.length, 50)) state = state.update({}).state;
  last = { text, support, state };
  return state;
}

/** Whether a tag still being typed counts: `typing`, or `asked` for a lone `<` too. */
type Unfinished = "typing" | "asked";

export function pageAt(tree: Tree, slice: Slice, host: Host, support: LanguageSupport, pos: number, unfinished?: Unfinished): Page | undefined {
  const content = contentAt(tree, slice, host, pos);
  if (!content?.text.includes("<")) return undefined;
  const html = readHtml(content);
  const at = fromFile(html, pos);
  if (!isHtml(html.text) && !(unfinished && startsHtml(html.text.slice(0, at), unfinished === "asked"))) return undefined;
  return holdsSql(content) ? undefined : { state: pageState(html.text, support), pos: at, html };
}

/** Text to insert, so that its quotes do not end the string. A whole quoted value gets the other quotes. */
function fit(insert: string, { quote, raw }: Content) {
  if (!quote || !insert.includes(quote)) return insert;
  const other = quote === '"' ? "'" : '"';
  if (insert.length > 1 && insert.startsWith(quote) && insert.endsWith(quote)) return other + insert.slice(1, -1) + other;
  return raw ? insert : insert.replaceAll(quote, `\\${quote}`);
}

/** What HTML offers at the cursor: tags, attributes and their values, and CSS in a `style`. */
export function completePage({ state, pos, html }: Page, explicit: boolean): CompletionResult | null {
  const context = new CompletionContext(state, pos, explicit);
  for (const source of state.languageDataAt<CompletionSource>("autocomplete", pos)) {
    const result = typeof source === "function" ? source(context) : null;
    if (!result || result instanceof Promise || !result.options.length) continue;
    return {
      ...result,
      from: toFile(html, result.from),
      to: result.to === undefined ? undefined : toFile(html, result.to),
      options: result.options.map((option) => typeof option.apply === "string" ? { ...option, apply: fit(option.apply, html.content) } : option),
    };
  }
  return null;
}

/** Whether the cursor is in the value of a `class` attribute. */
export function inClassValue({ state, pos }: Page) {
  const value = syntaxTree(state).resolveInner(pos, -1);
  const name = value.name === "AttributeValue" && pos > value.from ? value.parent?.getChild("AttributeName") : undefined;
  return !!name && state.sliceDoc(name.from, name.to).toLowerCase() === "class";
}

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i;

function nameOf(state: EditorState, element: SyntaxNode | null | undefined) {
  const name = element?.firstChild?.getChild("TagName");
  return name ? state.sliceDoc(name.from, name.to) : "";
}

/** Whether an element has its closing tag, and has not taken it from the same element around it. */
function isClosed(state: EditorState, element: SyntaxNode, name: string): boolean {
  if (element.lastChild?.name !== "CloseTag") return false;
  const outer = element.parent;
  return !outer || nameOf(state, outer) !== name || isClosed(state, outer, name);
}

/** The rest of a closing tag after a `>` or `/` at `pos - 1`, or `undefined`. */
function closing(state: EditorState, pos: number, typed: string) {
  const node = syntaxTree(state).resolveInner(pos, -1);
  if (typed === ">" && node.name === "EndTag" && node.parent?.name === "OpenTag") {
    const element = node.parent.parent;
    const name = nameOf(state, element);
    return element && name && !VOID.test(name) && !isClosed(state, element, name) ? `</${name}>` : undefined;
  }
  if (typed === "/" && node.name === "IncompleteCloseTag") {
    const element = node.parent;
    const name = nameOf(state, element);
    return name && element?.lastChild?.name !== "CloseTag" ? `${name}>` : undefined;
  }
}

/** What typing `>`, `/` or `=` at `pos` writes, and where the cursor goes after `pos`. */
export function typeInHtml(tree: Tree, slice: Slice, host: Host, support: LanguageSupport, pos: number, typed: string): { insert: string; cursor: number } | undefined {
  if (typed !== ">" && typed !== "/" && typed !== "=") return undefined;
  const content = contentAt(tree, slice, host, pos);
  if (!content?.text.includes("<")) return undefined;
  const html = readHtml(content);
  const at = fromFile(html, pos);
  if (typed !== "=") {
    const after = html.text.slice(0, at) + typed + html.text.slice(at);
    const page = isHtml(after) && !holdsSql(content) ? pageState(after, support) : undefined;
    const rest = page && closing(page, at + 1, typed);
    if (rest) return { insert: typed + rest, cursor: typed === ">" ? 1 : typed.length + rest.length };
    if (typed === ">") return undefined;
  }
  const page = pageAt(tree, slice, host, support, pos, "typing");
  const edit = page && (typed === "=" ? attrEquals : selfClose)(page.state, page.pos);
  if (!edit) return undefined;
  const insert = typed === "=" ? `=${fit(edit.insert.slice(1), content)}` : edit.insert;
  return { insert, cursor: edit.cursor - at };
}
