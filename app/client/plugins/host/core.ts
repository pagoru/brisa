/** Typed wrappers for the commands of app/core/src/plugins. */
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "../../invoke";

/** An installed plugin has the checksum of the list, or the address that it came from. */
export type From = { sha256?: string; address?: string; commit?: string };
export type Folder = { id: string; files: Record<string, string>; from?: From | null };
export type Folders = { path: string; installed_path: string; mine: Folder[]; installed: Folder[] };
export type Info = { path: string; folder: boolean; size: number; changed: number; ignored: boolean };
export type Program = { root: string; program: string; args: string[]; cwd: string; env: Record<string, string> };
export type Answer = { status: number; headers: [string, string][]; body: string };
export type ChildEvent = { out: string } | { error: string } | { ended: number };

export const readPlugins = () => invoke<Folders>("plugins_read");
export const watchPlugins = () => invoke<void>("plugins_watch");
/** Writes into the user's plugins folder. `create` refuses a folder that is there. */
export const writePlugins = (files: Record<string, string>, create = false) => invoke<void>("plugins_write", { files, create });
export const removePlugin = (name: string, own: boolean) => invoke<void>("plugin_remove", { name, own });
/** Its passwords are deleted, and what it kept goes to the trash. */
export const forgetData = (name: string) => invoke<void>("plugin_forget", { name });
/** The address of a module with this code. */
export const serveCode = (name: string, code: string) => invoke<string>("plugin_code", { name, code });
export const readData = (plugin: string, name: string) => invoke<string | null>("plugin_data_read", { plugin, name });
/** Some of what a plugin keeps. The rest stays as other windows left it, and they hear of this. */
export type DataChange = { set: Record<string, unknown>; remove: string[] };
export const changeData = (plugin: string, name: string, change: DataChange, from: string) => invoke<void>("plugin_data_change", { plugin, name, change, from });
export const readSecret = (plugin: string, name: string) => invoke<string | null>("plugin_secret_read", { plugin, name });
export const writeSecret = (plugin: string, name: string, value: string | null) => invoke<void>("plugin_secret_write", { plugin, name, value });
export const fileInfo = (path: string) => invoke<Info | null>("plugin_file_info", { path });
/** Where each path leads once links are followed. Null when a link leads nowhere. */
export const realPaths = (paths: string[]) => invoke<(string | null)[]>("plugin_real_paths", { paths });
export const folderOf = (path: string) => invoke<Info[]>("plugin_folder", { path });
export const allFiles = (root: string, ignored: boolean) => invoke<Info[]>("plugin_files", { root, ignored });
export const writeBytes = (path: string, bytes: string) => invoke<void>("plugin_write_bytes", { path, bytes });
export const makeFolder = (path: string) => invoke<void>("plugin_make_folder", { path });
export const moveFile = (from: string, to: string, copy: boolean) => invoke<void>("plugin_move", { from, to, copy });
export const runProgram = (it: Program, input?: string, timeout?: number) => invoke<{ code: number; out: string; error: string }>("plugin_run", { it, input, timeout });
export const writeProgram = (key: string, text: string) => invoke<void>("plugin_write", { key, text });
export const stopProgram = (key: string) => invoke<void>("plugin_stop", { key });
export const findProgram = (root: string, program: string) => invoke<string | null>("plugin_find", { root, program });
export const runGit = (root: string, args: string[]) => invoke<string>("plugin_git", { root, args });
export const fetchUrl = (key: string, url: string, method: string, headers: [string, string][], body?: string) => invoke<Answer>("plugin_fetch", { key, url, method, headers, body });
export const stopFetch = (key: string) => invoke<void>("plugin_fetch_stop", { key });

export function startProgram(key: string, it: Program, heard: (event: ChildEvent) => void) {
  const output = new Channel<ChildEvent>();
  output.onmessage = heard;
  return invoke<void>("plugin_start", { key, it, output });
}

/** Gives the next address when this one leads to another. */
export function downloadUrl(url: string, path: string, sha256: string | undefined, heard: (done: number, whole: number | null) => void) {
  const progress = new Channel<[number, number | null]>();
  progress.onmessage = ([done, whole]) => heard(done, whole);
  return invoke<string | null>("plugin_download", { url, path, sha256, progress });
}

/** Bytes as base64, in parts: the whole at once is too many arguments for a call. */
export function toBase64(bytes: Uint8Array) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

// The Rust half

/** What a plugin asks, says, and what a call of it gave. */
export type CoreEvent = { ask: [number, string] } | { say: string } | { ran: [number, { Ok: string } | { Err: string }] };
export type CoreStart = { key: string; plugin: string; own: boolean; root: string; reads: boolean; job?: { name: string; input: string } };
export const buildCore = (plugin: string) => invoke<{ ready: string } | { wrong: string } | "target" | "cargo">("plugin_core_build", { plugin });
export const prepareRust = () => invoke<void>("plugin_core_prepare");
export const runCore = (key: string, call: number, closure: number, input: string) => invoke<void>("plugin_core_run", { key, call, closure, input });
export const answerCore = (key: string, id: number, text: string) => invoke<void>("plugin_core_answer", { key, id, text });
/** `now` is for jobs: without it they are asked to end by themselves. */
export const stopCore = (key: string, now = true) => invoke<void>("plugin_core_stop", { key, now });
export function startCore(it: CoreStart, heard: (event: CoreEvent) => void) {
  const output = new Channel<CoreEvent>();
  output.onmessage = heard;
  return invoke<string>("plugin_core_start", { it, output });
}
