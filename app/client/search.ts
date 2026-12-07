/** Fuzzy ranking for "Go to file", as in WebStorm. */

/** Whether the letters of `query` appear in `text` in order. */
function inOrder(text: string, query: string) {
  let at = 0;
  for (const letter of query) {
    at = text.indexOf(letter, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/** Start of the path, of a folder or name, or of a word inside a name (`-`, `_`, `.`, camelCase). */
function startsWord(path: string, at: number) {
  if (at === 0 || "/-_. ".includes(path[at - 1])) return true;
  return path[at] !== path[at].toLowerCase() && path[at - 1] === path[at - 1].toLowerCase();
}

/**
 * The best way to find `wanted` (lower case) in `path`, from `from` on: a score and the positions used.
 * Letters score more when they follow each other or start a word.
 */
function align(path: string, text: string, wanted: string, from: number) {
  const width = text.length;
  let previous: number[] = [];
  const back: Int32Array[] = [];
  for (let i = 0; i < wanted.length; i++) {
    const scores = new Array<number>(width).fill(-Infinity);
    const came = new Int32Array(width).fill(-1);
    // The best score of the letter before, ending anywhere earlier than the one before this spot.
    let far = -Infinity;
    let farAt = -1;
    for (let at = from; at < width; at++) {
      if (i > 0 && at >= 2 && previous[at - 2] > far) far = previous[at - 2], farAt = at - 2;
      if (text[at] !== wanted[i]) continue;
      const bonus = startsWord(path, at) ? 8 : 0;
      if (i === 0) {
        scores[at] = bonus + (at === from ? 4 : 0);
        continue;
      }
      const next = at > 0 ? previous[at - 1] + 6 : -Infinity;
      const gap = far - 2;
      if (next >= gap) scores[at] = next + bonus, came[at] = at - 1;
      else scores[at] = gap + bonus, came[at] = farAt;
    }
    previous = scores;
    back.push(came);
  }
  let end = -1;
  for (let at = from; at < width; at++) if (previous[at] > (previous[end] ?? -Infinity)) end = at;
  if (end < 0) return;
  const score = previous[end];
  const positions: number[] = [];
  for (let i = wanted.length - 1, at = end; i >= 0; at = back[i--][at]) positions.unshift(at);
  return { score, positions };
}

export type Found = {
  path: string;
  /** Matched letters of the file name. */
  marks: number[];
  /** From a query like `name:12` or `name:12:3`. */
  line?: number;
  column: number;
};

/** Best first. A match inside the file name beats one that needs the folders too. */
export function searchFiles(files: string[], query: string, limit = 50): Found[] {
  const [, name, line, column] = /^(.*?)(?::(\d*))?(?::(\d*))?$/.exec(query.replace(/\s+/g, ""))!;
  const wanted = name.toLowerCase();
  const jump = { line: line ? Number(line) : undefined, column: column ? Math.max(0, Number(column) - 1) : 0 };

  const ranked: [number, string, number[]][] = [];
  for (const path of files) {
    if (!wanted) {
      ranked.push([0, path, []]);
      continue;
    }
    const text = path.toLowerCase();
    if (!inOrder(text, wanted)) continue;
    const slash = text.lastIndexOf("/") + 1;
    const file = text.slice(slash);
    const inName = !wanted.includes("/") && inOrder(file, wanted);
    const found = align(path, text, wanted, inName ? slash : 0);
    if (!found) continue;
    let score = found.score;
    if (inName) {
      score += 1000;
      if (file === wanted || file.slice(0, file.lastIndexOf(".")) === wanted) score += 300;
      else if (file.startsWith(wanted)) score += 200;
      else if (file.includes(wanted)) score += 100;
    } else if (text.includes(wanted)) score += 100;
    ranked.push([score, path, found.positions.filter((at) => at >= slash).map((at) => at - slash)]);
  }
  ranked.sort(([a, x], [b, y]) => b - a || x.length - y.length || x.localeCompare(y));
  return ranked.slice(0, limit).map(([, path, marks]) => ({ path, marks, ...jump }));
}
