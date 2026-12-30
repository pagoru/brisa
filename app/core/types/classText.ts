/**
 * Where a file names CSS classes and ids: its rules, and the markup that uses them. Text in, places out.
 * The editor imports this too, so it must not need Node.
 */
import type { Spot } from "./usages.ts";

export type NameKind = "class" | "id";
export type NamePlace = { name: string; kind: NameKind; from: number; to: number };
export type NameQuery = { name: string; kind: NameKind; wanted: "rules" | "uses" };
export type NameAnswer = { spots: Spot[]; /** No rule, but Tailwind makes it. */ tailwind?: boolean };
export type Names = { rules: NamePlace[]; uses: NamePlace[] };

const SHEET = /\.(css|scss|less|pcss|postcss)$/i;
const SCRIPT = /\.([cm]?[jt]s|[jt]sx)$/i;
const PAGE = /\.(html?|vue|svelte|php\d?|phtml|inc)$/i;
export const hasNames = (path: string) => SHEET.test(path) || SCRIPT.test(path) || PAGE.test(path);

/** Stands for code inside a value. A name that touches it is built at run time. */
const HOLE = "\u0000";
const IDENT = "-?[_a-zA-Z\\u00a0-\\uffff][\\w\\u00a0-\\uffff-]*";

/** Everything before a `{` that holds a selector, with the declaration body when it has no nested rules. */
export type Rule = { selector: string; body: string; /** Where the selector starts. */ from: number; parent?: Rule };

/** Drops comments and strings, keeping the length so offsets stay true. */
function blank(text: string) {
  const out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
  return out
    .replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => " ".repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + " ".repeat(m.length - lead.length));
}

/** Walks the rule preludes of a stylesheet (CSS and the nested forms of SCSS, Sass and Less). */
export function rules(text: string): Rule[] {
  const clean = blank(text);
  const out: Rule[] = [];
  let start = 0;
  const stack: { rule: Rule; at: number }[] = [];
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (c === "{") {
      // `#{$x}` in SCSS is interpolation, not a block.
      if (clean[i - 1] === "#") {
        const end = clean.indexOf("}", i);
        i = end < 0 ? clean.length : end;
        continue;
      }
      const before = clean.slice(start, i);
      const from = start + before.length - before.trimStart().length;
      const rule: Rule = { selector: before.trim(), body: "", from, parent: stack.at(-1)?.rule };
      // In order of appearance, so an outer selector comes before the rules nested in it.
      out.push(rule);
      stack.push({ rule, at: i + 1 });
      start = i + 1;
    } else if (c === "}") {
      const open = stack.pop();
      if (open) open.rule.body = text.slice(open.at, i);
      start = i + 1;
    } else if (c === ";") {
      start = i + 1;
    }
  }
  return out;
}

/** Splits a selector at its commas, not at those inside `:is(…)`. */
function parts(selector: string) {
  const found: { text: string; at: number }[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= selector.length; i++) {
    const c = selector[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (i === selector.length || (c === "," && depth <= 0)) {
      found.push({ text: selector.slice(start, i), at: start });
      start = i + 1;
    }
  }
  return found;
}

type Tail = { name: string; kind: NameKind };

/** `@utility name` of Tailwind v4. A functional one, `tab-*`, has no one name. */
export const UTILITY = /^@utility\s+([^\s{};*]+)$/;

/** Where the class itself starts in `md:hover:!flex`, after its variants and `!`, and where it ends. */
export function classPart(token: string) {
  let depth = 0;
  let from = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth = Math.max(0, depth - 1);
    else if (c === ":" && depth === 0) from = i + 1;
  }
  if (token[from] === "!") from++;
  const to = token.endsWith("!") ? token.length - 1 : token.length;
  return { from, to: Math.max(from, to) };
}

