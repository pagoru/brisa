/** Finds the TODO and FIXME comments of a file, by the comment syntax of its language. */

export type Todo = {
  word: "TODO" | "FIXME";
  /** The name in `TODO(ann)`. */
  who: string;
  /** With the deeper indented lines after it, joined. */
  text: string;
  /** From 1, and from 0: where the word is. */
  line: number;
  column: number;
  /** The parts of the document to color: one per line. */
  marks: { from: number; to: number }[];
};

const DOUBLE = String.raw`"(?:\\.|[^"\\\n])*"`;
const SINGLE = String.raw`'(?:\\.|[^'\\\n])*'`;
const TEMPLATE = "`(?:\\\\.|[^`\\\\])*`";
const TRIPLE = String.raw`"""[\s\S]*?"""|'''[\s\S]*?'''`;
// Only where a value may start, or it is a division.
const REGEX = String.raw`(?<=[=(,:;!&|?{}\[\n]\s*)\/(?![*\/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\/\\\n\[])+\/`;

const SLASHES = String.raw`\/\/[^\n]*`;
const STARS = String.raw`\/\*[\s\S]*?(?:\*\/|$)`;
// `$#` and `a#b` are no comments, and `#[` is a PHP attribute.
const HASH = String.raw`(?<![^\s;])#(?!\[)[^\n]*`;
const DASHES = String.raw`--[^\n]*`;
const LUA_BLOCK = String.raw`--\[\[[\s\S]*?(?:\]\]|$)`;
const MARKUP = String.raw`<!--[\s\S]*?(?:-->|$)`;

/** Strings are matched too, so a comment marker inside one is skipped. */
const syntax = (strings: string[], comments: string[]) =>
  new RegExp([...strings.map((s) => `(?:${s})`), `(?<comment>${comments.join("|")})`].join("|"), "g");

const QUOTES = [DOUBLE, SINGLE];
const LANGUAGES: [RegExp, RegExp][] = [
  [/\.[cm]?[jt]sx?$/, syntax([...QUOTES, TEMPLATE, REGEX], [SLASHES, STARS])],
  [/\.(jsonc|json5)$/, syntax([DOUBLE], [SLASHES, STARS])],
  [/\.(rs|go|java|kt|swift|c|h|cc|cpp|hpp|cs|dart)$/, syntax([DOUBLE], [SLASHES, STARS])],
  [/\.css$/, syntax(QUOTES, [STARS])],
  [/\.(scss|sass|less)$/, syntax(QUOTES, [SLASHES, STARS])],
  [/\.(php|phtml)$/, syntax(QUOTES, [SLASHES, HASH, STARS, MARKUP])],
  [/\.(html?|vue|svelte)$/, syntax(QUOTES, [SLASHES, STARS, MARKUP])],
  [/\.(md|mdx|xml|svg)$/, syntax([], [MARKUP])],
  [/\.sql$/, syntax(QUOTES, [DASHES, STARS])],
  [/\.lua$/, syntax(QUOTES, [LUA_BLOCK, DASHES])],
  [/\.py$/, syntax([TRIPLE, ...QUOTES], [HASH])],
  [/(\.(sh|bash|zsh|ya?ml|toml|rb|env|http|conf)|(^|\/)(\.env[^/]*|Dockerfile[^/]*|Makefile|\.[a-z]+ignore))$/, syntax(QUOTES, [HASH])],
];

const MARKER = /^\s*(?:\/\/[/!]*|\/\*+!?|\*(?!\/)|#+|--(?:\[\[)?|<!--)?\s*/;
const END = /\s*(?:\*+\/|-->|\]\])?\s*$/;
const WORD = /^(TODO|FIXME|@todo)(?![\w-])(?:\(([^)]*)\))?\s*:?\s*/;

/** Bigger files are data or bundles. The core leaves them out by the same limit. */
const LIMIT = 1_000_000;

export function scanTodos(path: string, doc: string): Todo[] {
  const language = LANGUAGES.find(([files]) => files.test(path))?.[1];
  // Most files have none, and this is far quicker.
  if (!language || doc.length > LIMIT || !/TODO|FIXME|@todo/.test(doc)) return [];
  const todos: Todo[] = [];
  let line = 1, start = 0, counted = 0;
  /** What the next line may continue. */
  let open: { todo: Todo; column: number; line: number } | undefined;

  for (const match of doc.matchAll(language)) {
    const comment = match.groups!.comment;
    if (!comment) continue;
    let from = match.index;
    for (const part of comment.split("\n")) {
      for (let at; (at = doc.indexOf("\n", counted)) >= 0 && at < from; counted = start = at + 1) line++;
      const marker = MARKER.exec(part)![0].length;
      const body = part.slice(marker).replace(END, "");
      const column = from - start + marker, begin = from + marker, end = begin + body.length;
      const word = WORD.exec(body);
      if (word) {
        const todo: Todo = { word: word[1] === "FIXME" ? "FIXME" : "TODO", who: word[2] ?? "", text: body.slice(word[0].length), line, column, marks: [{ from: begin, to: end }] };
        todos.push(todo);
        open = { todo, column, line };
      } else if (open && body && line === open.line + 1 && column > open.column && !doc.slice(start, from).trim()) {
        open.todo.text = `${open.todo.text} ${body}`.trim();
        open.todo.marks.push({ from: begin, to: end });
        open.line = line;
      } else open = undefined;
      from += part.length + 1;
    }
  }
  return todos;
}
