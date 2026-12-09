/** Pure indentation helpers shared by guides, paste and block moves. Columns count a tab as `tab` columns. */

export function indentColumns(line: string, tab: number): number {
  let cols = 0;
  for (const ch of line) {
    if (ch === " ") cols++;
    else if (ch === "\t") cols += tab - (cols % tab);
    else break;
  }
  return cols;
}

export const isBlank = (line: string) => line.trim() === "";
export const startsWithCloser = (line: string) => /^\s*(?:[}\])]|<\/)/.test(line);

/** Whitespace for `cols` columns in the file's own style. */
export function whitespace(cols: number, unit: string, tab: number): string {
  if (cols <= 0) return "";
  if (unit.startsWith("\t")) return "\t".repeat(Math.floor(cols / tab)) + " ".repeat(cols % tab);
  return " ".repeat(cols);
}

/**
 * Re-indent pasted text. `target` is the indentation of the line it lands on, `before` the text
 * already in front of the caret on that line. Relative indentation inside the text is kept.
 */
export function reindent(text: string, before: string, lineIndent: string, unit: string, tab: number, tail = ""): string {
  const lines = text.split(/\r?\n/);
  if (lines.length < 2) return text;
  const cols = lines.map((l) => (isBlank(l) ? -1 : indentColumns(l, tab)));
  const rest = cols.slice(1).filter((c) => c >= 0);
  const base = cols[0] === 0 && !/^\s/.test(lines[0]) ? (rest.length ? Math.min(...rest) : 0) : Math.min(...cols.filter((c) => c >= 0));
  const target = indentColumns(lineIndent, tab);
  const out = lines.map((l, i) => {
    if (isBlank(l)) return i === lines.length - 1 && i > 0 && !isBlank(tail) ? whitespace(target, unit, tab) : "";
    const rel = i === 0 && cols[0] === 0 && base > 0 ? 0 : Math.max(0, cols[i] - base);
    const body = l.replace(/^[ \t]*/, "");
    if (i === 0) {
      // First line lands where the caret is: only add indentation when the caret sits in the margin.
      const pad = /^\s*$/.test(before) ? Math.max(0, target - indentColumns(before, tab)) : 0;
      return whitespace(pad + rel, unit, tab) + body;
    }
    return whitespace(target + rel, unit, tab) + body;
  });
  return out.join("\n");
}

/**
 * The block a line owns: itself, the deeper lines after it, and the closing line (`}`, `)`, `</x>`)
 * at its own indentation. Returns 0-based inclusive line indexes.
 */
export function blockAt(lines: string[], at: number, tab: number): [number, number] | undefined {
  if (isBlank(lines[at])) return undefined;
  const i = indentColumns(lines[at], tab);
  let end = at;
  for (let n = at + 1; n < lines.length; n++) {
    if (isBlank(lines[n])) continue;
    const c = indentColumns(lines[n], tab);
    if (c > i) end = n;
    else {
      if (c === i && startsWithCloser(lines[n]) && !startsWithCloser(lines[at])) end = n;
      break;
    }
  }
  return [at, end];
}

/** Start line of the sibling block above `at`, or undefined at the top of its parent. */
export function blockAbove(lines: string[], at: number, tab: number): [number, number] | undefined {
  const i = indentColumns(lines[at], tab);
  for (let n = at - 1; n >= 0; n--) {
    if (isBlank(lines[n])) continue;
    const c = indentColumns(lines[n], tab);
    if (c < i) return undefined;
    if (c === i && !startsWithCloser(lines[n])) return blockAt(lines, n, tab);
  }
  return undefined;
}

/** Swap the block at `at` with its sibling in `direction` (-1 up, 1 down). Lines are 0-based. */
export function moveBlock(lines: string[], at: number, direction: -1 | 1, tab: number): { first: number; last: number; text: string[]; start: number } | undefined {
  const mine = blockAt(lines, at, tab);
  if (!mine) return undefined;
  const i = indentColumns(lines[at], tab);
  let a: [number, number], b: [number, number];
  if (direction === 1) {
    let n = mine[1] + 1;
    while (n < lines.length && isBlank(lines[n])) n++;
    if (n >= lines.length || indentColumns(lines[n], tab) !== i || startsWithCloser(lines[n])) return undefined;
    const sibling = blockAt(lines, n, tab)!;
    a = mine;
    b = sibling;
  } else {
    const sibling = blockAbove(lines, at, tab);
    if (!sibling) return undefined;
    a = sibling;
    b = mine;
  }
  const gap = lines.slice(a[1] + 1, b[0]);
  const text = [...lines.slice(b[0], b[1] + 1), ...gap, ...lines.slice(a[0], a[1] + 1)];
  // Where the moved block starts inside the new text.
  const start = direction === 1 ? b[1] - b[0] + 1 + gap.length : 0;
  return { first: a[0], last: b[1], text, start };
}

/**
 * Lines (0-based, inclusive) that share the guide at `column`, around `at`: the run of lines
 * deeper than `column`, blanks included.
 */
export function guideRun(lines: string[], at: number, column: number, tab: number, limit = 5000): [number, number] {
  const inside = (n: number) => isBlank(lines[n]) || indentColumns(lines[n], tab) > column;
  let from = at;
  let steps = 0;
  while (from > 0 && inside(from - 1) && steps++ < limit) from--;
  let to = at;
  steps = 0;
  while (to < lines.length - 1 && inside(to + 1) && steps++ < limit) to++;
  return [from, to];
}
