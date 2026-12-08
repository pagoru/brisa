/**
 * Reads a regular expression literal, for its colors and for the explanation on hover.
 * It expects a valid pattern; on a broken one the colors are a best guess.
 */

export type Kind =
  | "text"
  | "group"
  | "class"
  | "quantifier"
  | "anchor"
  | "escape"
  | "alternation"
  | "flag";

export type Token = { from: number; to: number; kind: Kind };

/** How to name something once, and several times: "a digit", "digits". */
type Noun = { one: string; many: string };

type Count = { from: number; to: number; min: number; max: number; lazy: boolean };

type Item = { from: number; to: number; count?: Count } & (
  | { type: "text"; text: string }
  | { type: "atom"; noun: Noun }
  | { type: "anchor"; text: string }
  | { type: "group"; label: string; body: Branch[] }
);

/** One side of a `|`. */
type Branch = { from: number; to: number; items: Item[] };

export type Regex = { tokens: Token[]; body: Branch[]; flags: string };

const plain = (text: string): Noun =>
  text === " " ? { one: "a space", many: "spaces" } : { one: `“${text}”`, many: `“${text}” characters` };

const named = (one: string, many: string): Noun => ({ one, many });

const CLASSES: Record<string, Noun> = {
  d: named("a digit", "digits"),
  D: named("a non-digit", "non-digits"),
  w: named("a letter, digit or _", "letters, digits or _"),
  W: named("a character that is not a letter, digit or _", "characters that are not letters, digits or _"),
  s: named("a whitespace character", "whitespace characters"),
  S: named("a non-whitespace character", "non-whitespace characters"),
};

const CONTROLS: Record<string, Noun> = {
  n: named("a line break", "line breaks"),
  r: named("a carriage return", "carriage returns"),
  t: named("a tab", "tabs"),
  f: named("a form feed", "form feeds"),
  v: named("a vertical tab", "vertical tabs"),
  0: named("a null character", "null characters"),
};

/** The same escapes as members of `[...]`. */
const MEMBERS: Record<string, string> = {
  d: "a digit",
  D: "a non-digit",
  w: "a letter, digit or _",
  W: "anything but letters, digits and _",
  s: "whitespace",
  S: "non-whitespace",
  n: "a line break",
  r: "a carriage return",
  t: "a tab",
  b: "a backspace",
};

const FLAGS: Record<string, string> = {
  d: "also report where each group starts and ends",
  g: "find every match, not only the first",
  i: "ignore upper and lower case",
  m: "^ and $ also match at each line",
  s: ". also matches line breaks",
  u: "read the text as Unicode characters",
  v: "Unicode, with set operations inside [ ]",
  y: "match only exactly where the last match ended",
};

const LOOKS: Record<string, string> = {
  "(?=": "only if followed by",
  "(?!": "only if not followed by",
  "(?<=": "only if preceded by",
  "(?<!": "only if not preceded by",
};

/** The length of the escape at `at`, backslash included. */
function escapeAt(source: string, at: number) {
  const rest = source.slice(at);
  const long = /^\\(?:u\{[\da-fA-F]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|c[a-zA-Z]|[pP]\{[^}]*\}|k<[^>]*>|[1-9]\d*)/.exec(rest);
  return long ? long[0].length : Math.min(2, rest.length);
}

