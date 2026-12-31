/** Typed wrappers for the Rust commands in app/core. */
import type { Server } from "./preview/servers";
import type { Index } from "./php/arrays/state";
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./invoke";
import { startTask, track } from "./background";
import type { Item } from "./archive/tree";
import type { Options } from "./find/options";
import type { Fetched } from "./sync/merge";

export type Entry = { name: string; path: string; dir: boolean };

/** Text for the cursor from a local model; `null` when a newer question with the same key or `cancelAi` ended it. */
export const completeAi = (key: string, endpoint: string, model: string, prefix: string, suffix: string) =>
  invoke<string | null>("ai_complete", { key, endpoint, model, prefix, suffix });
export type AiStatus = { version: string; installed: boolean; loaded: boolean };
/** How Ollama is, and whether it has the model. Fails with what to do when it does not answer. */
export const aiStatus = (endpoint: string, model: string) => invoke<AiStatus>("ai_status", { endpoint, model });
export const cancelAi = (key: string) => invoke<void>("ai_cancel", { key });

/** Edits that are not in the project's folder yet, copied to Brisa's own in case it never gets to write them. */
export type Recovered = { path: string; text: string; /** When it was copied, in ms. */ at: number; /** What is on disk now; `null` when the file is gone. */ disk: string | null; /** The disk changed after the copy was made. */ changed: boolean };
/** Keeps an edit in the core's memory, written on quit. With `copy` it also outlives a crash. */
/** A setting of the project's own Git configuration that names a program; `module` is the submodule that has it, or empty. */
export type GitProgram = { module: string; name: string; value: string };
export type TrustQuestion = { id: string; settings: GitProgram[] };
/** What to ask before Git is used in the project, or null. */
export const trustQuestion = (root: string) => invoke<TrustQuestion | null>("trust_question", { root });
export const trustAccept = (root: string, id: string) => invoke<void>("trust_accept", { root, id });

export const recoveryHold = (root: string, path: string, base: string, text: string, copy: boolean) => invoke<void>("recovery_hold", { root, path, base, text, copy });
export const recoveryClear = (path: string) => invoke<void>("recovery_clear", { path });
/** Forgets what a crash left of these files. */
export const recoveryDrop = (paths: string[]) => invoke<void>("recovery_drop", { paths });
export const recoveryList = (root: string) => invoke<Recovered[]>("recovery_list", { root });

export const missingFolders = (paths: string[]) => invoke<string[]>("missing_folders", { paths });
export const updateReady = () => invoke<boolean>("update_ready");
export type UpdateStatus = {
  version: string;
  commit: string;
  date: string;
  branch: string;
  installed: number | null;
  can_update: boolean;
  restarts: boolean;
  running: boolean;
  failed: boolean;
  reason: string;
  log: string;
};
export type Latest = {
  name: string;
  commit: string;
  available: boolean;
  unknown: boolean;
  changes: { commit: string; date: string; subject: string; new: boolean }[];
};
export const quit = () => invoke<void>("quit");
export const updateStatus = () => invoke<UpdateStatus>("update_status");
export const updateCheck = (channel: string) => track("Checking for updates", () => invoke<Latest>("update_check", { channel }), { key: "update-check" });
/** What a commit is and where it comes from. Fails for one that is on no branch or release of Brisa's repository. */
export type UpdateOffer = { commit: string; subject: string; author: string; place: string };
export const updateOffer = (commit: string) =>
  track(`Looking up ${commit.slice(0, 8)}`, () => invoke<UpdateOffer>("update_offer", { commit }), { key: "update-offer" });
/** The update shown as a background task in this window, if any. */
let following = false;
const WATCH_MS = 3000;

/** Shows the running update as one background task until it ends, whoever started it. */
async function followUpdate(label: string, detail = "Building on this computer") {
  if (following) return;
  following = true;
  const task = startTask(label, { detail, key: "update" });
  let gone = 0;
  try {
    for (;;) {
      await new Promise((done) => setTimeout(done, 2000));
      const status = await updateStatus().catch(() => undefined);
      if (!status) continue;
      // The script may not have taken its lock yet right after starting.
      if (status.running) gone = 0;
      else if (++gone < 2) continue;
      else {
        if (status.failed) task.fail(status.reason || "The update failed. See Settings > Updates.");
        else task.done();
        return;
      }
    }
  } finally {
    following = false;
  }
}

