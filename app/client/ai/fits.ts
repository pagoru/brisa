/**
 * Cuts a model's answer where it leaves the gap it was asked to fill. A model goes on past the end of the block:
 * it closes what the text after the cursor already closes, and then repeats that text or makes up more.
 * It looks at brackets and indentation only, so it is the same for every language.
 */

const CLOSES: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

type Bracket = { at: number; char: string; indent: number };

const width = (line: string) => /^[ \t]*/.exec(line)![0].replace(/\t/g, "    ").length;

/** The brackets of `text` without a partner in it. What is in a comment, or in quotes that end on their line, does not count. */
function loose(text: string, firstIndent?: number) {
  const opened: Bracket[] = [];
  const closed: Bracket[] = [];
  let indent = firstIndent ?? width(text);
  const tokens = /\n|\/\/.*|\/\*[\s\S]*?\*\/|(["'`])(?:\\.|(?!\1)[^\\\n])*\1|[()[\]{}]/g;
  for (let m = tokens.exec(text); m; m = tokens.exec(text)) {
    const char = m[0];
    // The address in a string that is still open, as in "https://.
    if (char.startsWith("//") && text[m.index - 1] === ":") tokens.lastIndex = m.index + 2;
    else if (char === "\n") indent = width(text.slice(m.index + 1, m.index + 200));
    else if (char in CLOSES) {
      if (opened.at(-1)?.char === CLOSES[char]) opened.pop();
      else closed.push({ at: m.index, char, indent });
    } else if (char.length === 1) opened.push({ at: m.index, char, indent });
  }
  return { opened, closed };
}

/** How many of the brackets open at the cursor, from the innermost, nothing after it closes. */
function unclosed(opened: Bracket[], suffix: string, indent: number) {
  const [closer] = loose(suffix, indent).closed;
  const below = suffix.split("\n").slice(1).find((line) => line.trim());
  let count = 0;
  for (const { char, indent: at } of [...opened].reverse()) {
    // A block and what closes it start at the same column, and what is in it further in.
    if (closer ? CLOSES[closer.char] === char && at <= closer.indent : below !== undefined && at < width(below)) break;
    count++;
  }
  return count;
}

export function fitting(answer: string, prefix: string, suffix: string) {
  let text = answer;
  const line = prefix.slice(prefix.lastIndexOf("\n") + 1);
  const rest = suffix.split("\n")[0].trim();

  // In a string that is closed after the cursor, the answer ends where the string does.
  if (/^["'`]/.test(rest)) text = text.slice(0, new RegExp(`^(?:\\\\[\\s\\S]|[^\\\\${rest[0]}])*`).exec(text)![0].length);

  const { opened } = loose(prefix);
  let free = unclosed(opened, suffix, width(line));
  for (const { at, char } of loose(text).closed) {
    // One that closes nothing here is no bracket, as in `case a)` of a shell script.
    if (opened.at(-1)?.char !== CLOSES[char]) continue;
    opened.pop();
    if (free-- > 0) continue;
    text = text.slice(0, at);
    break;
  }

  // The next line of the file, with its indentation, means that the gap is over.
  const next = suffix.split("\n").slice(1).find((it) => it.trim())?.trimEnd();
  if (next && !rest) {
    const lines = text.split("\n");
    const again = lines.findIndex((it, i) => {
      const whole = (i ? it : line + it).trimEnd();
      return whole === next || whole.startsWith(`${next} //`);
    });
    if (again >= 0) text = lines.slice(0, again).join("\n");
  }
  return text;
}
