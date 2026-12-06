/** Temporary projects. The folders are made and deleted by app/core/src/temp.rs. */
import { save } from "@tauri-apps/plugin-dialog";
import { loadWorkspace, saveWorkspace, tempSave } from "./backend";

export const isTemp = (root: string) => /[\\/]brisa-temp[\\/]/.test(root);

/** Sent to the editors of `root`, which add the write they started. */
export type Flush = { root: string; writes: Promise<void>[] };

/** Waits until every editor has written its file, and throws if one could not. */
async function flushEditors(root: string) {
  const detail: Flush = { root, writes: [] };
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
