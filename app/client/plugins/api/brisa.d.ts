// Made by app/plugin-api.mjs from docs/plugins. Change it there.
import type { ComponentType, ReactNode } from "react";

// docs/plugins/api/basics.md
export function plugin(start: (brisa: Brisa) => void | Promise<void>): Plugin;
export type Plugin = { readonly start: (brisa: Brisa) => void | Promise<void> };
/** Takes back what was added. Brisa calls it by itself when the plugin stops. */
export type Off = () => void;

export interface Brisa {
  readonly id: string;
  readonly version: string;
  /** Where the plugin is installed. */
  readonly folder: string;
  /** To Plugin Tools, and to the log file. */
  log(...values: unknown[]): void;
  /** A value that panels follow. */
  state<T>(first: T): State<T>;
  /** Asks the Rust half of this plugin. */
  call<T>(name: string, input?: unknown): Promise<T>;
  /** Answers the Rust half. */
  answer<I, O>(name: string, run: (input: I) => O | Promise<O>): Off;
  /** Before the plugin stops. At most 2 seconds. */
  onStop(run: () => void | Promise<void>): Off;
}
export type State<T> = {
  get(): T;
  set(next: T): void;
  update(change: (now: T) => T): void;
  onChange(run: (now: T) => void): Off;
};
/** Draws the component again when the value changes. */
export function useValue<T>(state: State<T>): T;
/** `brisa` inside any component of the plugin. */
export function useBrisa(): Brisa;
export type BrisaError = Error & { readonly kind: "not-found" | "not-allowed" | "cancelled" | "busy" | "failed" };
export function isBrisaError(error: unknown): error is BrisaError;

// docs/plugins/api/commands.md
export interface Brisa { readonly commands: Commands; readonly menus: Menus }
export type Commands = {
  add(command: Command): Off;
  /** Any command, by its whole id: "bookmarks.toggle", "editor.save". */
  run(id: string, input?: unknown): Promise<void>;
  list(): { id: string; title: string; keys: string[] }[];
};
export type Command = {
  /** The plugin's id goes before it. */
  id: string;
  title: string;
  run: (input?: unknown) => void | Promise<void>;
  /** "Mod-Shift-B": Mod is ⌘ on macOS and Ctrl elsewhere. People can change them in Settings > Keymap. */
  keys?: string;
  /** Where the keys work. Everywhere without it. */
  in?: "editor" | "terminal" | "panel";
  /** Left out of the search and off while false. */
  when?: () => boolean;
  icon?: Icon;
};
export type Menus = {
  add(menu: MenuPlace, items: (target: string) => MenuItem[]): Off;
};
export type MenuPlace = "app" | "header.project" | "header.branch" | "rail" | "tab" | "project" | "editor" | "editor.gutter" | "terminal" | "changes" | "log" | "tasks";
export type MenuItem = "separator" | {
  label: string;
  run?: () => void | Promise<void>;
  /** At the right edge, such as its keys. */
  hint?: string;
  icon?: Icon;
  disabled?: boolean;
  checked?: boolean;
  items?: MenuItem[];
};
/** A button with an icon, in the tab bar of a panel. */
export type Action = { icon: Icon; title: string; run: () => void | Promise<void>; on?: boolean };

// docs/plugins/api/completion.md
type Answer<T> = T | undefined | Promise<T | undefined>;
export type Provider = {
  complete?: (file: OpenFile, at: Position, asked: { explicit: boolean; signal: AbortSignal }) => Answer<Completion[]>;
  /** Characters that open completion, such as "." */
  triggers?: string[];
  /** Markdown. */
  hover?: (file: OpenFile, at: Position) => Answer<string>;
  definition?: (file: OpenFile, at: Position) => Answer<Place[]>;
  usages?: (file: OpenFile, at: Position) => Answer<Place[]>;
  rename?: (file: OpenFile, at: Position, to: string) => Answer<Record<string, TextEdit[]>>;
  /** What fits the parameter that is being written. */
  signature?: (file: OpenFile, at: Position) => Answer<{ label: string; active: number; docs?: string }>;
  /** Quick fixes and refactors for a place or a selection. */
  fixes?: (file: OpenFile, range: Range) => Answer<Fix[]>;
  /** For Search Everywhere and the path of the code. */
  symbols?: (file: OpenFile) => Answer<Symbol[]>;
  /** Gray text after the cursor. Tab takes it. */
  inline?: (file: OpenFile, at: Position, signal: AbortSignal) => Answer<string>;
};
export type Completion = {
  label: string;
  /** What goes in, when it is not the label. */
  insert?: string;
  detail?: string;
  /** Markdown, asked for when the row is selected. */
  docs?: string | (() => Promise<string>);
  kind?: "function" | "variable" | "type" | "property" | "keyword" | "file" | "package" | "text";
  /** Higher shows first. 0 is usual. */
  score?: number;
  /** More edits, such as an import. */
  also?: TextEdit[];
};
export type Place = { path: string; range: Range };
export type Fix = { title: string; edits?: Record<string, TextEdit[]>; run?: () => void | Promise<void> };
export type Symbol = { name: string; kind: string; range: Range; under?: Symbol[] };

