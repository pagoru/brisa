/**
 * The TODO comments of each project, by file. The core says which files may have one; those are read and scanned
 * here, one at a time and never while typing. Open editors report their own text, so the list follows it.
 */
import { useEffect, useSyncExternalStore } from "react";
import { invoke } from "@brisa/parts/invoke";
import { readFile } from "@brisa/parts/backend";
import { whenIdle, whenQuiet } from "@brisa/parts/typing";
import { scanTodos, type Todo } from "./scan";

type Found = { files: { path: string; stamp: string }[]; open: string[] };
type State = {
  /** What the disk holds, by path. */
  disk: Map<string, { stamp: string; todos: Todo[] }>;
  /** Open files that belong to the project: a library or an ignored file is colored but not listed. */
  own: Set<string>;
  shown: { files: ReadonlyMap<string, Todo[]>; ready: boolean };
  users: number;
  /** A pass is running; `again` asks for one more after it. */
  running: boolean;
  again: boolean;
};

const states = new Map<string, State>();
const listeners = new Set<() => void>();
/** Open editors, by path. `owner` is the editor that spoke last, as a file may be open twice. */
const editors = new Map<string, { owner: unknown; todos: Todo[] }>();
/** How often the list grows while a project is read for the first time. */
const SHOW_MS = 250;
const NOTHING: State["shown"] = { files: new Map(), ready: false };

const inside = (root: string, path: string) => path.startsWith(`${root}/`);

function publish(state: State, ready = state.shown.ready) {
  const files = new Map<string, Todo[]>();
  for (const [path, { todos }] of state.disk) if (todos.length) files.set(path, todos);
  for (const path of state.own) {
    const todos = editors.get(path)?.todos;
    if (todos?.length) files.set(path, todos);
    else if (todos) files.delete(path);
  }
  state.shown = { files, ready };
  listeners.forEach((listener) => listener());
}

async function pass(root: string, state: State) {
  const open = [...editors.keys()].filter((path) => inside(root, path)).map((path) => path.slice(root.length + 1));
  const found = await invoke<Found>("todo_files", { root, open });
  const listed = new Set(found.files.map((f) => `${root}/${f.path}`));
  for (const path of state.disk.keys()) if (!listed.has(path)) state.disk.delete(path);
  state.own = new Set(found.open.map((path) => `${root}/${path}`));
  let shown = Date.now();
  for (const { path: name, stamp } of found.files) {
    const path = `${root}/${name}`;
    if (state.disk.get(path)?.stamp === stamp) continue;
    await whenIdle();
    if (!state.users) return;
    try {
      state.disk.set(path, { stamp, todos: scanTodos(path, await readFile(path)) });
    } catch {
      state.disk.delete(path);
    }
    if (Date.now() - shown < SHOW_MS) continue;
    publish(state);
    // Lets a frame through.
    await new Promise((done) => setTimeout(done, 5));
    shown = Date.now();
  }
  publish(state, true);
}

async function refresh(root: string) {
  const state = states.get(root);
  if (!state?.users) return;
  if (state.running) return void (state.again = true);
  state.running = true;
  try {
    do {
      state.again = false;
      await pass(root, state);
    } while (state.again && state.users);
  } catch (error) {
    console.warn("Could not look for TODO comments", error);
    publish(state, true);
  } finally {
    state.running = false;
    // Closed and opened again during the pass.
    if (state.again) void refresh(root);
  }
}

const refreshSoon = (root: string) => whenQuiet(`todo:${root}`, () => void refresh(root));

/** Reads the projects whose card is in sight again when one of these editors came or went. */
function changed(path: string, reread: boolean) {
  for (const [root, state] of states) {
    if (!state.users || !inside(root, path)) continue;
    if (reread) refreshSoon(root);
    else if (state.own.has(path)) publish(state);
  }
}

/** The comments of a file open in an editor, as they are now. */
export function setOpen(owner: unknown, path: string, todos: Todo[]) {
  const known = editors.has(path);
  editors.set(path, { owner, todos });
  changed(path, !known);
}

export function dropOpen(owner: unknown, path: string) {
  if (editors.get(path)?.owner !== owner) return;
  editors.delete(path);
  changed(path, true);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** `ready` is false until the project was read once. Nothing is read while no card is in sight. */
export function useTodos(root: string, visible: boolean) {
  useEffect(() => {
    if (!visible) return;
    let state = states.get(root);
    if (!state) states.set(root, (state = { disk: new Map(), own: new Set(), shown: NOTHING, users: 0, running: false, again: false }));
    state.users++;
    void refresh(root);
    const onFiles = (e: Event) => {
      if ((e as CustomEvent).detail === root && !(e as Event & { gitOnly?: boolean }).gitOnly) refreshSoon(root);
    };
    window.addEventListener("brisa:fs", onFiles);
    return () => {
      state.users--;
      window.removeEventListener("brisa:fs", onFiles);
    };
  }, [root, visible]);
  return useSyncExternalStore(subscribe, () => states.get(root)?.shown ?? NOTHING);
}