/** `source` is the whole literal, slashes and flags included. */
export function parseRegex(source: string): Regex {
  const close = source.lastIndexOf("/");
  const end = close > 0 ? close : source.length;
  const flags = source.slice(end + 1);
  const tokens: Token[] = [];
  const names: string[] = [];
  let groups = 0;
  let at = 1;

  const token = (from: number, to: number, kind: Kind) => {
    const last = tokens[tokens.length - 1];
    if (last && last.to === from && last.kind === kind && kind === "text") last.to = to;
    else tokens.push({ from, to, kind });
  };

  function escape(): Item {
    const from = at;
    const length = escapeAt(source, at);
    const text = source.slice(from, (at = Math.min(from + length, end)));
    const letter = text[1] ?? "";
    const item = { from, to: at };
    if (letter === "b" || letter === "B") {
      token(from, at, "anchor");
      return { ...item, type: "anchor", text: letter === "b" ? "at the edge of a word" : "not at the edge of a word" };
    }
    if (CLASSES[letter]) {
      token(from, at, "class");
      return { ...item, type: "atom", noun: CLASSES[letter] };
    }
    if ((letter === "p" || letter === "P") && text.length > 2) {
      token(from, at, "class");
      const what = `${letter === "P" ? "not " : ""}in the Unicode set ${text.slice(3, -1)}`;
      return { ...item, type: "atom", noun: named(`a character ${what}`, `characters ${what}`) };
    }
    token(from, at, "escape");
    const reference = /^\\(?:k<(.*)>|([1-9]\d*))$/.exec(text);
    if (reference) {
      const group = reference[1] ? `“${reference[1]}”` : reference[2];
      return { ...item, type: "atom", noun: named(`the same text as group ${group}`, `copies of group ${group}`) };
    }
    if (CONTROLS[letter] && text.length === 2) return { ...item, type: "atom", noun: CONTROLS[letter] };
    if (text.length > 2) {
      const code = parseInt(text.replace(/^\\[ux]\{?|\}$/g, ""), 16);
      const shown = letter === "c" ? `Ctrl+${text[2].toUpperCase()}` : String.fromCodePoint(code <= 0x10ffff ? code : 0);
      return { ...item, type: "atom", noun: plain(shown) };
    }
    // An escaped sign stands for itself.
    return { ...item, type: "text", text: letter };
  }

  /** `[...]`, with the nested classes the `v` flag allows. */
  function set(): Item {
    const from = at;
    const negated = source[at + 1] === "^";
    token(at, (at += negated ? 2 : 1), "class");
    const members: string[] = [];
    const member = (): string | null => {
      const char = source[at];
      if (char === "\\") {
        const length = escapeAt(source, at);
        const text = source.slice(at, at + length);
        token(at, (at += length), MEMBERS[text[1]] || /[pP]/.test(text[1]) ? "class" : "escape");
        if (MEMBERS[text[1]]) return MEMBERS[text[1]];
        return length === 2 ? `“${text[1]}”` : text;
      }
      token(at, ++at, "text");
      return char === " " ? "a space" : `“${char}”`;
    };
    while (at < end && source[at] !== "]") {
      if (flags.includes("v") && source[at] === "[") {
        const inner = set();
        members.push(source.slice(inner.from, inner.to));
        continue;
      }
      let found = member()!;
      if (source[at] === "-" && at + 1 < end && source[at + 1] !== "]") {
        token(at, ++at, "class");
        const bare = (text: string) => text.replace(/^“(.*)”$/, "$1");
        found = `${bare(found)} to ${bare(member()!)}`;
      }
      members.push(found);
    }
    if (source[at] === "]") token(at, ++at, "class");
    const list = members.join(", ");
    const noun = !members.length
      ? negated ? named("any character", "characters") : named("nothing", "nothing")
      : negated
      ? named(`any character except ${list}`, `characters other than ${list}`)
      : members.length === 1
      ? named(`one of ${list}`, `characters from ${list}`)
      : named(`one of: ${list}`, `characters from: ${list}`);
    return { from, to: at, type: "atom", noun };
  }

  function group(): Item {
    const from = at;
    const open = /^\((?:\?(?:[:=!]|<[=!]|<[^>]*>|[ims-]+:))?/.exec(source.slice(at, end))![0];
    token(at, (at += open.length), "group");
    let label: string;
    if (open === "(") label = `capture group ${++groups}`;
    else if (open === "(?:") label = "group";
    else if (LOOKS[open]) label = LOOKS[open];
    else if (open.startsWith("(?<")) {
      names.push(open.slice(3, -1));
      label = `capture group ${++groups} “${open.slice(3, -1)}”`;
    } else label = `group with flags ${open.slice(2, -1)}`;
    const body = alternatives();
    if (source[at] === ")") token(at, ++at, "group");
    return { from, to: at, type: "group", label, body };
  }

  function quantifier(): Count | undefined {
    const found = /^(?:([*+?])|\{(\d+)(,(\d*))?\})(\??)/.exec(source.slice(at, end));
    if (!found) return;
    const [all, sign, low, comma, high, lazy] = found;
    const from = at;
    token(at, (at += all.length), "quantifier");
    const min = sign ? (sign === "+" ? 1 : 0) : Number(low);
    const max = sign ? (sign === "?" ? 1 : Infinity) : !comma ? min : high ? Number(high) : Infinity;
    return { from, to: at, min, max, lazy: !!lazy };
  }

  function atom(): Item {
    const char = source[at];
    if (char === "\\") return escape();
    if (char === "[") return set();
    if (char === "(") return group();
    const from = at++;
    if (char === "^" || char === "$") {
      token(from, at, "anchor");
      const unit = flags.includes("m") ? "a line" : "the text";
      return { from, to: at, type: "anchor", text: `${char === "^" ? "start" : "end"} of ${unit}` };
    }
    if (char === ".") {
      token(from, at, "class");
      const note = flags.includes("s") ? "" : " except a line break";
      return { from, to: at, type: "atom", noun: named(`any character${note}`, `characters${note && " (not line breaks)"}`) };
    }
    // A whole code point, so an emoji is not split in two.
    const whole = String.fromCodePoint(source.codePointAt(from)!);
    at = from + whole.length;
    token(from, at, "text");
    return { from, to: at, type: "text", text: whole };
  }

  function alternatives(): Branch[] {
    const branches: Branch[] = [{ from: at, to: at, items: [] }];
    while (at < end && source[at] !== ")") {
      const branch = branches[branches.length - 1];
      if (source[at] === "|") {
        branch.to = at;
        token(at, ++at, "alternation");
        branches.push({ from: at, to: at, items: [] });
        continue;
      }
      const item = atom();
      item.count = quantifier();
      if (item.count) item.to = item.count.to;
      const last = branch.items[branch.items.length - 1];
      // Plain characters read better as one word; a quantifier only covers the last one.
      if (item.type === "text" && !item.count && last?.type === "text" && !last.count) {
        last.text += item.text;
        last.to = item.to;
      } else branch.items.push(item);
      branch.to = at;
    }
    return branches;
  }

  const body = alternatives();
  // A stray `)` only happens in a broken pattern.
  while (at < end) {
    if (source[at] === ")") token(at, ++at, "group");
    else alternatives();
  }
  if (flags) token(end + 1, source.length, "flag");
  return { tokens, body, flags };
}

export type Step = { from: number; to: number; depth: number; text: string };

function counted(noun: Noun, count?: Count) {
  if (!count) return noun.one;
  const { min, max, lazy } = count;
  const text = min === 0 && max === Infinity
    ? `zero or more ${noun.many}`
    : min === 1 && max === Infinity
    ? `one or more ${noun.many}`
    : min === 0 && max === 1
    ? `optionally ${noun.one}`
    : min === max
    ? min === 1 ? noun.one : `exactly ${min} ${noun.many}`
    : max === Infinity
    ? `${min} or more ${noun.many}`
    : `${min} to ${max} ${noun.many}`;
  return lazy ? `${text}, as few as possible` : text;
}

/** How often a whole group repeats. */
function repeated({ min, max, lazy }: Count) {
  const text = min === 0 && max === Infinity
    ? "zero or more times"
    : min === 1 && max === Infinity
    ? "one or more times"
    : min === 0 && max === 1
    ? "optional"
    : min === max
    ? min === 1 ? "once" : `${min} times`
    : max === Infinity
    ? `${min} or more times`
    : `${min} to ${max} times`;
  return lazy ? `${text}, as few as possible` : text;
}

const phrase = (item: Exclude<Item, { type: "group" }>) => {
  if (item.type === "anchor") return item.text;
  if (item.type === "atom") return counted(item.noun, item.count);
  const single = [...item.text].length === 1;
  return counted(single ? plain(item.text) : named(`the text “${item.text}”`, "copies"), item.count);
};

/** The explanation, one step per part, in the order the pattern is matched. */
export function explain({ body, flags }: Regex, end: number): Step[] {
  const steps: Step[] = [];

  function branches(list: Branch[], depth: number) {
    if (list.length === 1) return list[0].items.forEach((item) => one(item, depth));
    list.forEach((branch, i) => {
      const word = i ? "or" : "either";
      const [only] = branch.items;
      if (branch.items.length === 1 && only.type !== "group") {
        return steps.push({ from: branch.from, to: branch.to, depth, text: `${word} ${phrase(only)}` });
      }
      const text = branch.items.length ? `${word}:` : `${word} nothing`;
      steps.push({ from: branch.from, to: branch.to, depth, text });
      branch.items.forEach((item) => one(item, depth + 1));
    });
  }

  function one(item: Item, depth: number) {
    const { from, to } = item;
    if (item.type !== "group") return void steps.push({ from, to, depth, text: phrase(item) });
    const label = item.count ? `${item.label}, ${repeated(item.count)}` : item.label;
    const [first] = item.body;
    const [only] = first.items;
    // A group around one simple thing fits on its own line.
    if (item.body.length === 1 && first.items.length === 1 && only.type !== "group") {
      return void steps.push({ from, to, depth, text: `${label}: ${phrase(only)}` });
    }
    steps.push({ from, to, depth, text: `${label}:` });
    branches(item.body, depth + 1);
  }

  branches(body, 0);
  [...flags].forEach((flag, i) => {
    const from = end - flags.length + i;
    steps.push({ from, to: from + 1, depth: 0, text: `flag ${flag}: ${FLAGS[flag] ?? "unknown"}` });
  });
  return steps;
}