/** Starts an update and shows it as a background task until the script ends. */
export async function updateStart(channel: string, commit?: string) {
  await invoke<void>("update_start", { channel, commit });
  void followUpdate(commit ? `Installing ${commit.slice(0, 8)}` : "Updating Brisa");
}

/**
 * Shows updates this window did not start itself: the automatic one at launch, one from the
 * `brisa` command or from another window. Returns the stop function.
 */
export function watchUpdates() {
  let stopped = false;
  const look = async () => {
    if (stopped || following) return;
    const status = await updateStatus().catch(() => undefined);
    if (status?.running && !following && !stopped) void followUpdate("Updating Brisa", "Started outside this window");
  };
  void look();
  const timer = setInterval(look, WATCH_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
export const updateRestart = (folder: string | null) => invoke<void>("update_restart", { folder });
export const openWindow = (folder: string) => invoke<void>("open_window", { folder });
export const initialProject = () => invoke<string | null>("initial_project");
export const readDir = (path: string) => invoke<Entry[]>("read_dir", { path });
export type GitStatus = Record<string, "modified" | "added" | "untracked" | "ignored">;
export const gitStatus = (root: string) => invoke<GitStatus>("git_status", { root });
/** Names of a folder that git ignores. Empty when the folder itself is ignored. */
export const gitIgnoredIn = (folder: string) => invoke<string[]>("git_ignored_in", { folder });
export type Branches = { current: string; local: string[]; remote: string[] };
export const gitBranches = (root: string) => invoke<Branches | null>("git_branches", { root });
/** The names PHP files declare and call; `known` has the stamps of the files already read. */
export const phpIndex = (root: string, known: Record<string, string>) => invoke<Index>("php_index", { root, known });
export const listFiles = (root: string) => invoke<string[]>("list_files", { root });
export type Match = {
  path: string;
  line: number;
  column: number;
  length: number;
  before: string;
  found: string;
  after: string;
  /** The whole match and what goes in its place, when a replacement was given. */
  swap?: { from: string; to: string };
};
export type Matches = { matches: Match[]; files: number; more: boolean };
/** A place in the results. Columns are the ones of the editor. */
export type Start = { path: string; line: number; column: number };
/** `mask` is names such as `*.php, !*.test.php`; `to` replaces each match; `unsaved` is text that is not on disk yet, by path; `start` leaves out what is before. */
type Search = { mask?: string; to?: string; unsaved?: Record<string, string>; start?: Start };
/** `folder` (relative to the project) limits the search to it. */
export const findInFiles = (root: string, query: string, options: Options, folder = "", more: Search = {}) =>
  invoke<Matches>("find_in_files", { root, query, options, folder, ...more });
/** `jobs` limits the run to those jobs. */
export const workflowCommand = (path: string, jobs?: string[]) => invoke<string>("workflow_command", { path, jobs });
export const trashPath = (root: string, path: string) => invoke<void>("trash_path", { root, path });
/** Returns the new path. What git tracks is renamed in git too. */
export const renamePath = (root: string, path: string, name: string) =>
  invoke<string>("rename_path", { root, path, name });
/** What moving `paths` into `folder` would do: the moves (folders that merge are listed file by file), their count of files. */
export const planMove = (root: string, paths: string[], folder: string) =>
  invoke<import("./move").MovePlan>("plan_move", { root, paths, folder });
/** Does the moves; tracked files by `git mv`. Rejects when a destination is taken and not marked `replace`. */
export const movePaths = (root: string, moves: import("./move").Move[], merged: string[]) =>
  invoke<void>("move_paths", { root, moves, merged });
/** What copying `paths` (from anywhere) into `folder` would do. A copy into its own folder is named `name copy.ext`. */
export const planCopy = (root: string, paths: string[], folder: string) =>
  invoke<import("./move").MovePlan>("plan_copy", { root, paths, folder });
/** Does the copies; a taken destination marked `replace` goes to the Trash first. */
export const copyPaths = (root: string, copies: import("./move").Move[]) => invoke<void>("copy_paths", { root, copies });
/** Trashes files that were cut outside the project and copied in. */
export const trashOutside = (paths: string[]) => invoke<void>("trash_outside", { paths });
/** Puts files on the system clipboard, for the file manager and other apps. */
export const clipboardSetFiles = (paths: string[], cut: boolean) => invoke<void>("clipboard_set_files", { paths, cut });
/** The files on the system clipboard, and whether another app cut them. */
export const clipboardFiles = () => invoke<{ paths: string[]; cut: boolean }>("clipboard_files");
/** Creates an empty file or folder in `folder` and returns its path. */
export const createPath = (root: string, folder: string, name: string, dir: boolean) =>
  invoke<string>("create_path", { root, folder, name, dir });
/** Copies next to the original, and returns the copy's path. */
export const duplicatePath = (root: string, path: string) => invoke<string>("duplicate_path", { root, path });
export const revealPath = (path: string) => invoke<void>("reveal_path", { path });
export const readFile = (path: string) => invoke<string>("read_file", { path });
export const readBytes = (path: string) => invoke<ArrayBuffer>("read_bytes", { path });
export type Listing = { items: Item[]; more: boolean };
export const archiveList = (path: string) => invoke<Listing>("archive_list", { path });
export const archiveRead = (path: string, index: number, name: string) =>
  invoke<ArrayBuffer>("archive_read", { path, index, name });
/** Whether the file starts like a zip, whatever its name says. */
export const archiveIsZip = (path: string) => invoke<boolean>("archive_is_zip", { path });
export const archiveStamp = (path: string) => invoke<string>("archive_stamp", { path });
/** Shows the Web Preview of a project in its own window (a process of its own), which is started once and then reused. */
export const openPreviewWindow = (folder: string, url?: string) => invoke<void>("preview_window_open", { folder, url: url ?? null });
/** Set when this window is a preview window: its address (empty when none). */
export const previewWindowMode = () => invoke<string | null>("preview_window_mode");
/** Tells the project's preview window which servers the terminals of this window run. */
export const sharePreviewServers = (folder: string, servers: Server[]) => invoke<void>("preview_window_share", { folder, servers });
/** What the other windows asked this preview window, and the servers they shared. */
export const readPreviewWindow = (folder: string) =>
  invoke<{ ask: { url: string | null; at: number } | null; servers: Server[] }>("preview_window_read", { folder });
/** Opens an address in the system browser. */
export const openOutside = (url: string) => invoke<void>("open_url", { url });
/** Which of these ports of this computer accept connections. */
export const openPorts = (ports: number[]) => invoke<number[]>("preview_ports_open", { ports });
/** Serves the project's files on a port of their own until closed, for the Web Preview. */
export const pagesOpen = (root: string) => invoke<{ id: number; origin: string }>("pages_open", { root });
export const pagesClose = (id: number) => invoke<void>("pages_close", { id });
/** Whether a file the preview loaded has changed since. */
export const pagesChanged = (id: number) => invoke<boolean>("pages_changed", { id });
/** What the core says of formatting a file (app/core/src/format/mod.rs). */
export type FormatAnswer = { kind: "text"; text: string } | { kind: "server" } | { kind: "download" } | { kind: "missing"; why: string };
/** Which plugins are on: Prettier, and the one of the language of the file. */
export type FormatOn = { prettier: boolean; language: boolean };
/** `asked` is false on save, which only formats where the project chose how. */
export const formatText = (root: string, path: string, text: string, range: { from: number; to: number } | undefined, asked: boolean, on: FormatOn) =>
  invoke<FormatAnswer>("format_text", { root, path, text, range: range ? [range.from, range.to] : null, asked, on });
/** Downloads the Prettier for projects that pin none. */
export function downloadFormatter(onProgress: (message: string) => void) {
  const progress = new Channel<string>();
  progress.onmessage = onProgress;
  return invoke<void>("format_download", { progress });
}
/** The `printWidth` Prettier's config files give each path. `null`: lines have no limit. */
export const printWidths = (root: string, paths: string[]) => invoke<(number | null)[]>("print_widths", { root, paths });
/** With `expected`, it fails when the file no longer has that text. */
export const writeFile = (path: string, content: string, expected?: string) => invoke<void>("write_file", { path, content, expected });
export const loadWorkspace = (root: string) => invoke<string | null>("load_workspace", { root });
export const saveWorkspace = (root: string, json: string) => invoke<void>("save_workspace", { root, json });
/** Local state in `<project>/.brisa/<name>.json`, which git ignores. `name` is lowercase letters and dashes. */
export const loadCache = (root: string, name: string) => invoke<string | null>("load_cache", { root, name });
export const saveCache = (root: string, name: string, json: string) => invoke<void>("save_cache", { root, name, json });
export const tempCreate = (template?: string) => invoke<string>("temp_create", { template });
export type TemplateChoice = {
  id: string;
  label: string;
  desc: string;
  run: string;
  entry: string;
  files: { path: string; content: string }[];
};
export type GithubStatus = { installed: boolean; version: string; login: string | null };
export const githubStatus = () => invoke<GithubStatus>("github_status");
/** Opens the browser and returns the one-time code. The `github-login` event says how it ended. */
export const githubLogin = () => invoke<string>("github_login");
export const githubLoginCancel = () => invoke<void>("github_login_cancel");
export const githubLogout = () => invoke<void>("github_logout");
export const templateEntry = (root: string) => invoke<string | null>("template_entry", { root });
export const templateList = () => invoke<TemplateChoice[]>("template_list");
export const projectCreate = (parent: string, name: string, template: string, gitInit: boolean) =>
  invoke<string>("project_create", { parent, name, template, gitInit });
export const tempDiscard = (root: string) => invoke<void>("temp_discard", { root });
export const tempSave = (root: string, dest: string) => invoke<void>("temp_save", { root, dest });
export const watch = (root: string) => invoke<void>("watch", { root });
export const unwatch = (root: string) => invoke<void>("unwatch", { root });

export type SettingsFile = { path: string; text: string | null };
export const readSettings = () => invoke<{ user: SettingsFile; local: SettingsFile }>("settings_read");
export const writeSettings = (text: string, local: boolean) => invoke<void>("settings_write", { text, local });
/**
 * Replaces a settings file that still holds `before`; false if it does not. With `version` it first
 * copies the file to `settings.json.v<version>`.
 */
export const migrateSettings = (before: string, after: string, local: boolean, version?: number) =>
  invoke<boolean>("settings_migrate", { before, after, local, version });
export const writeSettingsSchema = (text: string) => invoke<void>("settings_write_schema", { text });
/** `synced`: the views that also sync between computers (views-synced.json), else views.json. */
export const viewsRead = (synced = false) => invoke<string | null>("views_read", { synced });
export const viewsWrite = (text: string, synced = false) => invoke<void>("views_write", { text, synced });
export const watchSettings = () => invoke<void>("settings_watch");

export type SchemeText = { name: string; text: string };
export const schemesRead = () => invoke<{ path: string; files: SchemeText[] }>("schemes_read");
export const schemeCreate = (name: string, text: string) => invoke<void>("scheme_create", { name, text });

export const syncConfigRead = () => invoke<string | null>("sync_config_read");
export const syncConfigWrite = (text: string) => invoke<void>("sync_config_write", { text });
/** `file` is `settings.json` (the default), `projects.json` or `schemes.json`. */
export const syncFetch = (address: string, file?: string) => invoke<Fetched>("sync_fetch", { address, file });
export const syncApply = (expected: string | null, merged: string, head: string | null, file?: string) =>
  invoke<boolean>("sync_apply", { expected, merged, head, file });
export const projectsRead = () => invoke<string | null>("projects_read");
export const projectsWrite = (text: string) => invoke<void>("projects_write", { text });
export const projectOrigins = (paths: string[]) => invoke<(string | null)[]>("project_origins", { paths });
export type GithubRepo = {
  nameWithOwner: string;
  owner: string;
  description: string;
  isPrivate: boolean;
  url: string;
  /** ISO date of the last push. */
  pushedAt: string;
};
export const githubRepos = () => invoke<GithubRepo[]>("github_repos");
export const projectClone = (address: string, parent: string, name: string) =>
  track("Cloning", () => invoke<string>("project_clone", { address, parent, name }), { detail: address });
export const githubCreateRepo = (name: string, isPrivate: boolean) =>
  invoke<string>("github_create_repo", { name, private: isPrivate });
export const gitAddOrigin = (root: string, address: string) => invoke<void>("git_add_origin", { root, address });
export const projectGitInit = (root: string) => invoke<void>("project_git_init", { root });
export const syncVisibility = (address: string) => invoke<string | null>("sync_visibility", { address });
export const syncCreateRepository = () =>
  invoke<{ address: string; visibility: string }>("sync_create_repository");

export type Manifest = { dir: string; name: string; content: string };
export const composeFiles = (root: string) => invoke<string[]>("compose_files", { root });
export const composeServices = (file: string) => invoke<string>("compose_services", { file });
export const composeContainers = (file: string) => invoke<string>("compose_containers", { file });
export const composeAction = (file: string, action: string, service?: string) => invoke<void>("compose_action", { file, action, service });
export const containerAction = (name: string, action: string) => invoke<void>("container_action", { name, action });
export const dockerContainers = () => invoke<string>("docker_containers");
export const findManifests = (root: string) => invoke<Manifest[]>("find_manifests", { root });

export type ToolStatus = { name: string; version: string; error: string | null };
/** Downloads the versions pinned in `cwd` that are missing. */
export function prepareToolchain(cwd: string, onProgress: (message: string) => void = () => {}) {
  const progress = new Channel<string>();
  progress.onmessage = onProgress;
  return invoke<ToolStatus[]>("toolchain_prepare", { cwd, progress });
}
export type Suggestion = { tool: string; version: string; source: "global" | "package.json" | ".nvmrc" | "downloaded" };
export const toolchainSuggest = (cwd: string) => invoke<Suggestion[]>("toolchain_suggest", { cwd });
export const toolchainPins = (cwd: string) => invoke<string>("toolchain_pins", { cwd });

/** `background`: the service that scans the whole project, at low priority, apart from the one that answers the editor. */
export function startTypes(root: string, onLine: (line: string) => void, background = false) {
  const output = new Channel<string>();
  output.onmessage = onLine;
  return invoke<void>("types_start", { root, background, output });
}
export const sendTypes = (root: string, line: string, background = false) => invoke<void>("types_send", { root, background, line });
export type LanguageProgram = { name: string; path: string | null; version: string | null; error: string | null; container: string | null };
/** Where the programs of a language are, as the project would use them, and whether they work. */
export const languagePrograms = (root: string, language: string, path: string, container: string) =>
  invoke<LanguageProgram[]>("language_programs", { root, language, path, container });
/** Downloads a program into Brisa's own cache. Resolves with what was done. */
export function installLanguageProgram(program: string, onProgress: (message: string) => void = () => {}) {
  const progress = new Channel<string>();
  progress.onmessage = onProgress;
  return invoke<string>("language_install", { program, progress });
}
export type PhpPlace = { container: string | null; dir: string | null; version: string | null };
/** The container that runs PHP or Composer for a project, and `dir` inside it. All `null` when it is on this computer. */
export const phpPlace = (root: string, dir: string, program: "php" | "composer", container: string) =>
  invoke<PhpPlace>("php_place", { root, dir, program, container });
/** Starts a language server: the one at `path`, or the one installed when it is empty. `onEnd` gets why it ended, if it did by itself. */
export function startLsp(root: string, server: string, path: string, onMessage: (message: string) => void, onEnd: (reason: string) => void) {
  const output = new Channel<{ message: string } | { ended: string }>();
  output.onmessage = (event) => ("message" in event ? onMessage(event.message) : onEnd(event.ended));
  return invoke<void>("lsp_start", { root, server, path, output });
}
export const sendLsp = (root: string, server: string, message: string) => invoke<void>("lsp_send", { root, server, message });
/** Stops one server of a project, or all of them. */
export const stopLsp = (root: string, server?: string) => invoke<void>("lsp_stop", { root, server });
export const stopTypes = (root: string) => invoke<void>("types_stop", { root });

/** `onData` gets one piece of output at a time; the next comes after `readyPty`. */
/** Starts a shell, or a `task` in one, which then ends with it. An empty piece of data is the end. */
export function spawnPty(id: string, cwd: string, cols: number, rows: number, onData: (data: Uint8Array) => void, task?: string) {
  const output = new Channel<ArrayBuffer>();
  output.onmessage = (data) => onData(new Uint8Array(data));
  return invoke<void>("pty_spawn", { id, cwd, task, cols, rows, output });
}
export const writePty = (id: string, data: string) => invoke<void>("pty_write", { id, data });
export const resizePty = (id: string, cols: number, rows: number) => invoke<void>("pty_resize", { id, cols, rows });
/** The last output was handled: the next piece may come. */
export const readyPty = (id: string) => invoke<void>("pty_ready", { id });
export const killPty = (id: string) => invoke<void>("pty_kill", { id });
/** The exit code of a task that ended. */
export const ptyExitCode = (id: string) => invoke<number | null>("pty_exit_code", { id });
/** What each busy terminal is running, by terminal id. */
export const ptyJobs = () => invoke<Record<string, string>>("pty_jobs");

/** The ports each terminal's processes listen on, by terminal id. */
export const ptyPorts = () => invoke<Record<string, number[]>>("pty_ports");

export type Presence = { project: string | null; card: string };
/** Discord Rich Presence. `null` clears it. Silent when Discord is not running. */
export const presenceSet = (presence: Presence | null) => invoke<void>("presence_set", { presence }).catch(() => {});

/** A package that exports a name, from `registry_search`: what the preview card shows, and what to add. */
export type RegistryHit = {
  source: "std" | "jsr" | "npm";
  scope: string;
  package: string;
  id: string;
  specifier: string;
  name: string;
  kind: string;
  signature: string;
  doc: string;
  version: string;
  description: string;
  score: number | null;
  /** Downloads in the last week, from npm. */
  weekly?: number | null;
  compat: { deno: boolean; node: boolean; bun: boolean; browser: boolean; workerd: boolean };
  updated: string;
  repo: string;
  value: string;
  /** The range for a package.json, `^version`. */
  range: string;
  link: string;
};
/** Packages of one registry (`std`, `jsr` or `npm`) that export a name like `query`. Asks the registry, so call it on request only. `id` numbers the search for `registryCancel`. */
export const registrySearch = (id: number, registry: string, query: string) => invoke<RegistryHit[]>("registry_search", { id, registry, query });
/** Gives up a search: its request stops. The search then fails with "cancelled". */
export const registryCancel = (id: number) => invoke<void>("registry_cancel", { id }).catch(() => {});
export type RegistryConfig = { path: string; kind: "deno" | "node"; known: string[] };
/** The `deno.json` or `package.json` that governs a file, and the names it already lists; `null` when none does. */
export const registryConfig = (root: string, file: string) => invoke<RegistryConfig | null>("registry_config", { root, file });
export type RegistryApplied = { edit: { at: number; text: string } | null; install: string | null };
/** Adds the package to the config that governs the file; answers where the open file should import the name, and the folder to `npm install` in for a new dependency. */
export const registryApply = (root: string, file: string, content: string, hit: RegistryHit) =>
  invoke<RegistryApplied>("registry_apply", {
    root,
    file,
    content,
    source: hit.source,
    name: hit.name,
    specifier: hit.specifier,
    key: hit.id,
    value: hit.value,
    range: hit.range,
  });
/** A library that an import names, or one with a similar name. */
export type Library = {
  source: "std" | "jsr" | "npm";
  id: string;
  version: string;
  description: string;
  repo: string;
  updated: string;
  weekly: number | null;
  /** The imported names that it really exports. Only JSR shows its files. */
  exports: string[];
  signature: string;
  /** The package name the import has once this is installed. */
  key: string;
  value: string;
  /** The package with its types, when it has none of its own. */
  types: { id: string; value: string } | null;
  link: string;
};
/** `listed`: the config names it already. `installed`: it is on disk. `run`: the command that installs it, empty for Deno. */
export type Lookup = { config: string; kind: "deno" | "node"; listed: boolean; installed: boolean; run: string; exact: Library[]; similar: Library[] };
type LookupOptions = { id: number; root: string; file: string; specifier: string; names: string[]; wide: boolean; jsr: boolean; npm: boolean };
/** The library that an import names, and, with `wide` or when there is none, the ones with a similar name. `registryCancel` gives it up. */
export const registryLookup = (options: LookupOptions) => invoke<Lookup>("registry_lookup", options);
/** Adds a library to the config that governs the file and, in a Node project, installs it. */
export const registryAdd = (root: string, file: string, library: Library) => invoke<void>("registry_add", { root, file, library });
/** Runs the project's package manager `install` in a folder of the project, with the pinned Node. */
export const registryInstall = (root: string, dir: string) => invoke<string>("registry_install", { root, dir });
/** One thing Brisa keeps on disk. `kept` is the part of `size` that is in use and stays. */
export type StorageItem = {
  id: string;
  path: string;
  size: number;
  kept: number;
  open: number;
  pinned: string[];
  used: boolean;
  busy: boolean;
};
/** The size of all that Brisa keeps. `projects` are the folders whose pinned runtimes count. */
export const storageUsage = (root: string, projects: string[]) => invoke<StorageItem[]>("storage_usage", { root, projects });
export const storageClear = (id: string) => invoke<void>("storage_clear", { id });
