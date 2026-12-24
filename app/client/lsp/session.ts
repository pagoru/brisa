/** The language servers of each open project: started when it has their manifest, stopped when it closes. */
import { findManifests, phpPlace, sendLsp, startLsp, stopLsp, type Manifest } from "../backend";
import { startTask, type Handle } from "../background";
import { plainText } from "../errorMessage";
import { setFile } from "../problems/store";
import { keys, type Key } from "../settings/schema";
import { onSettings, setting } from "../settings/store";
import { forgetArrays } from "../php/arrays/service";
import { phpVersion } from "../php/container";
import { LspClient, REFRESH } from "./client";
import { toPath, toProblems, toUri, type LspDiagnostic } from "./convert";
import { servers, type Server } from "./servers";
import { TOKENS, type Legend } from "./tokens";

type Doc = Parameters<typeof toProblems>[1] & { toString(): string };
/** A file open in editors. Each gives its text; the last one opened counts. */
type Open = { version: number; sent?: string; docs: (() => Doc)[] };

/** What Settings shows. `unused` is a project without the language. */
export type Status = { state: "off" | "unused" | "starting" | "running" | "stopped"; reason?: string };

type Capabilities = {
  semanticTokensProvider?: { legend: Legend; full?: unknown };
  documentFormattingProvider?: unknown;
  documentRangeFormattingProvider?: unknown;
};

const statusWatchers = new Set<() => void>();
/** Calls `watcher` when a server starts, stops or is turned off. */
export const onStatus = (watcher: () => void) => {
  statusWatchers.add(watcher);
  return () => void statusWatchers.delete(watcher);
};

const enabled = (server: Server) => setting(`languages.${server.id}.enabled`);

class Session {
  status: Status = { state: "starting" };
  readonly client: LspClient;
  readonly ready: Promise<void>;
  readonly files = new Map<string, Open>();
  readonly found = new Map<string, LspDiagnostic[]>();
  /** How to read what it says of names, if it does. */
  legend?: Legend;
  /** Whether it formats a whole file, and a part of one. */
  formats = { file: false, range: false };
  private started = false;
  private phpVersion = "";
  private over = false;
  private progress = new Map<string | number, Handle>();

  constructor(readonly root: string, readonly server: Server, manifests: Manifest[]) {
    this.client = new LspClient(
      (message) => void sendLsp(root, server.id, message).catch(() => {}),
      (method, params) => this.notified(method, params),
      (section) => server.configuration?.(section, setting, this.phpVersion),
    );
    this.ready = this.start(manifests);
    // Whoever asks gets the error; here it is already shown as a failed task.
    this.ready.catch(() => {});
  }

  private async start(manifests: Manifest[]) {
    const { root, server, client } = this;
    const task = startTask(`Starting ${server.name}`, { key: `lsp:${server.id}:${root}`, retry: () => restart(root, server) });
    try {
      if (server.php && !setting("languages.php.version")) {
        const place = await phpPlace(root, root, "php", setting("languages.php.container")).catch(() => undefined);
        this.phpVersion = phpVersion(place?.version);
        if (this.over) throw new Error("");
      }
      await startLsp(root, server.id, setting(`languages.${server.id}.path`), (message) => this.over || client.receive(message), (error) => this.ended(error));
      const about = await client.request<{ capabilities?: Capabilities } | null>("initialize", {
        processId: null,
        rootUri: toUri(root),
        workspaceFolders: [{ uri: toUri(root), name: root.slice(root.lastIndexOf("/") + 1) }],
        initializationOptions: server.options(manifests, setting),
        capabilities: {
          general: { positionEncodings: ["utf-16"] },
          window: { workDoneProgress: true },
          workspace: { configuration: !!server.configuration, workspaceEdit: { documentChanges: true, resourceOperations: ["rename"] }, semanticTokens: { refreshSupport: true } },
          textDocument: {
            synchronization: { didSave: true },
            hover: { contentFormat: ["markdown", "plaintext"] },
            completion: { completionItem: { snippetSupport: false, documentationFormat: ["markdown", "plaintext"], labelDetailsSupport: true } },
            definition: { linkSupport: false },
            references: {},
            rename: { prepareSupport: true },
            publishDiagnostics: {},
            formatting: {},
            rangeFormatting: {},
            semanticTokens: TOKENS,
          },
        },
      });
      const names = about?.capabilities?.semanticTokensProvider;
      if (names?.full) this.legend = names.legend;
      const { documentFormattingProvider: file, documentRangeFormattingProvider: range } = about?.capabilities ?? {};
      this.formats = { file: !!file, range: !!range };
      client.notify("initialized", {});
      this.started = true;
      this.told({ state: "running" });
      for (const path of this.files.keys()) this.sync(path);
      named(root);
      task.done();
    } catch (e) {
      const reason = plainText(e instanceof Error ? e.message : String(e));
      if ((this.over && !reason) || (server.optional && reason.endsWith("was not found."))) task.done();
      else task.fail(`${server.name} did not start. ${server.install}\n${reason}`);
      this.ended(reason);
      throw new Error(`${server.name} is not running. ${server.install}`);
    }
  }

