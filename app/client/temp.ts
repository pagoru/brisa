/** Temporary projects. The folders are made and deleted by app/core/src/temp.rs. */
import { save } from "@tauri-apps/plugin-dialog";
import { loadWorkspace, saveWorkspace, tempSave } from "./backend";

export const isTemp = (root: string) => /[\\/]brisa-temp[\\/]/.test(root);

/**
 * Sent to the editors of `root`, which add the write they started. With `moving`, only the editors
 * of that file or folder answer, and unsaved text may stay a draft when auto save is off.
 * With `quiet`, only what auto save holds back is written, and nothing is asked or fails.
 * With `quitting`, everything of every project answers, and nothing is saved that auto save would not.
 */
export type Flush = { root: string; writes: Promise<void>[]; moving?: string; quitting?: boolean; quiet?: boolean };

/** Waits until every editor has written its file, and throws if one could not. */
export async function flushEditors(root: string, moving?: string) {
  const detail: Flush = { root, writes: [], moving };
  window.dispatchEvent(new CustomEvent("brisa:flush", { detail }));
  await Promise.all(detail.writes);
}

/** Writes the edits auto save still holds back, before git or a task reads the files. */
export async function settleEditors(root: string) {
  const detail: Flush = { root, writes: [], quiet: true };
  window.dispatchEvent(new CustomEvent("brisa:flush", { detail }));
  await Promise.all(detail.writes);
}

/** Waits until all that a restart would lose is on disk: files, drafts, layouts and open projects. */
export async function flushAll() {
  const detail: Flush = { root: "", writes: [], quitting: true };
  window.dispatchEvent(new CustomEvent("brisa:flush", { detail }));
  await Promise.all(detail.writes);
}

/**
 * Asks where, then moves the temporary project there. Returns the new folder, or null if cancelled.
 * `layout` is the current workspace state, so open files and cards move along.
 */
export async function saveAsProject(root: string, layout: () => string) {
  const dest = await save({ title: "Save as Project", defaultPath: "my-project", canCreateDirectories: true });
  if (!dest) return null;
  await flushEditors(root);
  await saveWorkspace(root, layout());
  await tempSave(root, dest);
  // Open files are saved with their full paths, so point them at the new folder.
  const escaped = (path: string) => JSON.stringify(path).slice(1, -1);
  const moved = await loadWorkspace(dest);
  if (moved) await saveWorkspace(dest, moved.replaceAll(escaped(root), escaped(dest)));
  return dest;
}