// docs/plugins/api/dialogs.md
export interface Brisa { readonly dialogs: Dialogs; readonly jobs: Jobs }
export type Dialogs = {
  /** A line at the corner that goes away. For what people did not just ask for. */
  toast(text: string, options?: { tone?: Tone; actions?: { label: string; run: () => void }[] }): void;
  /** True when they agree. Say what happens on the button: "Delete", not "OK". */
  confirm(question: { title: string; text?: string; ok: string; danger?: boolean }): Promise<boolean>;
  /** Undefined when closed. */
  prompt(question: { title: string; first?: string; placeholder?: string; ok?: string; check?: (value: string) => string | undefined }): Promise<string | undefined>;
  /** A list with a search. */
  pick<T>(question: { title: string; items: T[]; label: (it: T) => string; hint?: (it: T) => string | undefined }): Promise<T | undefined>;
  /** The system's own dialogs. They also give the permission for what was picked. */
  openFile(options?: { title?: string; types?: string[]; folder?: boolean; many?: boolean }): Promise<string[]>;
  saveFile(options?: { title?: string; name?: string }): Promise<string | undefined>;
  /** Anything else. `close` ends it. */
  show<T>(render: (close: (result?: T) => void) => ReactNode, options?: { title?: string; width?: number }): Promise<T | undefined>;
};
export type Jobs = {
  /** Shows in Background Tasks until `run` ends. A failure stays there until it is seen. */
  start<T>(title: string, run: (job: Job) => Promise<T>): Promise<T>;
};
export type Job = {
  /** From 0 to 1, with a line about what goes on. */
  progress(part: number, text?: string): void;
  /** Set when someone presses Stop. */
  readonly signal: AbortSignal;
};

// docs/plugins/api/editor-marks.md
/** Give a line, or a range. Several of these can go together. */
export type Mark = {
  line?: number;
  range?: Range;
  /** An icon beside the line number. */
  gutter?: Icon;
  /** Paints the line, or the range. */
  tone?: Tone;
  underline?: "line" | "wave" | "dots";
  /** Your own class, with the CSS of the plugin. */
  className?: string;
  /** After the line, dim. */
  after?: string;
  /** Between this line and the one above it. */
  above?: (width: number) => ReactNode;
  /** On hover, as Markdown. */
  hover?: string;
  /** On the scrollbar too. */
  overview?: boolean;
  onClick?: () => void;
};

// docs/plugins/api/editor.md
export interface Brisa { readonly editor: Editors }
export type Editors = {
  /** The one with the cursor, or the last that had it. */
  active(): OpenFile | undefined;
  all(): OpenFile[];
  open(path: string, at?: Partial<Position> & { select?: Range; split?: boolean; preview?: boolean }): Promise<OpenFile>;
  /** Text without a file, such as a result. */
  openText(title: string, text: string, language?: string): Promise<OpenFile>;
  /** Two texts side by side. */
  openDiff(title: string, before: string, after: string, language?: string): Promise<void>;
  onOpen(run: (file: OpenFile) => void): Off;
  onClose(run: (path: string) => void): Off;
  onActive(run: (file?: OpenFile) => void): Off;
  /** On each change, 100 ms after the last key. */
  onChange(run: (file: OpenFile, changes: TextEdit[]) => void): Off;
  onSelect(run: (file: OpenFile) => void): Off;
  marks(marks: (file: OpenFile) => Mark[]): Off;
  extend(extension: (file: OpenFile) => unknown): Off;
};
export type Position = { line: number; column: number };
export type Range = { from: Position; to: Position };
export type TextEdit = Range & { text: string };
export type OpenFile = {
  readonly path: string;
  readonly language: string;
  /** Has edits that are not on disk yet. */
  readonly dirty: boolean;
  readonly cursor: Position;
  readonly selections: Range[];
  readonly lineCount: number;
  text(range?: Range): string;
  line(number: number): string;
  /** All at once, as one step of undo. */
  edit(edits: TextEdit[]): void;
  /** Puts it in place of the selection. */
  insert(text: string): void;
  select(...ranges: Range[]): void;
  scrollTo(at: Position): void;
  save(): Promise<void>;
  format(): Promise<void>;
  close(): Promise<void>;
};

// docs/plugins/api/events.md
export interface Brisa { readonly events: Events; readonly time: Time }
export type Events = {
  on<N extends keyof EventTypes>(name: N, run: (data: EventTypes[N]) => void): Off;
  /** Tells other plugins. The plugin's id goes before the name. */
  emit(name: string, data?: unknown): void;
  /** One of another plugin: "bookmarks.changed". */
  onPlugin(name: string, run: (data: unknown) => void): Off;
};
export interface EventTypes {
  /** Everything is drawn, and nothing waits. */
  "ready": undefined;
  /** Nobody has typed for a second. */
  "quiet": undefined;
  "typing": undefined;
  "window.focus": boolean;
  "project.shown": boolean;
  "file.saved": { path: string };
  "settings.changed": { key: string };
  "theme.changed": { id: string };
  "online": boolean;
  "sleep": undefined;
  "wake": undefined;
  "quit": undefined;
}
export type Time = {
  every(seconds: number, run: () => void, options?: { hidden?: boolean }): Off;
  after(seconds: number, run: () => void): Off;
};

