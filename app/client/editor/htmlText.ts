/** HTML written inside a string of another language: telling it from other text with a `<`. No editor here. */
import { HOLE } from "./hostStrings";

const words = (text: string) => new Set(text.trim().split(/\s+/));

const KNOWN = words(`
  a abbr address area article aside audio b base bdi bdo blockquote body br button canvas caption center cite code col
  colgroup data datalist dd del details dfn dialog div dl dt em embed fieldset figcaption figure font footer form h1 h2
  h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd label legend li link main map mark menu meta meter
  nav noscript object ol optgroup option output p param picture pre progress q rp rt ruby s samp script search section
  select slot small source span strike strong style sub summary sup svg table tbody td template textarea tfoot th thead
  time title tr track u ul var video wbr`);
/** Enough on their own. The others are also what a placeholder is called, as in `cp <source> <output>`. */
const ALONE = words(`
  article aside b blockquote body br button dd div dl dt em fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr html
  i img li nav ol p pre section small span strong sub sup svg table tbody td tfoot th thead tr u ul wbr`);
const CUSTOM = /^[a-z][a-z0-9]*-[a-z0-9-]*$/;

/** `<B>` may be a type and `<Button>` a component. */
function isTag(name: string) {
  const lower = name.toLowerCase();
  if (name !== lower && (name !== name.toUpperCase() || name.length === 1)) return false;
  return KNOWN.has(lower) || CUSTOM.test(name);
}

// A quoted value stops at `<`, so that reading a text takes no longer than its length.
const REST = `(?:"[^"<]*"|'[^'<]*'|[^"'<>])*`;
const TAG = new RegExp(`<(/?)([a-z][\\w${HOLE}.:-]*)(${REST})(>?)`, "gi");
const ATTRIBUTE = new RegExp(`^\\s+(?:[\\w-]+\\s+)*(?:${HOLE}|[\\w:@.${HOLE}-]+\\s*=\\s*["'${HOLE}\\w])`);

/** Whether the text of a string is HTML: a tag that is closed, has attributes, or can be nothing else. */
export function isHtml(text: string): boolean {
  if (!text.includes("<")) return false;
  if (/^\s*<!doctype html/i.test(text) || /<!--[\s\S]*?-->/.test(text)) return true;
  for (const found of text.matchAll(TAG)) {
    const [whole, slash, name, rest, end] = found;
    if (!isTag(name)) continue;
    if (slash) {
      if (end && !rest.trim()) return true;
      continue;
    }
    if (ATTRIBUTE.test(rest + (end ? "" : text[found.index + whole.length] ?? ""))) return true;
    if (!end) continue;
    if (rest.trim() === "/") return true;
    if (rest.trim()) continue;
    // `List<p>` is a type, but `H<sub>2</sub>O` is closed further on.
    if (ALONE.has(name.toLowerCase()) && !/\w/.test(text[found.index - 1] ?? "")) return true;
    if (text.includes("</", found.index + whole.length)) return true;
  }
  return false;
}

const OPEN = new RegExp(`(?:^|[^\\w<])<(/?)([a-z][\\w-]*)?(${REST}(?:"[^"<]*|'[^'<]*)?)$`, "i");

/** A tag still being typed at the end of `before`, for completion. A lone `<` may be an operator: only when asked for. */
export function startsHtml(before: string, asked = false): boolean {
  const open = before.lastIndexOf("<");
  const found = open < 0 ? null : OPEN.exec(before.slice(Math.max(0, open - 1)));
  if (!found) return false;
  const [, slash, name, rest] = found;
  if (!name) return !rest && (asked || slash !== "");
  return !rest || isTag(name);
}