/** The classes written after `@apply`, each with its variants. */
export function applied(text: string) {
  const found: { token: string; from: number }[] = [];
  if (!text.includes("@apply")) return found;
  const spaces = (m: string) => m.replace(/[^\n]/g, " ");
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, spaces).replace(/^[ \t]*\/\/.*$/gm, spaces);
  for (const m of clean.matchAll(/@apply(?=\s)/g)) {
    let depth = 0;
    let quote = "";
    let start = -1;
    for (let i = m.index + m[0].length; i <= clean.length; i++) {
      const c = clean[i] ?? ";";
      const end = !quote && depth === 0 && /[;{}]/.test(c);
      if (end || (!quote && depth === 0 && /\s/.test(c))) {
        if (start >= 0 && clean.slice(start, i) !== "!important") found.push({ token: clean.slice(start, i), from: start });
        start = -1;
        if (end) break;
        continue;
      }
      if (start < 0) start = i;
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote || c === "\n") quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === "[" || c === "(") depth++;
      else if (c === "]" || c === ")") depth = Math.max(0, depth - 1);
    }
  }
  return found;
}

/** The names a stylesheet's selectors declare. `&-item` inside `.menu` is `.menu-item`. */
export function ruleNames(text: string, base = 0): NamePlace[] {
  const places: NamePlace[] = [];
  /** What `&` stands for inside each rule: the last name of each of its selectors. */
  const tails = new Map<Rule, Tail[]>();
  for (const rule of rules(text)) {
    const outer = (rule.parent && tails.get(rule.parent)) ?? [];
    if (rule.selector.startsWith("@")) {
      const name = UTILITY.exec(rule.selector)?.[1];
      if (name) {
        const from = base + rule.from + rule.selector.indexOf(name, "@utility".length);
        places.push({ name, kind: "class", from, to: from + name.length });
      }
      tails.set(rule, outer);
      continue;
    }
    const own: Tail[] = [];
    for (const part of parts(rule.selector)) {
      let last: Tail[] | undefined;
      // A name that goes on with `#{$x}` or `@{x}` is built, not written.
      for (const m of part.text.matchAll(new RegExp(`(?<!\\d)(?:([.#])(${IDENT})|&([\\w-]+))(?![\\w-]|[#@]\\{)`, "g"))) {
        const from = base + rule.from + part.at + m.index;
        const before = part.text.slice(0, m.index);
        const nested = before.split("(").length > before.split(")").length;
        const found: Tail[] = m[3] !== undefined
          ? outer.map(({ name, kind }) => ({ name: name + m[3], kind }))
          : [{ name: m[2], kind: m[1] === "." ? "class" : "id" }];
        for (const { name, kind } of found) places.push({ name, kind, from: m[3] === undefined ? from + 1 : from, to: from + m[0].length });
        if (!nested) last = found;
      }
      own.push(...(last ?? (part.text.includes("&") ? outer : [])));
    }
    tails.set(rule, own);
  }
  return places;
}

const HELPER = /^(?:clsx|cn|cx|cc|ctl|classnames|classNames|twMerge|twJoin|cva|tv)$/;
const VARIANTS = /^(?:cva|tv)$/;

/** Collects the names of one file. */
class Uses {
  readonly places = new Map<number, NamePlace>();
  constructor(private text: string) {}

