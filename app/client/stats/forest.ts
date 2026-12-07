/**
 * Where the replay puts things. A folder is a circle: its own files in a spiral at the middle,
 * its subfolders packed around them.
 */

export type Spot = { x: number; y: number };
/** `x`, `y` is where its files gather; its circle of `radius` is around `middle`. */
export type Folder = { path: string; x: number; y: number; radius: number; middle: Spot; parent?: Folder };

type Node = { path: string; files: number[]; folders: Map<string, Node> };

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const DOT = 9;

/** `center` is where the folder's own files are, from the middle of its circle. */
type Placed = { radius: number; center: Spot; files: [number, Spot][]; folders: { node: Placed; at: Spot }[]; path: string };

export function layout(paths: string[], live: Iterable<number>) {
  const root: Node = { path: "", files: [], folders: new Map() };
  for (const id of live) {
    const parts = paths[id].split("/");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let next = node.folders.get(part);
      if (!next) node.folders.set(part, (next = { path: `${node.path}${part}/`, files: [], folders: new Map() }));
      node = next;
    }
    node.files.push(id);
  }

  const files = new Map<number, Spot & { folder: Folder }>();
  const folders: Folder[] = [];
  const place = (placed: Placed, middle: Spot, parent?: Folder) => {
    const at = { x: middle.x + placed.center.x, y: middle.y + placed.center.y };
    const folder: Folder = { path: placed.path, ...at, radius: placed.radius, middle, parent };
    folders.push(folder);
    for (const [id, spot] of placed.files) files.set(id, { x: at.x + spot.x, y: at.y + spot.y, folder });
    for (const child of placed.folders) place(child.node, { x: middle.x + child.at.x, y: middle.y + child.at.y }, folder);
  };
  const whole = pack(root);
  place(whole, { x: 0, y: 0 });
  return { files, folders, radius: whole.radius };
}

function pack(node: Node): Placed {
  // By number, which is the order files first appeared: new ones go on the outside.
  const files = node.files.sort((a, b) => a - b).map((id, i): [number, Spot] => {
    const distance = DOT * Math.sqrt(i);
    return [id, { x: distance * Math.cos(i * GOLDEN), y: distance * Math.sin(i * GOLDEN) }];
  });
  const core = files.length ? DOT * Math.sqrt(files.length) : 0;
  const taken = files.length ? [{ x: 0, y: 0, radius: core }] : [];
  const folders = [...node.folders.keys()].sort().map((name) => {
    const child = pack(node.folders.get(name)!);
    // Walk outward on a spiral to the first free spot.
    let angle = 0;
    let at = { x: 0, y: 0 };
    for (let tries = 0; tries < 4000; tries++) {
      const distance = angle * 4;
      at = { x: distance * Math.cos(angle), y: distance * Math.sin(angle) };
      if (taken.every((o) => Math.hypot(o.x - at.x, o.y - at.y) >= o.radius + child.radius + DOT)) break;
      angle += 0.35;
    }
    taken.push({ ...at, radius: child.radius });
    return { node: child, at };
  });

  // Center the circle on what is in it, so folders sit close together.
  const middle = (from: number[], to: number[]) => (from.length ? (Math.min(...from) + Math.max(...to)) / 2 : 0);
  const x = middle(taken.map((o) => o.x - o.radius), taken.map((o) => o.x + o.radius));
  const y = middle(taken.map((o) => o.y - o.radius), taken.map((o) => o.y + o.radius));
  const radius = Math.max(0, ...taken.map((o) => Math.hypot(o.x - x, o.y - y) + o.radius));
  const center = { x: -x, y: -y };
  for (const child of folders) child.at = { x: child.at.x - x, y: child.at.y - y };
  return { path: node.path, radius: radius + DOT / 2, center, files, folders };
}
