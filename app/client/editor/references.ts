/** The files a line of code points at: imports in scripts and stylesheets. */

export type Reference = { from: number; to: number; spec: string };

export const isStylesheet = (path: string) => /\.(css|scss|sass|less)$/.test(path);

const SCRIPT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'`])([^"'`]+)\1/g;
const STYLE = /(?:@(?:import|use|forward)\s+(?:url\(\s*)?|\burl\(\s*)(["']?)([^"')\s;]+)\1/g;

/** The reference under a column of a line, if any. */
export function referenceAt(line: string, at: number, stylesheet: boolean): Reference | undefined {
  for (const match of line.matchAll(stylesheet ? STYLE : SCRIPT)) {
    const from = match.index + match[0].lastIndexOf(match[2]);
    const to = from + match[2].length;
    if (at >= from && at <= to) return { from, to, spec: match[2] };
  }
}

/** Files the type service does not follow, so they are found by their path. */
export const isAsset = (spec: string) =>
  /\.(css|scss|sass|less|svg|png|jpe?g|gif|webp|avif|ico|jsonc?|md|html|txt|ya?ml|toml|woff2?|wasm)([?#].*)?$/i.test(spec);

function join(folder: string, path: string) {
  const parts = folder.split("/");
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** Where the file a reference names could be, best guess first. */
export function candidates(root: string, from: string, spec: string): string[] {
  // `data:` and web addresses are not files; `?raw` and `#icon` are not part of the name.
  const path = /^[a-z][\w+.-]*:|^\/\//i.test(spec) ? "" : spec.replace(/[?#].*$/, "");
  if (!path) return [];
  // From the web root of the project.
  if (path.startsWith("/")) return [join(root, `public${path}`), join(root, path)];
  const folder = folderOf(from);
  const found = [join(folder, path)];
  if (/\.(scss|sass)$/.test(from)) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    const base = join(folder, path.slice(0, -name.length));
    const extension = from.slice(from.lastIndexOf("."));
    found.push(`${found[0]}${extension}`, `${base}/_${name}${extension}`, `${found[0]}/_index${extension}`);
  }
  // A package, looked for in every node_modules on the way up to the project.
  if (!path.startsWith(".")) {
    for (let at = folder; at.startsWith(root); at = folderOf(at)) found.push(join(at, `node_modules/${path}`));
  }
  return found;
}
