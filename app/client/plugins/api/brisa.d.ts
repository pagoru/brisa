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
export type MenuPlace = "header.project" | "header.branch" | "rail" | "tab" | "project" | "terminal" | "changes" | "log" | "tasks";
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
  /** `old` puts it in the old side of comparisons too. */
  extend(extension: (file: OpenFile, where: { old: boolean }) => unknown, options?: { old?: boolean }): Off;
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
  /** Opens files by pattern in a panel of yours instead of the editor. */
  openWith(pattern: string, panel: string): Off;
};
export type FileInfo = { path: string; folder: boolean; size: number; changed: number; ignored: boolean };
export type Found = { path: string; line: number; column: number; text: string };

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
  /** For Reformat Code and format on save. Gives the new text. */
  formatter(languages: string[], format: (text: string, path: string) => Promise<string>): Off;
  provide(languages: string[], provider: Provider): Off;
};
export type Language = {
  id: string;
  name: string;
  /** "*.lua", "Makefile". */
  files: string[];
  icon?: Icon;
  /** A CodeMirror language, such as `StreamLanguage.define({ … })` of `@codemirror/language`. */
  colors?: unknown;
  comments?: { line?: string; block?: [string, string] };
  /** Files of this language that open as something else: a panel instead of code. */
  panel?: string;
};

// docs/plugins/api/net.md
export interface Brisa { readonly net: Net }
export type Net = {
  fetch(url: string, init?: RequestInit): Promise<Response>;
  /** Saves it, with progress in Background Tasks. `sha256` is checked. */
  download(url: string, path: string, options?: { sha256?: string }): Promise<void>;
  /** Servers that listen on this computer. */
  ports(): Promise<{ port: number; program: string }[]>;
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
  /** The card itself, of dockview-react. */
  card: import("dockview-react").IDockviewPanelProps<any>;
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
  /** What this one offers to others, or what makes it for each one that asks. */
  offer(api: object | ((to: Asker) => object)): Off;
  list(): { id: string; name: string; version: string; on: boolean }[];
  /** Asks, then installs. */
  install(id: string): Promise<boolean>;
  onChange(run: () => void): Off;
};
/** The plugin that asks for what another one offers. */
export type Asker = {
  id: string;
  /** Fails when its plugin.json does not ask for this permission. */
  need(permission: string, value?: string): void;
  /** Takes something back when it stops. */
  own(off: () => void): Off;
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
  /** The versions that brisa.json pins, and Brisa downloads. */
  toolchain(): Promise<Toolchain>;
  /** False until someone trusts it: then do not run its programs. */
  readonly trusted: State<boolean>;
};
export type Toolchain = { deno?: string; node?: string; typescript?: string; prettier?: string };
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
/** What `layout()` gave, to keep as JSON and put back. */
export type Layout = Record<string, unknown>;
export type Clipboard = { read(): Promise<string>; write(text: string): Promise<void> };

// docs/plugins/panels/http.md
export interface PluginApis { http: Http }
export type Http = {
  /** The requests of every .http file. */
  requests(): Promise<HttpRequest[]>;
  /** Sends one of those, with its variables filled in, or any other. */
  send(request: HttpRequest | { method: string; url: string; headers?: Record<string, string>; body?: string }): Promise<HttpAnswer>;
  /** The environment that is picked. */
  readonly environment: State<string | undefined>;
  /** Changes what is sent, such as adding a signature. `text` is the body, to read only. */
  before(run: (request: OutgoingRequest) => OutgoingRequest | Promise<OutgoingRequest>): Off;
};
export type HttpRequest = { name?: string; method: string; url: string; path: string; line: number };
export type OutgoingRequest = { method: string; url: string; headers: [string, string][]; text: string };
export type HttpAnswer = { url: string; status: number; headers: [string, string][]; body: Uint8Array; time: number };

// docs/plugins/panels/info.md
export interface PluginApis { project: ProjectPanel; changes: Changes; log: Log; todo: Todo; stats: Stats; usage: Usage }
export type ProjectPanel = {
  /** The folder that the panel and the searches are limited to. Undefined for the whole project. */
  readonly folder: State<string | undefined>;
};
export type Changes = {
  /** The commit message being written. */
  readonly message: State<string>;
  open(): Promise<void>;
};
export type Log = {
  open(): Promise<void>;
  /** The commits that changed a file. */
  history(path: string): Promise<void>;
};
export type Todo = {
  /** TODO and FIXME comments of the whole project. */
  list(): Promise<{ path: string; line: number; word: string; who: string; text: string }[]>;
};
export type Stats = {
  count(): Promise<{ language: string; files: number; lines: number; size: number }[]>;
};
export type Usage = {
  /** The computer is measured only while someone listens. */
  readonly now: State<UsageNow | undefined>;
};
/** `cpu` and `gpu` in percent, `memory` in bytes, `disk` in bytes a second. */
export type UsageNow = { cpu: number; gpu?: number; memory: number; memoryTotal: number; disk: number };

