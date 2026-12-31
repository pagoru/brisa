/**
 * A zip that is open in a card. Its files are `<zip>/<entry>`. What is done to them stays in memory, one step
 * at a time, until the zip is saved.
 */
import { listen } from "@tauri-apps/api/event";
import { invoke } from "../invoke";
import type { DockviewApi } from "dockview-react";
import type { GitStatus } from "../backend";
import { choose, message } from "../dialog";
import { flushEditors } from "../temp";

const ZIP = /\.(zip|jar|war|ear|apk|aar|ipa|whl|vsix|xpi|nupkg|docx|xlsx|pptx|odt|ods|odp|epub)$/i;
/** Zips by their content, whatever their name. */
const sniffed = new Set<string>();
export const markZip = (path: string) => void sniffed.add(path);
export const isZip = (path: string) => ZIP.test(path) || sniffed.has(path);

/** `undo` and `redo` name the step they would take; `changes` counts the files that differ from the saved zip; `size` is unpacked. */
export type ZipState = { undo: string | null; redo: string | null; changes: number; files: number; size: number };
/** What a step did, for the tabs to follow: the file it is about and the renames, as they are after it. */
export type Step = { label: string; path: string | null; renames: [from: string, to: string][] };

/** Each `zipOpen` needs its `zipClose`. Unsaved changes stay for the next time. */
export const zipOpen = (zip: string) => invoke<void>("zip_open", { zip });
export const zipClose = (zip: string) => invoke<void>("zip_close", { zip });
/** The files that differ from the saved zip, as `gitStatus` has them. */
export const zipStatus = (zip: string) => invoke<GitStatus>("zip_status", { zip });
export const zipState = (zip: string) => invoke<ZipState>("zip_state", { zip });
export const zipUndo = (zip: string) => invoke<Step | null>("zip_undo", { zip });
export const zipRedo = (zip: string) => invoke<Step | null>("zip_redo", { zip });
/** Writes the zip, or a copy of it at `to`, which leaves the zip and its unsaved changes as they are. */
export const zipSave = (zip: string, to?: string) => invoke<void>("zip_save", { zip, to });
/** Forgets the changes that were not saved. */
export const zipDiscard = (zip: string) => invoke<void>("zip_discard", { zip });
export const onZipChanged = (zip: string, run: () => void) => listen<string>("zip-changed", ({ payload }) => payload === zip && run());

/** The zip cards on screen, so that the window's shortcuts act inside the one in front. */
export const openZips = new Map<string, { dock: DockviewApi; find: (replace: boolean) => void }>();

/** Asks about unsaved changes before a zip's card closes. False to keep it open. */
export async function mayClose(zip: string) {
  // What was just typed counts.
  await flushEditors(zip).catch(() => {});
  const changes = await zipState(zip).then((state) => state.changes, () => 0);
  if (!changes) return true;
  const name = zip.slice(zip.lastIndexOf("/") + 1);
  const answer = await choose(`Save the changes to ${name}?`, { title: "Unsaved zip", kind: "warning" }, ["Cancel", "Don't Save", "Save"], "Cancel");
  if (answer === "Cancel") return false;
  try {
    await (answer === "Save" ? zipSave(zip) : zipDiscard(zip));
    return true;
  } catch (e) {
    await message(String(e), { title: `Could not save ${name}`, kind: "error" });
    return false;
  }
}
