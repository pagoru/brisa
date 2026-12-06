/** Ranks project files against what is typed in "Go to file". */

/** Whether the letters of `query` appear in `text` in order. */
function inOrder(text: string, query: string) {
  let at = 0;
  for (const letter of query) {
    at = text.indexOf(letter, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/** Best first: name starts with, name contains, path contains, letters in order. */
export function searchFiles(files: string[], query: string, limit = 50) {
  const wanted = query.toLowerCase();
  const ranked: [number, string][] = [];
  for (const path of files) {
    const text = path.toLowerCase();
    const name = text.slice(text.lastIndexOf("/") + 1);
    const rank = name.startsWith(wanted)
      ? 0
      : name.includes(wanted)
      ? 1
      : text.includes(wanted)
      ? 2
      : inOrder(text, wanted)
      ? 3
      : -1;
    if (rank >= 0) ranked.push([rank, path]);
  }
  ranked.sort(([a, x], [b, y]) => a - b || x.length - y.length || x.localeCompare(y));
  return ranked.slice(0, limit).map(([, path]) => path);
}
