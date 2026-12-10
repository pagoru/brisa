/** The class names a project's own stylesheets declare, for `className` completion. Plain Node APIs, no Rust. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SKIP = new Set([
  "node_modules", ".git", ".idea", ".brisa", ".deno-types", "vendor", ".yarn", ".vite", "dist", "build", "out",
  "coverage", "target", ".next", ".nuxt", ".svelte-kit", ".turbo", ".cache",
]);
export const STYLE = /\.(css|scss|sass|less|styl|stylus|pcss|postcss)$/i;
const MODULE = /\.module\.[a-z]+$/i;
/** Bigger files are generated bundles, not sources. */
const MAX_BYTES = 1_000_000;
const MAX_FILES = 4000;

export type Sheet = {
  file: string;
  /** `*.module.css` and friends: their classes are used through the import, not in a string. */
  module: boolean;
  classes: string[];
  /** `@import "tailwindcss"`: the entry of a Tailwind v4 setup. */
  tailwindEntry: boolean;
  /** `@tailwind base;`, as Tailwind v3 uses. */
  tailwindDirective: boolean;
};

/** Everything before a `{` that holds a selector, with the declaration body when it has no nested rules. */
export type Rule = { selector: string; body: string };

/** Drops comments and strings, keeping the length so offsets stay true. */
function blank(text: string) {
  const out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
  return out
    .replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, (m) => " ".repeat(m.length))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) => lead + " ".repeat(m.length - lead.length));
}

/** The `.name` parts of a selector. A dot after a digit is a decimal, not a class. */
export function classesIn(selector: string) {
  const found: string[] = [];
  for (const m of selector.matchAll(/(?<![\d])\.(-?[_a-zA-Z -￿][\w -￿-]*)/g)) found.push(m[1]);
  return found;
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
      const rule = { selector: clean.slice(start, i).trim(), body: "" };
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

/** The class names a stylesheet declares, in order of first use. */
export function classesOf(text: string) {
  const names = new Set<string>();
  for (const { selector } of rules(text)) {
    if (selector.startsWith("@")) continue;
    for (const name of classesIn(selector)) names.add(name);
  }
  return [...names];
}

/** The rules that mention a class, as written, for the completion's detail. */
export function ruleText(text: string, name: string, limit = 700) {
  const wanted = new RegExp(`(?<![\\d])\\.${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`);
  const shown: string[] = [];
  for (const { selector, body } of rules(text)) {
    if (selector.startsWith("@") || !wanted.test(selector) || /[{}]/.test(body)) continue;
    const lines = body.split(/;\s*/).map((l) => l.trim()).filter(Boolean);
    shown.push(`${selector.replace(/\s+/g, " ")} {\n${lines.map((l) => `  ${l};`).join("\n")}\n}`);
  }
  const joined = shown.join("\n\n");
  return joined.length > limit ? `${joined.slice(0, limit)}…` : joined;
}

/** Every stylesheet of a project, parsed once and again only after the files change. */
export class Stylesheets {
  private files: string[] | undefined;
  private parsed = new Map<string, { stamp: string; sheet: Sheet }>();
  /** Bumps when a refresh found something different. */
  generation = 0;

  constructor(private root: string) {}

  /** The folder changed: list it again and look for edited files on the next use. */
  refresh() {
    this.files = undefined;
  }

  private walk(dir: string, found: string[]) {
    if (found.length >= MAX_FILES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) this.walk(join(dir, e.name), found);
      } else if (STYLE.test(e.name)) found.push(join(dir, e.name));
    }
  }

  /** All sheets, with the classes of each. Cheap after the first call. */
  all(): Sheet[] {
    if (!this.files) {
      this.files = [];
      this.walk(this.root, this.files);
      const gone = new Set(this.parsed.keys());
      let changed = false;
      for (const file of this.files) {
        gone.delete(file);
        let stamp = "";
        try {
          const { mtimeMs, size } = statSync(file);
          if (size > MAX_BYTES) continue;
          stamp = `${mtimeMs}:${size}`;
        } catch {
          continue;
        }
        if (this.parsed.get(file)?.stamp === stamp) continue;
        let text = "";
        try {
          text = readFileSync(file, "utf8");
        } catch { /* unreadable: no classes */ }
        this.parsed.set(file, {
          stamp,
          sheet: {
            file,
            module: MODULE.test(file),
            classes: classesOf(text),
            tailwindEntry: /@import\s+(?:url\(\s*)?["']tailwindcss(?:["'/])/.test(text),
            tailwindDirective: /@tailwind\s+(?:base|components|utilities)/.test(text),
          },
        });
        changed = true;
      }
      for (const file of gone) {
        this.parsed.delete(file);
        changed = true;
      }
      if (changed) this.generation++;
    }
    return this.files.flatMap((f) => this.parsed.get(f)?.sheet ?? []);
  }
}