// docs/plugins/api/files.md
export interface Brisa { readonly files: Files }
export type Files = {
  readText(path: string): Promise<string>;
  readBytes(path: string): Promise<Uint8Array>;
  /** Makes the folders it needs. Text goes through an open editor, so undo works. */
  write(path: string, data: string | Uint8Array): Promise<void>;
  /** The newest text: unsaved edits, or what is on disk. */
  current(path: string): Promise<string>;
  exists(path: string): Promise<boolean>;
  info(path: string): Promise<FileInfo>;
  /** By pattern: "src/*.ts", and ** for any depth. Leaves out what git ignores, unless told otherwise. */
  list(pattern?: string, options?: { ignored?: boolean; limit?: number }): Promise<FileInfo[]>;
  folder(path: string): Promise<FileInfo[]>;
  makeFolder(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
  /** To the system's trash. */
  trash(path: string): Promise<void>;
  /** Shows it in the file manager. */
  reveal(path: string): Promise<void>;
  /** After a burst of changes ends, at most every 400 ms. */
  onChange(run: (paths: string[]) => void, pattern?: string): Off;
  /** Text in files, as in Find in Files. */
  find(text: string, options?: { regex?: boolean; case?: boolean; word?: boolean; in?: string; limit?: number }): Promise<Found[]>;
  /** Files that are somewhere else, under a name of their own: "mybox:/notes.md". */
  mount(name: string, source: FileSource): Off;
  /** Opens files by pattern in a panel of yours instead of the editor. */
  openWith(pattern: string, panel: string): Off;
};
export type FileInfo = { path: string; folder: boolean; size: number; changed: number; ignored: boolean };
export type Found = { path: string; line: number; column: number; text: string };
export type FileSource = {
  list(path: string): Promise<FileInfo[]>;
  read(path: string): Promise<Uint8Array>;
  write?(path: string, data: Uint8Array): Promise<void>;
  rename?(from: string, to: string): Promise<void>;
  remove?(path: string): Promise<void>;
};

// docs/plugins/api/git.md
export interface Brisa { readonly git: Git }
export type Git = {
  status(): Promise<GitStatus>;
  /** Of what is not committed, or between two commits. */
  diff(path: string, options?: { from?: string; to?: string }): Promise<string>;
  /** A file as it was. */
  show(path: string, commit?: string): Promise<string>;
  log(options?: { limit?: number; path?: string; from?: string }): Promise<Commit[]>;
  blame(path: string): Promise<{ line: number; commit: Commit }[]>;
  branches(): Promise<Branch[]>;
  stage(paths: string[], on?: boolean): Promise<void>;
  /** Gives the new commit. */
  commit(commit: NewCommit): Promise<string>;
  checkout(branch: string, options?: { create?: boolean }): Promise<void>;
  fetch(): Promise<void>;
  pull(): Promise<void>;
  push(options?: PushOptions): Promise<void>;
  merge(branch: string): Promise<void>;
  stash(action: "push" | "pop"): Promise<void>;
  /** Any other git command. */
  run(...args: string[]): Promise<string>;
  /** Files, the branch or the remote changed. */
  onChange(run: (status: GitStatus) => void): Off;
};
export type GitStatus = {
  branch: string;
  commit: string;
  upstream?: string;
  ahead: number;
  behind: number;
  doing?: "merge" | "rebase" | "cherry-pick" | "revert";
  changes: { path: string; kind: "added" | "modified" | "deleted" | "renamed" | "untracked" | "conflict"; staged: boolean }[];
};
export type Commit = { id: string; subject: string; message: string; author: string; email: string; time: number; parents: string[]; refs: string[] };
export type Branch = { name: string; remote?: string; current: boolean; upstream?: string };
export type NewCommit = { message: string; paths: string[]; amend?: boolean };
export type PushOptions = { branch?: string; force?: boolean };

// docs/plugins/api/hooks.md
export interface Brisa { readonly hooks: Hooks }
export type Hooks = {
  /** Before it happens. Throwing stops it, and the message is shown. */
  before<N extends keyof HookPoints>(name: N, run: (...input: Parameters<HookPoints[N]>) => void | Promise<void>): Off;
  /** After it went well. */
  after<N extends keyof HookPoints>(name: N, run: (result: Awaited<ReturnType<HookPoints[N]>>, ...input: Parameters<HookPoints[N]>) => void | Promise<void>): Off;
  /** In its place. Call `next` to go on, with the same input or another. */
  around<N extends keyof HookPoints>(name: N, run: (next: HookPoints[N], ...input: Parameters<HookPoints[N]>) => ReturnType<HookPoints[N]>): Off;
};
/** What can be hooked. Plugins add theirs by declaring it again. */
export interface HookPoints {
  "files.read": (path: string) => Promise<string>;
  "files.write": (path: string, text: string) => Promise<void>;
  "files.rename": (from: string, to: string) => Promise<void>;
  "files.trash": (path: string) => Promise<void>;
  "editor.open": (path: string, at?: Position) => Promise<void>;
  "editor.format": (path: string, text: string) => Promise<string>;
  "commands.run": (id: string, input?: unknown) => Promise<void>;
  "panels.open": (id: string, options?: OpenOptions) => Promise<void>;
  "tasks.run": (task: Task) => Promise<Run>;
  "terminal.open": (options: TerminalOptions) => Promise<TerminalRef>;
  "process.run": (program: string, args: string[], options?: RunOptions) => Promise<Output>;
  "git.commit": (commit: NewCommit) => Promise<string>;
  "git.push": (options: PushOptions) => Promise<void>;
  "git.checkout": (branch: string) => Promise<void>;
  "net.fetch": (url: string, init?: RequestInit) => Promise<Response>;
  "project.open": (folder: string) => Promise<void>;
  "project.close": (folder: string) => Promise<void>;
}

// docs/plugins/api/languages.md
export interface Brisa { readonly languages: Languages }
export type Languages = {
  add(language: Language): Off;
  /** The language of a file. */
  of(path: string): string | undefined;
  /** Starts a language server (LSP) when a project has one of `when`. */
  server(server: LanguageServer): Off;
  /** For Reformat Code and format on save. Gives the new text. */
  formatter(languages: string[], format: (text: string, path: string) => Promise<string>): Off;
  /** For New Project. */
  template(template: Template): Off;
  provide(languages: string[], provider: Provider): Off;
};
export type Language = {
  id: string;
  name: string;
  /** "*.lua", "Makefile". */
  files: string[];
  icon?: Icon;
  /** A CodeMirror language, or the path of a TextMate grammar in the plugin. */
  colors?: unknown | string;
  comments?: { line?: string; block?: [string, string] };
  brackets?: [string, string][];
  /** Files of this language that open as something else: a panel instead of code. */
  panel?: string;
};
export type LanguageServer = {
  id: string;
  languages: string[];
  /** Files at the root of a project that uses it, such as "Cargo.toml". */
  when: string[];
  command: string[];
  /** What it gets when it starts. */
  options?: Record<string, unknown>;
  /** How to get it, for the Install button in Settings > Languages. */
  install?: { from: "npm" | "cargo" | "github" | "pip"; name: string; version: string };
};
export type Template = {
  id: string;
  name: string;
  language: string;
  /** Path to text. {{name}} is the project's name. */
  files: Record<string, string>;
  /** Opened first. */
  open?: string;
};

// docs/plugins/api/net.md
export interface Brisa { readonly net: Net }
export type Net = {
  fetch(url: string, init?: RequestInit): Promise<Response>;
  socket(url: string): Promise<Socket>;
  /** Saves it, with progress in Background Tasks. `sha256` is checked. */
  download(url: string, path: string, options?: { sha256?: string }): Promise<void>;
  /** Servers that listen on this computer. */
  ports(): Promise<{ port: number; program: string }[]>;
  /** Answers on 127.0.0.1, at a free port when none is given. */
  serve(answer: (request: Request) => Response | Promise<Response>, port?: number): Promise<{ port: number; stop: Off }>;
};
export type Socket = {
  send(data: string | Uint8Array): void;
  onMessage(run: (data: string | Uint8Array) => void): Off;
  onClose(run: () => void): Off;
  close(): void;
};

// docs/plugins/api/panels-change.md
export type PanelChange = {
  title?: string;
  icon?: Icon;
  /** More buttons at the end of the tab bar. */
  actions?: Action[];
  /** More entries in the right-click menu of a row. `item` is the row's id. */
  menu?: (item: string) => MenuItem[];
  /** How a row of a list or tree looks. Called for rows in sight only, so keep it quick. */
  row?: (row: RowInfo) => RowChange | undefined;
  /** Above and below all of it. */
  before?: ComponentType<PanelProps>;
  after?: ComponentType<PanelProps>;
  /** Gets the panel and gives another one. The way to do anything else. */
  wrap?: (inner: ComponentType<PanelProps>) => ComponentType<PanelProps>;
  /** Draws it all instead. The last plugin that replaces wins. */
  replace?: ComponentType<PanelProps>;
  /** For this panel only. */
  css?: string;
};
export type RowInfo = { id: string; label: string; kind: "file" | "folder" | "item" };
export type RowChange = {
  label?: string;
  hint?: string;
  icon?: Icon;
  /** At the right edge. */
  end?: string;
  tone?: Tone;
  hidden?: boolean;
};

// docs/plugins/api/panels.md
export interface Brisa { readonly panels: Panels }
export type Panels = {
  add(panel: Panel): Off;
  open(id: string, options?: OpenOptions): Promise<void>;
  close(id: string): Promise<void>;
  /** An open one. */
  get(id: string): PanelRef | undefined;
  /** All there are, open or not. */
  list(): PanelInfo[];
  change(id: string, change: PanelChange): Off;
  /** One opened, closed or came to the front. */
  onChange(run: (all: PanelInfo[]) => void): Off;
};
export type Panel = {
  id: string;
  title: string;
  icon: Icon;
  render: (props: PanelProps) => ReactNode;
  /** One line for Settings > Rail. */
  about?: string;
  keys?: string;
  /** Where it opens the first time. "editor" is as a tab beside the files. */
  place?: "editor" | "left" | "right" | "bottom";
  /** Off leaves it out of the rail. */
  rail?: boolean;
  /** Can be open more than once, told apart by `params.key`. */
  many?: boolean;
  /** Buttons at the end of its tab bar. */
  actions?: Action[];
};
export type PanelProps = {
  params: Record<string, unknown>;
  /** False behind another tab or in a minimized card: stop what costs. */
  shown: boolean;
  /** In pixels, for narrow cards. */
  width: number;
};
export type OpenOptions = { place?: Panel["place"]; params?: Record<string, unknown>; focus?: boolean };
export type PanelInfo = { id: string; title: string; plugin: string; open: boolean; shown: boolean };
export type PanelRef = PanelInfo & {
  setTitle(title: string): void;
  /** A count on the rail and the tab. Nothing takes it off. */
  setBadge(badge?: number | "dot"): void;
  /** Scrolls to a row and selects it, such as a path in "project". */
  reveal(item: string): Promise<void>;
  maximize(on: boolean): void;
  minimize(on: boolean): void;
  focus(): void;
};

// docs/plugins/api/plugins.md
export interface Brisa { readonly plugins: Plugins }
export type Plugins = {
  /** What another plugin offers. It must be in `requires`. */
  use<N extends keyof PluginApis>(id: N): PluginApis[N];
  /** The same for those in `optional`: undefined while it is not there. */
  maybe<N extends keyof PluginApis>(id: N): PluginApis[N] | undefined;
  /** What this one offers to others. */
  offer(api: object): Off;
  list(): { id: string; name: string; version: string; on: boolean }[];
  /** Asks, then installs. */
  install(id: string): Promise<boolean>;
  onChange(run: () => void): Off;
};
/** Each plugin with an API adds itself here. */
export interface PluginApis {}

// docs/plugins/api/problems.md
export interface Brisa { readonly problems: Problems; readonly search: Search }
export type Problems = {
  /** Checks a file when it opens and when it changes. */
  check(languages: string[], check: (file: OpenFile, signal: AbortSignal) => Promise<Problem[]> | Problem[]): Off;
  /** Checks the whole project in the background, while nobody types. */
  scan(name: string, scan: (signal: AbortSignal) => Promise<Record<string, Problem[]>>): Off;
  /** Those of everyone. */
  list(path?: string): (Problem & { path: string; from: string })[];
  onChange(run: () => void): Off;
};
export type Problem = {
  range: Range;
  message: string;
  kind: "error" | "warning" | "hint";
  /** A rule or code, with a page about it. */
  code?: string;
  link?: string;
  fixes?: Fix[];
};
/** Search Everywhere. */
export type Search = {
  /** Adds a tab, whose results also show under All. */
  add(source: { id: string; title: string; find: (text: string, signal: AbortSignal) => Promise<SearchResult[]> }): Off;
  open(options?: { tab?: string; text?: string }): void;
};
export type SearchResult = { label: string; hint?: string; icon?: Icon; score?: number; open: () => void | Promise<void> };

// docs/plugins/api/project.md
export interface Brisa { readonly project: Project; readonly projects: Projects }
export type Project = {
  readonly name: string;
  /** The whole path of its folder. */
  readonly folder: string;
  readonly temporary: boolean;
  /** Whether it is the one on screen. */
  readonly shown: State<boolean>;
  /** Your part of brisa.json: `plugins.<id>` when it is an object. */
  config<T>(): Promise<T | undefined>;
  setConfig(config: unknown): Promise<void>;
  /** The Deno and Node versions, and the environment that tasks and terminals get. */
  toolchain(): Promise<Toolchain>;
  /** Adds variables to that environment. */
  env(variables: Record<string, string>): Off;
  /** False until someone trusts it: then do not run its programs. */
  readonly trusted: State<boolean>;
};
export type Toolchain = { deno?: string; node?: string; typescript?: string; prettier?: string; env: Record<string, string> };
export type Projects = {
  open(): { name: string; folder: string }[];
  recent(): { name: string; folder: string }[];
  show(folder: string, options?: { newWindow?: boolean }): Promise<void>;
  close(folder: string): Promise<void>;
  /** From a template of any plugin. */
  create(options: { name: string; folder?: string; template?: string; temporary?: boolean }): Promise<string>;
  clone(address: string, folder?: string): Promise<string>;
};

// docs/plugins/api/run.md
export interface Brisa { readonly process: Process; readonly terminal: Terminals; readonly tasks: Tasks }
export type Process = {
  /** Waits for the end. Fails only when it cannot start. */
  run(program: string, args?: string[], options?: RunOptions): Promise<Output>;
  /** Talks with it while it runs. It ends with the plugin. */
  start(program: string, args?: string[], options?: RunOptions): Promise<Child>;
  /** Where a program is, in the toolchain of the project. */
  find(program: string): Promise<string | undefined>;
};
export type RunOptions = { cwd?: string; env?: Record<string, string>; input?: string; timeout?: number };
export type Output = { code: number; out: string; error: string };
export type Child = {
  write(text: string): Promise<void>;
  onOut(run: (text: string) => void): Off;
  onError(run: (text: string) => void): Off;
  readonly ended: Promise<number>;
  stop(): void;
};
/** From the plugin `terminal`. */
export type Terminals = {
  open(options?: TerminalOptions): Promise<TerminalRef>;
  all(): TerminalRef[];
  onOpen(run: (terminal: TerminalRef) => void): Off;
  /** Makes links of what matches in the output. */
  link(pattern: RegExp, open: (match: RegExpMatchArray) => void): Off;
};
export type TerminalOptions = { title?: string; command?: string; cwd?: string; env?: Record<string, string>; focus?: boolean };
export type TerminalRef = {
  readonly id: string;
  readonly title: string;
  write(text: string): void;
  onOut(run: (text: string) => void): Off;
  readonly ended: Promise<number>;
  close(): void;
};
/** From the plugin `tasks`. */
export type Tasks = {
  list(): Promise<Task[]>;
  run(task: Task): Promise<Run>;
  running(): Run[];
  /** Finds tasks somewhere else, such as a Makefile. */
  provide(source: { name: string; files: string[]; tasks: (path: string, text: string) => Task[] }): Off;
  onChange(run: (running: Run[]) => void): Off;
};
export type Task = { name: string; command: string; cwd: string; about?: string };
export type Run = { task: Task; readonly state: "running" | "done" | "failed" | "stopped"; readonly ended: Promise<number>; stop(): void; again(): void };

// docs/plugins/api/settings.md
export interface Brisa { readonly settings: Settings }
export type Settings = {
  /** Adds the page. The keys are `<plugin id>.<name>`. */
  add<T extends Record<string, Setting>>(settings: T): Values<T>;
  /** Any setting of Brisa or of a plugin, such as "editor.fontSize". */
  get<T>(key: string): T;
  /** Those of others need the permission "settings": "write". */
  set(key: string, value: unknown): Promise<void>;
  onChange(key: string, run: (value: unknown) => void): Off;
  /** Something of your own on a page. Without `page`, on yours. */
  addPanel(render: ComponentType, options?: { page?: string }): Off;
  open(page?: string): void;
};
export type Setting = { label: string; about: string; group?: string } & (
  | { type: "switch"; default: boolean }
  | { type: "number"; default: number; min?: number; max?: number; unit?: string }
  | { type: "text"; default: string; secret?: boolean }
  | { type: "choice"; default: string; options: Record<string, string> }
  | { type: "color"; default: string }
  | { type: "list"; default: string[] }
);
/** Read with `.get()`, or `useValue` in a component. */
export type Values<T extends Record<string, Setting>> = { [K in keyof T]: State<T[K]["default"]> };

// docs/plugins/api/slots.md
export interface Brisa { readonly slots: Slots }
export type Slots = {
  add(slot: string, render: (props: SlotProps) => ReactNode, options?: { order?: number }): Off;
  /** Makes a slot in a panel of yours, for others. Draw it with <Slot name="…" />. */
  define(slot: string, about: string): Off;
  list(): { name: string; about: string; plugin: string }[];
};
/** What the slot is about, such as the path of the file. */
export type SlotProps = { data: Record<string, unknown>; width: number };
export function Slot(props: { name: string; data?: Record<string, unknown> }): ReactNode;

// docs/plugins/api/storage.md
export interface Brisa { readonly storage: Storage; readonly secrets: Secrets }
/** Kept on this computer for each project. */
export type Storage = Store & {
  /** The same in every project. */
  readonly everywhere: Store;
  /** The same on every computer with settings sync on. At most 100 KB in all. */
  readonly synced: Store;
};
export type Store = {
  get<T>(key: string): T | undefined;
  set(key: string, value: unknown): void;
  remove(key: string): void;
  keys(): string[];
  /** A state that is kept. */
  state<T>(key: string, first: T): State<T>;
};
/** In the system's keychain, or in Brisa's encrypted file where there is none. */
export type Secrets = {
  get(name: string): Promise<string | undefined>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
};

// docs/plugins/api/theme.md
export interface Brisa { readonly theme: Theme }
export type Theme = {
  readonly current: State<{ id: string; dark: boolean }>;
  /** A theme for the whole window. It takes from `base` what it does not say. */
  add(theme: { id: string; name: string; base: "darcula" | "dark" | "light"; colors: Record<string, string>; code?: Record<string, string> }): Off;
  /** Colors of the code only: a scheme, as in the schemes folder. */
  addScheme(id: string, scheme: Record<string, unknown>): Off;
  /** Icons of files and folders, by pattern. */
  addIcons(icons: Record<string, Icon>): Off;
  /** Changes one of Brisa's icons, by name. */
  replaceIcon(name: string, icon: Icon): Off;
  /** CSS for the whole window. */
  css(css: string): Off;
  color(name: string): string;
};

// docs/plugins/api/ui.md
export type Tone = "normal" | "dim" | "accent" | "good" | "warning" | "bad";
/** A name of Brisa's icons, or the path of an SVG in the plugin. */
export type Icon = string;
type Common = { tone?: Tone; title?: string; children?: ReactNode };
type RowProps = Common & { icon?: Icon; hint?: string; end?: ReactNode; depth?: number; selected?: boolean; bar?: number; menu?: MenuItem[]; onClick?: () => void; onOpen?: () => void };

export function Text(props: Common & { code?: boolean; strong?: boolean }): ReactNode;
/** Draws only what is in sight, so it can hold 100,000 rows. */
export function List(props: Common): ReactNode;
export function Row(props: RowProps): ReactNode;
export function Tree<T>(props: { items: T[]; id: (it: T) => string; under: (it: T) => T[] | undefined; row: (it: T) => RowProps & { label: string } }): ReactNode;
export function Table(props: { columns: string[]; rows: ReactNode[][]; onClick?: (row: number) => void }): ReactNode;
export function Button(props: Common & { main?: boolean; icon?: Icon; disabled?: boolean; onClick: () => void }): ReactNode;
export function Field(props: { label?: string; value: string; placeholder?: string; lines?: number; secret?: boolean; error?: string; onChange: (value: string) => void; onEnter?: () => void }): ReactNode;
export function Select<T extends string>(props: { label?: string; value?: T; options: readonly T[] | Record<T, string>; onChange: (value: T) => void }): ReactNode;
export function Segmented<T extends string>(props: { value?: T; options: readonly T[] | Record<T, string>; onChange: (value: T) => void }): ReactNode;
export function Switch(props: { label: string; on: boolean; onChange: (on: boolean) => void }): ReactNode;
export function Tabs(props: { tabs: Record<string, ReactNode>; first?: string }): ReactNode;
/** Two parts with a line to drag between them. One of them alone when narrow. */
export function Split(props: { first: ReactNode; second?: ReactNode; size?: number; down?: boolean }): ReactNode;
export function Toolbar(props: Common): ReactNode;
export function Section(props: Common & { label: string; folds?: boolean }): ReactNode;
export function Notice(props: Common & { onClose?: () => void }): ReactNode;
export function Empty(props: Common): ReactNode;
export function Loading(props: { text?: string; part?: number }): ReactNode;
export function Code(props: { text: string; language?: string; onChange?: (text: string) => void }): ReactNode;
export function Markdown(props: { text: string }): ReactNode;
export function Image(props: { path: string; width?: number }): ReactNode;
export function Chart(props: { kind: "line" | "bars"; series: Record<string, number[]>; labels?: string[] }): ReactNode;
/** 1536 as "1.5 KB". */
export function bytes(size: number): string;
/** A time as "3 minutes ago". */
export function ago(time: number): string;

// docs/plugins/api/window.md
export interface Brisa {
  readonly window: Window;
  readonly rail: RailApi;
  readonly views: Views;
  readonly clipboard: Clipboard;
}
export type Window = {
  /** The title bar: hide parts of it, by name. */
  header(parts: Partial<Record<"logo" | "project" | "branch" | "path" | "views" | "tasks" | "search" | "settings", boolean>>): Off;
  /** Draws the whole title bar. The window buttons stay. */
  replaceHeader(render: ComponentType): Off;
  title(text: string): Off;
  maximize(on: boolean): Promise<void>;
  fullscreen(on: boolean): Promise<void>;
  readonly focused: State<boolean>;
  /** In the system's browser, or the program for that file. */
  openOutside(address: string): Promise<void>;
  /** A window of its own that shows one panel. */
  openPanel(id: string, size?: { width: number; height: number }): Promise<void>;
};
export type RailApi = {
  /** Where it is, or `off` while its plugin is. Setting it needs nothing. */
  readonly side: State<"right" | "left" | "bottom" | "off">;
  /** A button that is no panel. */
  add(button: { id: string; title: string; icon: Icon; run: () => void; end?: boolean }): Off;
  badge(id: string, badge?: number | "dot"): void;
  hide(id: string): Off;
  /** Draws the whole rail. */
  replace(render: ComponentType): Off;
};
export type Views = {
  list(): View[];
  current(): View | undefined;
  show(id: string): Promise<void>;
  save(name: string, options?: { icon?: string; everywhere?: boolean }): Promise<View>;
  remove(id: string): Promise<void>;
  /** The cards as they are, to keep and put back. */
  layout(): Layout;
  setLayout(layout: Layout): Promise<void>;
};
export type View = { id: string; name: string; icon: string; everywhere: boolean };
/** Panels side by side, below each other, or as tabs. */
export type Layout =
  | { row: Layout[]; size?: number }
  | { column: Layout[]; size?: number }
  | { tabs: { id: string; params?: Record<string, unknown> }[]; front?: number; size?: number };
export type Clipboard = { read(): Promise<string>; write(text: string): Promise<void> };

// docs/plugins/panels/ai.md
export interface PluginApis { ai: Ai }
export type Ai = {
  /** People pick it in Settings > AI Completion. */
  addModel(model: AiModel): Off;
  /** Adds text that the model sees, such as the types of a library. */
  addContext(context: (file: OpenFile) => string | Promise<string>): Off;
  readonly on: State<boolean>;
};
export type AiModel = {
  id: string;
  name: string;
  /** Said in Settings. Code that leaves the computer must be said here. */
  about: string;
  complete(ask: { before: string; after: string; language: string; path: string }, signal: AbortSignal): Promise<string | undefined>;
};

// docs/plugins/panels/database.md
export interface PluginApis { database: Database }
export type Database = {
  connections(): Promise<Connection[]>;
  addConnection(connection: Omit<Connection, "id">, password?: string): Promise<string>;
  /** Asks first when it changes something in production. */
  query(connection: string, text: string, values?: unknown[]): Promise<Rows>;
  openTable(connection: string, table: string, options?: { filter?: string }): Promise<void>;
  openQuery(connection: string, text?: string): Promise<void>;
  addKind(kind: DatabaseKind): Off;
};
export type Connection = { id: string; name: string; kind: string; stage: "local" | "staging" | "production"; readOnly: boolean; options: Record<string, string> };
export type Rows = { columns: { name: string; type?: string }[]; rows: unknown[][]; changed?: number; more?: boolean };
export type DatabaseKind = {
  id: string;
  name: string;
  icon: Icon;
  /** What the form asks for. */
  fields: Record<string, Setting>;
  /** Connections found in the project, such as those of a .env file. */
  find?: () => Promise<Omit<Connection, "id">[]>;
  open(options: Record<string, string>, password?: string): Promise<DatabaseSession>;
};
export type DatabaseSession = {
  tables(): Promise<{ name: string; group?: string; rows?: number; view?: boolean }[]>;
  columns(table: string): Promise<{ name: string; type: string; key?: boolean; null?: boolean; points?: string }[]>;
  rows(table: string, page: { from: number; count: number; filter?: string; sort?: string; down?: boolean }): Promise<Rows>;
  /** Without them the table is read only. */
  insert?(table: string, row: Record<string, unknown>): Promise<void>;
  update?(table: string, key: Record<string, unknown>, row: Record<string, unknown>): Promise<void>;
  remove?(table: string, keys: Record<string, unknown>[]): Promise<void>;
  /** Without it there is no query editor. */
  query?(text: string, values: unknown[], signal: AbortSignal): Promise<Rows>;
  close(): Promise<void>;
};

// docs/plugins/panels/git.md
export interface PluginApis { changes: Changes; log: Log }
export type Changes = {
  /** The commit message being written, inside a component. */
  useMessage(): [message: string, set: (message: string) => void];
  readonly message: State<string>;
  /** The files whose box is ticked. */
  readonly ticked: State<string[]>;
  /** Shows the changes of a file beside each other. */
  openDiff(path: string, options?: { from?: string; to?: string }): Promise<void>;
  /** Opens the three-way merge of a file with conflicts. */
  openMerge(path: string): Promise<void>;
};
export type Log = {
  show(filter?: { branch?: string; path?: string; author?: string; text?: string }): Promise<void>;
  select(commit: string): Promise<void>;
  readonly selected: State<string | undefined>;
  /** One more column. Called for rows in sight only. */
  addColumn(column: { id: string; title: string; width?: number; text: (commit: Commit) => string | undefined }): Off;
};

// docs/plugins/panels/http.md
export interface PluginApis { http: Http }
export type Http = {
  /** The requests of every .http file. */
  requests(): Promise<HttpRequest[]>;
  send(request: HttpRequest | { method: string; url: string; headers?: Record<string, string>; body?: string }): Promise<HttpAnswer>;
  readonly environment: State<string | undefined>;
  /** Fills in `{{$name}}` in any request. */
  addVariable(name: string, value: () => string | Promise<string>): Off;
  /** Changes what is sent, such as adding a signature. */
  before(run: (request: OutgoingRequest) => OutgoingRequest | Promise<OutgoingRequest>): Off;
  /** Another way to show an answer, as a tab. */
  addView(view: { id: string; title: string; when: (answer: HttpAnswer) => boolean; render: ComponentType<{ answer: HttpAnswer }> }): Off;
  onAnswer(run: (answer: HttpAnswer) => void): Off;
};
export type HttpRequest = { id: string; name?: string; method: string; url: string; path: string; line: number };
export type OutgoingRequest = { method: string; url: string; headers: [string, string][]; body: Uint8Array };
export type HttpAnswer = { request: OutgoingRequest; status: number; headers: [string, string][]; body: Uint8Array; time: number };

// docs/plugins/panels/info.md
export interface PluginApis { project: ProjectPanel; todo: Todo; stats: Stats; usage: Usage }
export type ProjectPanel = {
  readonly selected: State<string[]>;
  reveal(path: string): Promise<void>;
  /** Shows only this folder. Nothing shows all again. */
  filter(folder?: string): void;
  /** Hides files. The panel says how many. */
  hide(test: (path: string) => boolean): Off;
  /** Folders or groups that are not on the disk, over the files. */
  addRoot(root: { id: string; title: string; icon?: Icon; items: () => Promise<{ id: string; label: string; open?: () => void }[]> }): Off;
};
export type Todo = {
  /** Beside TODO and FIXME. */
  addWord(word: string, tone?: Tone): Off;
  list(): Promise<{ path: string; line: number; word: string; text: string }[]>;
};
export type Stats = {
  /** Lines by language. */
  count(): Promise<{ language: string; files: number; lines: number }[]>;
};
export type Usage = {
  /** Follows it only while someone listens. */
  readonly now: State<UsageNow>;
  /** One more bar beside CPU and memory. `read` gives 0 to 1. */
  addBar(bar: { id: string; title: string; read: () => Promise<{ part: number; text: string }> }): Off;
};
export type UsageNow = { cpu: number; gpu?: number; memory: number; memoryTotal: number; diskRead: number; diskWrite: number };

// docs/plugins/panels/people.md
export interface PluginApis { issues: Issues; github: GitHub; chat: Chat; workflows: Workflows }
export type Issues = {
  list(filter?: { open?: boolean; text?: string }): Promise<Issue[]>;
  create(issue: { title: string; body: string; labels?: string[] }): Promise<string>;
  update(id: string, change: Partial<Omit<Issue, "id">>): Promise<void>;
  open(id: string): Promise<void>;
  /** Issues from another place, such as Linear or Jira. */
  addSource(source: IssueSource): Off;
};
export type Issue = { id: string; title: string; body: string; open: boolean; labels: string[]; people: string[]; url?: string };
export type IssueSource = {
  id: string;
  name: string;
  list(): Promise<Issue[]>;
  create?(issue: { title: string; body: string }): Promise<string>;
  update?(id: string, change: Partial<Issue>): Promise<void>;
};
export type GitHub = {
  readonly user: State<{ login: string; name?: string } | undefined>;
  signIn(): Promise<void>;
  /** The repository of the project's remote. */
  repository(): Promise<{ owner: string; name: string } | undefined>;
  /** GitHub's REST API, with the account of the person. */
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
};
export type Chat = {
  /** Puts text in the message being written. It never sends by itself. */
  draft(person: string, text: string): Promise<void>;
  /** Another way to show some messages, such as a link to a design. */
  addCard(pattern: RegExp, render: ComponentType<{ match: string }>): Off;
};
export type Workflows = {
  list(): Promise<{ path: string; name: string; state?: "running" | "done" | "failed" }[]>;
  run(path: string, job?: string): Promise<void>;
};

// docs/plugins/panels/preview.md
export interface PluginApis { preview: Preview }
export type Preview = {
  /** An address, or a path of the dev server. */
  open(address: string): Promise<void>;
  reload(): Promise<void>;
  readonly page: State<{ url: string; title: string; loading: boolean }>;
  /** Dev servers found in the project. */
  readonly servers: State<{ url: string; source?: string }[]>;
  resize(size: { width: number; height: number } | "fit"): void;
  /** Runs in the page, and gives what JSON can hold. */
  evaluate<T>(code: string): Promise<T>;
  /** Added to every page before its own scripts. */
  inject(what: { script?: string; css?: string }): Off;
  screenshot(options?: { full?: boolean }): Promise<Uint8Array>;
  onConsole(run: (line: { kind: "log" | "warn" | "error"; text: string; source?: string }) => void): Off;
  onRequest(run: (request: { method: string; url: string; status?: number; size?: number; time?: number }) => void): Off;
  /** Click, type and wait, as in a test. */
  click(selector: string): Promise<void>;
  type(selector: string, text: string): Promise<void>;
  waitFor(selector: string, seconds?: number): Promise<void>;
  /** Straight to Chrome's own protocol, for anything else. */
  chrome<T>(method: string, input?: object): Promise<T>;
  /** One more tab in Devtools. */
  addTab(tab: { id: string; title: string; render: ComponentType }): Off;
};

// docs/plugins/panels/services.md
export interface PluginApis { docker: Docker; s3: S3 }
export type Docker = {
  /** Services of the Compose files of the project. */
  readonly services: State<DockerService[]>;
  up(...services: string[]): Promise<void>;
  stop(...services: string[]): Promise<void>;
  restart(...services: string[]): Promise<void>;
  /** Opens its logs in a terminal. */
  logs(service: string): Promise<void>;
  exec(service: string, command: string[]): Promise<Output>;
};
export type DockerService = { name: string; file: string; state: "running" | "stopped" | "starting" | "failed"; health?: string; ports: number[] };
/** Asks as the panel does before it changes something in production. */
export type S3 = {
  connections(): Promise<{ id: string; name: string; stage: "local" | "staging" | "production"; readOnly: boolean }[]>;
  buckets(connection: string): Promise<string[]>;
  list(at: S3Place, next?: string): Promise<{ folders: string[]; files: { key: string; size: number; modified: number }[]; next?: string }>;
  read(file: S3Place): Promise<Uint8Array>;
  write(file: S3Place, data: Uint8Array | string, options?: { type?: string }): Promise<void>;
  remove(files: S3Place[]): Promise<void>;
  /** An address that works for a while without a key. */
  share(file: S3Place, seconds: number): Promise<string>;
  open(place: S3Place): Promise<void>;
};
/** `key` ends with "/" for a folder. */
export type S3Place = { connection: string; bucket: string; key: string };

// docs/plugins/permissions.md
export interface Brisa { readonly permissions: Permissions }
export type Permissions = {
  has(name: string, value?: string): boolean;
  /** Asks people: once, always in this project, or no. */
  ask(name: string, value: string, why: string): Promise<boolean>;
};

export {};