  private told(status: Status) {
    this.status = status;
    statusWatchers.forEach((watcher) => watcher());
  }

  /** The server process is gone, by itself or because the project closed. */
  ended(said: string) {
    if (this.over) return;
    const reason = plainText(said);
    this.over = true;
    this.told({ state: "stopped", reason });
    this.client.close(reason);
    for (const task of this.progress.values()) task.done();
    for (const path of this.found.keys()) setFile(this.root, path, []);
    this.found.clear();
    if (this.started && reason) {
      startTask(this.server.name, { key: `lsp:${this.server.id}:${this.root}`, retry: () => restart(this.root, this.server) })
        .fail(`${this.server.name} stopped.\n${reason}`);
    }
    changed(this.root);
  }

  private notified(method: string, params: any) {
    if (method === "textDocument/publishDiagnostics") {
      const path = toPath(params.uri);
      // Dependencies have problems of their own.
      if (!path.startsWith(`${this.root}/`)) return;
      this.found.set(path, params.diagnostics);
      setFile(this.root, path, toProblems(params.diagnostics, this.files.get(path)?.docs.at(-1)?.()));
      changed(this.root, path);
    } else if (method === REFRESH) named(this.root);
    else if (method === "$/progress") this.progressed(params.token, params.value);
  }

  private progressed(token: string | number, value: { kind: string; title?: string; message?: string; percentage?: number }) {
    if (value.kind === "begin") this.progress.set(token, startTask(`${this.server.name}: ${value.title}`, { key: `lsp:${this.root}:${token}` }));
    const task = this.progress.get(token);
    if (value.kind === "end") {
      task?.done();
      this.progress.delete(token);
    } else task?.update({ detail: value.message, ...(value.percentage === undefined ? {} : { done: value.percentage, total: 100 }) });
  }

  open(path: string, doc: () => Doc) {
    const file = this.files.get(path) ?? { version: 0, docs: [] };
    file.docs.push(doc);
    this.files.set(path, file);
    this.sync(path);
  }

  close(path: string, doc: () => Doc) {
    const file = this.files.get(path);
    if (!file) return;
    file.docs = file.docs.filter((d) => d !== doc);
    if (file.docs.length) return this.sync(path);
    this.files.delete(path);
    if (file.sent !== undefined) this.client.notify("textDocument/didClose", { textDocument: { uri: toUri(path) } });
  }

  /** Sends the text if the server has another one. Before every question, so the answer is about what is on screen. */
  sync(path: string) {
    const file = this.files.get(path);
    if (!this.started || !file) return;
    const text = file.docs.at(-1)!().toString();
    if (text === file.sent) return;
    const uri = toUri(path);
    if (file.sent === undefined) {
      this.client.notify("textDocument/didOpen", { textDocument: { uri, languageId: this.server.language, version: ++file.version, text } });
    } else this.client.notify("textDocument/didChange", { textDocument: { uri, version: ++file.version }, contentChanges: [{ text }] });
    file.sent = text;
  }

  saved(path: string) {
    if (!this.started || !this.files.has(path)) return;
    this.sync(path);
    this.client.notify("textDocument/didSave", { textDocument: { uri: toUri(path) } });
  }

  async ask<T>(path: string, method: string, params: object): Promise<T> {
    await this.ready;
    this.sync(path);
    return this.client.request<T>(method, { textDocument: { uri: toUri(path) }, ...params });
  }
}

/** By project and server. Unset entries are still looking for a manifest. */
const sessions = new Map<string, Map<Server, Session>>();
/** Files open in editors, also before there is a server. */
const waiting = new Map<string, Map<string, (() => Doc)[]>>();
const watchers = new Set<(root: string, path?: string) => void>();
const changed = (root: string, path?: string) => watchers.forEach((watcher) => watcher(root, path));

