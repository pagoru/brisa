/** Turns the flat list of an archive's entries into folders and files. */

export type Item = { index: number; name: string; size: number; dir: boolean };

export type Node = {
  /** Unique within the archive. */
  key: string;
  name: string;
  /** A folder's size is that of everything in it. */
  size: number;
  /** The file's entry; folders have none. */
  item?: Item;
  children: Node[];
};

const ARCHIVE = /\.(zip|jar|war|ear|apk|aar|ipa|whl|vsix|xpi|nupkg|docx|xlsx|pptx|odt|ods|odp|epub|crate|tar|tar\.gz|tgz)$/i;

export const isArchive = (path: string) => ARCHIVE.test(path);

export function buildTree(items: Item[]): Node {
  const root: Node = { key: "", name: "", size: 0, children: [] };
  const folders = new Map<string, Node>();
  for (const item of items) {
    const parts = item.name.split("/").filter((part) => part && part !== ".");
    // Many archives name only their files, so folders come from the paths.
    const file = item.dir ? undefined : parts.pop();
    let parent = root;
    let key = "";
    root.size += file === undefined ? 0 : item.size;
    for (const name of parts) {
      key += `${name}/`;
      let folder = folders.get(key);
      if (!folder) {
        folders.set(key, (folder = { key, name, size: 0, children: [] }));
        parent.children.push(folder);
      }
      folder.size += file === undefined ? 0 : item.size;
      parent = folder;
    }
    if (file !== undefined) parent.children.push({ key: `${item.index}`, name: file, size: item.size, item, children: [] });
  }
  sort(root);
  return root;
}

/** Folders first, then by name, as in the project tree. */
function sort(node: Node) {
  node.children.sort((a, b) =>
    Number(!!a.item) - Number(!!b.item) || a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  );
  node.children.forEach(sort);
}

export const countFiles = (node: Node): number =>
  node.item ? 1 : node.children.reduce((sum, child) => sum + countFiles(child), 0);

/** The folders to open at first: down the chain for as long as there is only one thing to see. */
export function openAtFirst(root: Node): string[] {
  const keys: string[] = [];
  for (let node = root; node.children.length === 1 && !node.children[0].item; node = node.children[0]) {
    keys.push(node.children[0].key);
  }
  return keys;
}

export function formatSize(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** The bytes as text, or `null` when they are not UTF-8 text. */
export function asText(bytes: ArrayBuffer): string | null {
  if (new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 8000)).includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