// docs/plugins/panels/people.md
export interface PluginApis { issues: Issues; github: GitHub; workflows: Workflows }
/** Those on the `issues` branch of the repository. For those on GitHub, use `github.request`. */
export type Issues = {
  list(): Promise<Issue[]>;
  /** Gives its id. `body` has the text of each section of the template, by its title. */
  create(issue: { title: string; fields?: Record<string, string>; body?: Record<string, string> }): Promise<string>;
  setField(id: string, name: string, value: string): Promise<void>;
  open(): Promise<void>;
};
export type Issue = { id: string; title: string; status: string; open: boolean; fields: Record<string, string>; body: string; path: string };
export type GitHub = {
  /** The name of the account, or undefined without one. */
  user(): Promise<string | undefined>;
  /** Such as "pagoru/brisa", when the project is on GitHub. */
  repository(): Promise<string | undefined>;
  /** GitHub's REST API, with the account of the person. */
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
};
export type Workflows = {
  /** The workflow files, with how the last run here went. */
  list(): Promise<{ path: string; state?: "running" | "pass" | "fail" | "skipped" }[]>;
  run(path: string): Promise<void>;
};

// docs/plugins/panels/preview.md
export interface PluginApis { preview: Preview }
export type Preview = {
  /** An address, or a path of the dev server such as "/about". */
  open(address: string): Promise<void>;
  /** The dev servers found in the project. */
  readonly servers: State<string[]>;
  /** Whether it shows a page now, which everything below needs. */
  readonly ready: State<boolean>;
  page(): Promise<PreviewPage>;
  reload(): Promise<void>;
  /** Runs in the page, and gives what JSON can hold. */
  evaluate<T>(code: string): Promise<T>;
  /** A PNG of what shows. */
  screenshot(): Promise<Uint8Array>;
  /** Click, type and wait, as in a test. All of them wait for the element first. */
  click(selector: string): Promise<void>;
  type(selector: string, text: string): Promise<void>;
  waitFor(selector: string, seconds?: number): Promise<void>;
  /** Straight to Chrome's own protocol, for anything else. */
  chrome<T>(method: string, input?: object): Promise<T>;
};
export type PreviewPage = { url: string; title: string };

// docs/plugins/panels/services.md
export interface PluginApis { docker: Docker; s3: S3; database: Database }
export type Docker = {
  /** The services of the Compose files of the project. */
  services(): Promise<DockerService[]>;
  up(service: string): Promise<void>;
  stop(service: string): Promise<void>;
  restart(service: string): Promise<void>;
  /** Opens its logs in a terminal. */
  logs(service: string): Promise<void>;
};
export type DockerService = { name: string; file: string; state: string; health?: string };
/** `connection` is an id or a name. */
export type S3 = {
  connections(): Promise<{ id: string; name: string; stage: "local" | "staging" | "production"; readOnly: boolean }[]>;
  buckets(connection: string): Promise<string[]>;
  list(at: S3Place, next?: string): Promise<{ folders: string[]; files: { key: string; size: number; modified: number }[]; next?: string }>;
  readText(file: S3Place): Promise<string>;
  write(file: S3Place, text: string): Promise<void>;
  remove(file: S3Place): Promise<void>;
  /** An address that works for a while without a key. */
  share(file: S3Place, seconds: number): Promise<string>;
};
/** `key` ends with "/" for a folder. */
export type S3Place = { connection: string; bucket: string; key: string };
/** The connections of the Database panel. `connection` is an id or a name. */
export type Database = {
  connections(): Promise<{ id: string; name: string; kind: string; database: string }[]>;
  /** People are asked when it changes something. */
  query(connection: string, text: string): Promise<DatabaseRows>;
  openTable(connection: string, table: string, database?: string): Promise<void>;
  openQuery(connection: string, text?: string): Promise<void>;
};
export type DatabaseRows = { columns: string[]; rows: (string | null)[][]; changed?: number; more: boolean };

// docs/plugins/permissions.md
export interface Brisa { readonly permissions: Permissions }
export type Permissions = {
  has(name: string, value?: string): boolean;
  /** Asks people: once, always in this project, or no. */
  ask(name: string, value: string, why: string): Promise<boolean>;
};

export {};