/** Called when the problems of `path` change, or of every file when there is none. */
export const onProblems = (watcher: (root: string, path?: string) => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

const nameWatchers = new Set<(root: string) => void>();
const named = (root: string) => nameWatchers.forEach((watcher) => watcher(root));
/** Called when a server of `root` can say what the names of its files are, or has learned more. */
export const onNames = (watcher: (root: string) => void) => {
  nameWatchers.add(watcher);
  return () => void nameWatchers.delete(watcher);
};

export const sessionOf = (root: string, server: Server) => sessions.get(root)?.get(server);

function begin(root: string, server: Server, manifests: Manifest[]) {
  const session = new Session(root, server, manifests);
  sessions.get(root)!.set(server, session);
  statusWatchers.forEach((watcher) => watcher());
  for (const [path, docs] of waiting.get(root) ?? []) if (server.handles(path)) docs.forEach((doc) => session.open(path, doc));
}

/** Starts the servers whose manifest the project has and that are not running yet. */
async function look(root: string) {
  const manifests = await findManifests(root).catch(() => []);
  const mine = sessions.get(root);
  // Closed meanwhile.
  if (!mine) return;
  for (const server of servers) {
    if (!mine.has(server) && enabled(server) && manifests.some((m) => server.manifests.includes(m.name))) begin(root, server, manifests);
  }
}

async function restart(root: string, server: Server) {
  const mine = sessions.get(root);
  if (!mine) return;
  mine.get(server)?.ended("");
  // Waits for the old one, which stays in the map so that nothing else starts a new one meanwhile.
  await stopLsp(root, server.id).catch(() => {});
  if (sessions.get(root) !== mine) return;
  // Another restart may have been faster.
  mine.get(server)?.ended("");
  mine.delete(server);
  statusWatchers.forEach((watcher) => watcher());
  await look(root);
}

const serverOf = (id: string) => servers.find((server) => server.id === id)!;
export const restartServer = (root: string, id: string) => restart(root, serverOf(id));

/** Stops the server of a language in every project of this window. It stays off until it is started again. */
export async function stopServer(id: string) {
  const server = serverOf(id);
  for (const [root, mine] of sessions) {
    mine.get(server)?.ended("");
    await stopLsp(root, id).catch(() => {});
  }
}

/** How the server of a language is doing in a project. */
export function statusOf(root: string, id: string): Status {
  const server = serverOf(id);
  if (!enabled(server)) return { state: "off" };
  return sessionOf(root, server)?.status ?? { state: "unused" };
}

/** Everything a server is told by the settings, to see when it changes. */
const told = (server: Server) =>
  JSON.stringify(keys.filter((key) => key.startsWith(`languages.${server.id}.`) && key !== "languages.php.arrayKeys").map((key: Key) => setting(key)));
const before = new Map(servers.map((server) => [server, told(server)]));
onSettings(() => {
  for (const server of servers) {
    const now = told(server);
    if (now === before.get(server)) continue;
    before.set(server, now);
    for (const root of sessions.keys()) void restart(root, server);
  }
});

/** The project opened. A manifest added later starts its server too. */
export function startServers(root: string) {
  if (sessions.has(root)) return;
  sessions.set(root, new Map());
  void look(root);
}

window.addEventListener("brisa:fs", (event) => {
  const { detail: root } = event as CustomEvent<string>;
  if (sessions.has(root) && servers.some((server) => !sessionOf(root, server))) void look(root);
});

export function stopServers(root: string) {
  forgetArrays(root);
  for (const session of sessions.get(root)?.values() ?? []) session.ended("");
  sessions.delete(root);
  waiting.delete(root);
  return stopLsp(root);
}

/** An editor shows `path`. Returns what to call when it closes. */
export function openFile(root: string, server: Server, path: string, doc: () => Doc) {
  const files = waiting.get(root) ?? new Map<string, (() => Doc)[]>();
  waiting.set(root, files);
  files.set(path, [...(files.get(path) ?? []), doc]);
  sessionOf(root, server)?.open(path, doc);
  return () => {
    const left = (files.get(path) ?? []).filter((d) => d !== doc);
    if (left.length) files.set(path, left);
    else files.delete(path);
    sessionOf(root, server)?.close(path, doc);
  };
}

/** `path` was written to disk: some servers only check then. */
export function savedFile(root: string, path: string) {
  for (const session of sessions.get(root)?.values() ?? []) session.saved(path);
}

/** Files whose problems come from a language server. */
export const servedFiles = (root: string) => [...(sessions.get(root)?.values() ?? [])].flatMap((session) => [...session.found.keys()]);
