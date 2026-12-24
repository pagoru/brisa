/** File patterns: `*` stays in a folder, `**` goes to any depth, and `{a,b}` is either. */
const known = new Map<string, RegExp>();

export function globPattern(pattern: string): RegExp {
  let found = known.get(pattern);
  if (!found) {
    const text = pattern
      .replace(/^\.\//, "")
      .replace(/[.+^$()|[\]\\]/g, "\\$&")
      .replace(/\{([^{}]*)\}/g, (_, list: string) => `(?:${list.split(",").join("|")})`)
      .replace(/\*\*\/|\*\*|\*|\?/g, (sign) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*" })[sign] ?? "[^/]");
    known.set(pattern, found = new RegExp(`^${text}$`));
  }
  return found;
}

/** Without a `/`, the pattern is for the name of the file, wherever it is. */
export const matchesGlob = (path: string, pattern: string) =>
  globPattern(pattern).test(pattern.includes("/") || pattern === "**" ? path : path.slice(path.lastIndexOf("/") + 1));
