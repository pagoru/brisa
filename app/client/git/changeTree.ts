import type { Change } from "./api";

type Row<T> =
  | { type: "folder"; path: string; name: string; depth: number; files: T[] }
  | { type: "file"; change: T; depth: number };

type Node<T> = { name: string; path: string; dirs: Map<string, Node<T>>; files: T[] };

const all = <T>(node: Node<T>): T[] => [...node.files, ...[...node.dirs.values()].flatMap(all)];

/**
 * Changed files, or others with a path, as a folder tree, folders first, each sorted by name. A folder holding only one
 * folder is joined with it (`a/b/c`), as in the file tree. Folders in `closed` hide their content.
 */
export function changeRows<T extends { path: string } = Change>(changes: T[], closed: ReadonlySet<string>): Row<T>[] {
  const root: Node<T> = { name: "", path: "", dirs: new Map(), files: [] };
  for (const change of changes) {
    const parts = change.path.split("/");
    let at = root;
    for (const name of parts.slice(0, -1)) {
      const path = at.path ? `${at.path}/${name}` : name;
      if (!at.dirs.has(name)) at.dirs.set(name, { name, path, dirs: new Map(), files: [] });
      at = at.dirs.get(name)!;
    }
    at.files.push(change);
  }
  const rows: Row<T>[] = [];
  const walk = (node: Node<T>, depth: number) => {
    const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
    for (let dir of dirs) {
      let name = dir.name;
      while (dir.files.length === 0 && dir.dirs.size === 1) {
        dir = [...dir.dirs.values()][0];
        name += `/${dir.name}`;
      }
      rows.push({ type: "folder", path: dir.path, name, depth, files: all(dir) });
      if (!closed.has(dir.path)) walk(dir, depth + 1);
    }
    for (const change of [...node.files].sort((a, b) => a.path.localeCompare(b.path))) {
      rows.push({ type: "file", change, depth });
    }
  };
  walk(root, 0);
  return rows;
}