  /** The names in plain text between `from` and `to`, where `seen` is that text with code blanked. */
  private words(seen: string, from: number, kind: NameKind) {
    if (kind === "id" && /\s/.test(seen.trim())) return;
    for (const m of seen.matchAll(/\S+/g)) {
      if (/[\u0000{}$<>"'`\\]/.test(m[0])) continue;
      // `md:flex` is the class `flex`.
      const part = kind === "class" ? classPart(m[0]) : { from: 0, to: m[0].length };
      const name = m[0].slice(part.from, part.to);
      if (name) this.places.set(from + m.index, { name, kind, from: from + m.index, to: from + m.index + m[0].length });
    }
  }

  /** An attribute's text, where `<?= … ?>` and `{…}` are code that may hold whole names in its strings. */
  value(from: number, to: number, kind: NameKind) {
    const seen = this.text.slice(from, to).replace(/<\?(?:php|=)?[\s\S]*?\?>|\{+[^{}]*\}+/g, (code, at: number) => {
      const open = /^(?:<\?(?:php|=)?|\{+)/.exec(code)![0].length;
      this.code(from + at + open, from + at + code.length - (code.startsWith("<") ? 2 : 1), kind);
      return HOLE.repeat(code.length);
    });
    this.words(seen, from, kind);
  }

  /** The end of the string that opens at `at`, its closing quote excluded. */
  private stringEnd(at: number, end: number) {
    const quote = this.text[at];
    for (let i = at + 1; i < end; i++) {
      if (this.text[i] === "\\") i++;
      else if (this.text[i] === quote) return i;
      else if (quote === "`" && this.text.startsWith("${", i)) i = this.close(i + 1, end);
    }
    return end;
  }

  /** The bracket that closes the one at `at`. */
  close(at: number, end: number): number {
    let depth = 0;
    for (let i = at; i < end; i++) {
      const c = this.text[i];
      if (c === '"' || c === "'" || c === "`") i = this.stringEnd(i, end);
      else if (c === "(" || c === "[" || c === "{") depth++;
      else if ((c === ")" || c === "]" || c === "}") && --depth === 0) return i;
    }
    return end;
  }

  /**
   * The strings of an expression that end up as names: not those compared with, used as an index or given
   * to other functions. Of an object, its keys; in `cva` and `tv` (`variants`), its strings.
   */
  code(from: number, to: number, kind: NameKind, variants = false) {
    const { text } = this;
    const open: { bracket: string; takes: boolean; variants: boolean }[] = [{ bracket: "", takes: true, variants }];
    for (let i = from; i < to; i++) {
      const c = text[i];
      const inside = open[open.length - 1];
      const before = text.slice(Math.max(from, i - 40), i).trimEnd();
      if (c === '"' || c === "'" || c === "`") {
        const end = this.stringEnd(i, to);
        const after = text.slice(end + 1, Math.min(to, end + 40)).trimStart();
        const compared = /(?:[=!]=|\bcase)$/.test(before) || /^[=!]==?/.test(after);
        const key = /(?:^|[{,])$/.test(before) && /^(?::|=>)/.test(after);
        if (inside.takes && !compared && (inside.bracket !== "{" || key || inside.variants)) {
          this.template(text.slice(i + 1, end), i + 1, kind, c === "`", inside.variants);
        }
        i = end;
      } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
        const end = text[i + 1] === "/" ? text.indexOf("\n", i) : text.indexOf("*/", i) + 1;
        i = end <= i ? to : end;
      } else if (c === "(" || c === "[" || c === "{") {
        const callee = c === "{" ? undefined : /[\w$)\]]+$/.exec(before)?.[0];
        const helper = c === "(" && callee !== undefined && HELPER.test(callee);
        const keyword = callee !== undefined && /^(?:return|typeof|in|of|case)$/.test(callee);
        open.push({
          bracket: c,
          takes: helper || keyword || (inside.takes && callee === undefined && (inside.bracket !== "{" || inside.variants)),
          variants: helper ? VARIANTS.test(callee) : inside.variants,
        });
      } else if (c === ")" || c === "]" || c === "}") {
        if (open.length > 1) open.pop();
      } else if (/[\w$]/.test(c)) {
        const word = /^[\w$]+/.exec(text.slice(i, Math.min(to, i + 200)))![0];
        const after = text.slice(i + word.length, i + word.length + 20).trimStart();
        // `{ active: on }` and `{ active }`.
        if (inside.bracket === "{" && inside.takes && !inside.variants && /[{,]$/.test(before) && /^[:,}]/.test(after)) this.words(word, i, kind);
        i += word.length - 1;
      }
    }
  }

  private template(seen: string, from: number, kind: NameKind, code: boolean, variants: boolean) {
    let shown = "";
    for (let i = 0; i < seen.length; i++) {
      if (!code || !seen.startsWith("${", i)) {
        shown += seen[i];
        continue;
      }
      const end = this.close(from + i + 1, from + seen.length) - from;
      this.code(from + i + 2, from + end, kind, variants);
      shown += HOLE.repeat(end + 1 - i);
      i = end;
    }
    this.words(shown, from, kind);
  }
}

// `className="…"`, `:class="…"`, `itemClass={…}` and `node.className = "…"`. `const id = "…"` is none.
const ATTRIBUTE = /(?<![\w$-])(:|v-bind:)?(class|className|[\w$]*ClassName|[\w$]+Class|id)(?:=|(?<=\.(?:className|id))\s*=\s*)(?=\\?["']|\{)/g;
const CALL = /(?<![\w$])(clsx|cn|cx|cc|ctl|classnames|classNames|twMerge|twJoin|cva|tv)\s*(?=\()/g;

const spaces = (text: string) => text.replace(/[^\n]/g, " ");

/** The names markup and scripts use. */
export function useNames(path: string, source: string): NamePlace[] {
  const text = SCRIPT.test(path)
    ? source.replace(/^[ \t]*(?:\/\/|\/?\*).*$/gm, spaces)
    : source.replace(/<!--[\s\S]*?-->|<style\b[\s\S]*?<\/style>/gi, spaces);
  const found = new Uses(text);
  for (const m of text.matchAll(ATTRIBUTE)) {
    const kind = m[2] === "id" ? "id" : "class";
    const at = m.index + m[0].length;
    if (text[at] === "{") {
      found.code(at + 1, found.close(at, text.length), kind);
      continue;
    }
    // Escaped quotes: markup inside a string.
    const quote = text[at] === "\\" ? text.slice(at, at + 2) : text[at];
    const start = at + quote.length;
    // A quote inside `<?= … ?>` does not end the value.
    let end = start;
    while (end < text.length && !text.startsWith(quote, end)) {
      const code = text.startsWith("<?", end) ? text.indexOf("?>", end) : -1;
      end = code < 0 ? end + 1 : code + 2;
    }
    if (m[1]) found.code(start, end, kind);
    else found.value(start, end, kind);
  }
  for (const m of text.matchAll(CALL)) {
    const at = m.index + m[0].length;
    found.code(at + 1, found.close(at, text.length), "class", VARIANTS.test(m[1]));
  }
  if (/\.svelte$/i.test(path)) {
    for (const m of text.matchAll(/(?<![\w-])class:([\w-]+)/g)) {
      found.places.set(m.index + 6, { name: m[1], kind: "class", from: m.index + 6, to: m.index + m[0].length });
    }
  }
  return [...found.places.values()].sort((a, b) => a.from - b.from);
}

export function namesIn(path: string, text: string): Names {
  if (SHEET.test(path)) {
    const uses = applied(text).flatMap(({ token, from }): NamePlace[] => {
      const part = classPart(token);
      const name = token.slice(part.from, part.to);
      return name ? [{ name, kind: "class", from: from + part.from, to: from + part.to }] : [];
    });
    return { rules: ruleNames(text), uses };
  }
  const sheets = PAGE.test(path) ? [...text.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/gi)] : [];
  return {
    rules: sheets.flatMap((m) => ruleNames(m[2], m.index + m[1].length)),
    uses: hasNames(path) ? useNames(path, text) : [],
  };
}

/** The name at a place, and whether it is written in a rule or in markup. */
export function nameAt({ rules, uses }: Names, offset: number): (NamePlace & { side: "rule" | "use" }) | undefined {
  const here = (place: NamePlace) => offset >= place.from && offset <= place.to;
  const rule = rules.find(here);
  if (rule) return { ...rule, side: "rule" };
  const use = uses.find(here);
  return use && { ...use, side: "use" };
}
