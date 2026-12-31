/** Reload from Disk: drops what Brisa holds of some files and reads them again, for a change it did not notice. */
import type { DockviewApi } from "dockview-react";
import { readDir, relistFiles } from "./backend";
import { ask, message } from "./dialog";
import { buffers } from "./editor/buffers";
import { changed } from "./git/repo";
import { baseName, closeNow } from "./project";
import { within } from "./rename";

const real = {
  ask,
  message,
  relist: relistFiles,
  /** Whether a file is still in its folder. One that is there but cannot be read is not gone. */
  exists: (path: string) => readDir(path.slice(0, path.lastIndexOf("/")) || "/").then((all) => all.some((e) => e.path === path), () => false),
  /** Closes the tabs of a file that is gone. */
  close: (dock: DockviewApi, path: string) => closeNow(dock, dock.panels.filter((p) => p.view.contentComponent === "editor" && p.params?.path === path)),
  changed: (root: string) => changed(root, false, true),
};

/** `paths` are files and folders, the project folder too. Nothing happens when the person keeps their edits. */
export async function reloadFromDisk(root: string, dock: DockviewApi, paths: string[], use = real) {
  const open = [...buffers].filter(([path, it]) => it.root === root && paths.some((p) => within(path, p)));
  // Leaving the editor for the menu may have started a save.
  await Promise.all(open.map(([, it]) => it.settled()));
  const edited = open.filter(([, it]) => it.dirty()).map(([path]) => baseName(path));
  if (edited.length) {
    const shown = edited.slice(0, 8).join("\n") + (edited.length > 8 ? `\n…and ${edited.length - 8} more` : "");
    const text = edited.length === 1 ? `${edited[0]} has changes that are not saved. Reload it and lose them?` : `These files have changes that are not saved. Reload them and lose the changes?\n\n${shown}`;
    if (!(await use.ask(text, { title: "Reload from Disk", kind: "warning", okLabel: "Reload", danger: true }))) return;
  }
  const failed: string[] = [];
  await Promise.all(open.map(async ([path, it]) => {
    try {
      await it.reload();
    } catch (error) {
      // What was typed in a file that is gone is not anywhere else, so its tab stays.
      if (!(await use.exists(path)) && !it.dirty()) use.close(dock, path);
      else failed.push(`${baseName(path)}: ${error}`);
    }
  }));
  await use.relist(root).catch(() => {});
  use.changed(root);
  if (failed.length) await use.message(failed.join("\n"), { title: "Could not reload", kind: "error" });
}
