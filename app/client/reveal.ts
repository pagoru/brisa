/** The folders to expand to show `path` in the tree of `root`, outermost first. Undefined when it is not in it. */
export function foldersTo(root: string, path: string) {
  if (!path.startsWith(`${root}/`)) return;
  const names = path.slice(root.length + 1).split("/").slice(0, -1);
  return names.map((_, i) => `${root}/${names.slice(0, i + 1).join("/")}`);
}
