/** Running requests, and what each project's HTTP card shows. */
import { useSyncExternalStore } from "react";
import { readFile } from "../backend";
import { httpCancel, httpClear, httpHistory, httpLoad, httpSend, type Entry, type Result } from "./api";
import { parseHttp, requestAt, type HttpFile, type Parsed } from "./parse";
import {
  build, curl, ENV_FILES, environment, environmentNames, fromResponse, mergeEnvironments, placeholders, REFERENCE,
  resolvePath, templateFiles, type Environments, type Outgoing, type Previous,
} from "./variables";

export type Tab = "body" | "headers" | "raw" | "request" | "history";

export type State = {
  shown?: Result;
  /** The request on its way, which the card waits for. */
  pending?: { key: string; label: string };
  /** Why nothing could be sent. */
  error?: string;
  history: Entry[];
  tab: Tab;
};

const states = new Map<string, State>();
const listeners = new Set<() => void>();
const empty: State = { history: [], tab: "body" };

const read = (root: string) => states.get(root) ?? empty;

export function update(root: string, change: Partial<State>) {
  states.set(root, { ...read(root), ...change });
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useHttp = (root: string) => useSyncExternalStore(subscribe, () => read(root));

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"));

/** The environment files from the project's folder down to the file's, nearer ones winning. */
export async function environments(root: string, path: string): Promise<Environments> {
  const folders = [folderOf(path)];
  while (folders[0] !== root && folders[0].startsWith(`${root}/`)) folders.unshift(folderOf(folders[0]));
  const paths = folders.flatMap((folder) => ENV_FILES.map((name) => `${folder}/${name}`));
  const texts = await Promise.all(paths.map((p) => readFile(p).catch(() => null)));
  return mergeEnvironments(paths.flatMap((p, i) => (texts[i] === null ? [] : [{ path: p, text: texts[i]! }])));
}

const chosenKey = (root: string) => `brisa.httpEnvironment:${root}`;

/** The picked environment. Until one is picked, a project's only one is used. */
export function chosenEnvironment(root: string, names: string[]) {
  const stored = localStorage.getItem(chosenKey(root));
  if (stored !== null && (stored === "" || names.includes(stored))) return stored;
  return names.length === 1 ? names[0] : "";
}

/** Sent when an environment is picked. */
export const CHOSEN = "brisa:http-environment";

export function chooseEnvironment(root: string, name: string) {
  localStorage.setItem(chosenKey(root), name);
  window.dispatchEvent(new Event(CHOSEN));
}

/** The last response of each named request, also the ones that are not kept. */
const answered = new Map<string, Previous>();

const asPrevious = ({ entry, body }: Result): Previous => ({
  headers: entry.response!.headers,
  body: new TextDecoder().decode(body),
});

async function previousResponse(root: string, file: string, name: string): Promise<Previous | undefined> {
  const found = answered.get(`${file}\n${name}`);
  if (found) return found;
  const entry = (await httpHistory(root)).find((e) => e.file === file && e.name === name && e.response);
  return entry && asPrevious(await httpLoad(root, entry.id));
}

/** Fills the variables of a parsed request. */
async function prepare(root: string, path: string, file: HttpFile, request: Parsed): Promise<Outgoing> {
  const all = await environments(root, path);
  const values: Record<string, string> = {
    ...environment(all, chosenEnvironment(root, environmentNames(all))),
    ...file.variables,
  };
  const folder = folderOf(path);
  const files: Record<string, string> = {};
  for (const name of templateFiles(request)) files[name] = await readFile(resolvePath(folder, name));
  const texts = [request.url, ...request.headers.map(([, v]) => v), ...request.body, ...Object.values(files)];
  // Variables may point at other responses, so those are fetched first.
  const names = placeholders([...texts, ...Object.values(values)]);
  const references: Record<string, string> = {};
  for (const name of names) {
    const found = REFERENCE.exec(name);
    if (!found) continue;
    const previous = await previousResponse(root, path, found[1]);
    const value = previous && fromResponse(previous, found[2], found[3]);
    if (value !== undefined) references[name] = value;
  }
  return build(request, (name) => references[name] ?? values[name], folder, files);
}

/** Plugins may change what goes out. */
export const waysOut = Object.assign(async (root: string, request: Outgoing) => {
  let now = request;
  for (const change of waysOut.all) now = await change(root, now);
  return now;
}, { all: new Set<(root: string, request: Outgoing) => Promise<Outgoing>>() });

/** The request whose block holds `line`, ready to be sent. */
export async function prepareAt(root: string, path: string, text: string, line: number) {
  const { file, request } = await find(path, text, line);
  return prepare(root, path, file, request);
}

async function find(path: string, text: string, line: number) {
  const file = parseHttp(text);
  const request = requestAt(file, line);
  if (!request) throw new Error("There is no request on this line");
  return { file, request };
}

export async function asCurl(root: string, path: string, text: string, line: number) {
  const { file, request } = await find(path, text, line);
  return curl(await prepare(root, path, file, request));
}

/** Runs the request whose block holds `line`, from the editor's text. */
export async function runRequest(root: string, path: string, text: string, line: number) {
  try {
    const { file, request } = await find(path, text, line);
    const outgoing = await prepare(root, path, file, request);
    await send(root, path, request.name, !request.noLog, outgoing);
  } catch (e) {
    update(root, { error: e instanceof Error ? e.message : String(e), shown: undefined, pending: undefined, tab: "body" });
  }
}

export async function send(root: string, file: string, name: string, log: boolean, request: Outgoing) {
  const key = crypto.randomUUID();
  update(root, { pending: { key, label: `${request.method} ${request.url}` }, error: undefined, tab: "body" });
  const latest = () => read(root).pending?.key === key;
  try {
    const result = await httpSend({ root, key, file, name, log, request: await waysOut(root, request) });
    if (name && result.entry.response) answered.set(`${file}\n${name}`, asPrevious(result));
    // A request run later has the card; this one is only in the history.
    if (latest()) update(root, { shown: result, pending: undefined });
  } catch (e) {
    if (latest()) update(root, { error: String(e), shown: undefined, pending: undefined });
  }
  await refresh(root);
}

export function cancel(root: string) {
  const { pending } = read(root);
  if (pending) httpCancel(pending.key);
}

export const refresh = (root: string) =>
  httpHistory(root).then((history) => update(root, { history }), (e) => update(root, { error: String(e) }));

export const open = (root: string, id: string) =>
  httpLoad(root, id).then(
    (shown) => update(root, { shown, error: undefined, pending: undefined, tab: "body" }),
    (e) => update(root, { error: String(e) }),
  );

export async function clearHistory(root: string) {
  await httpClear(root);
  answered.clear();
  update(root, { history: [], shown: undefined, error: undefined });
}
