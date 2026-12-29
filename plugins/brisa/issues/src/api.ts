/** Typed wrappers for the Issues card's commands. The core reads and writes the branch without checking it out. */
import { invoke } from "@brisa/parts/invoke";
import type { File } from "./parse";

export type Waiting = { key: string; text: string };
export type Issues = {
  /** `none`: the repository has no issues branch. */
  state: "ready" | "none" | "norepo";
  /** Its remote, such as `pagoru/brisa`; empty without one. */
  remote: string;
  /** The commit that was read. */
  commit: string;
  template: string;
  files: File[];
  /** Written here and not sent yet. */
  waiting: Waiting[];
  /** Where those sent since Brisa started are now, by the key they waited under. */
  sent: Record<string, string>;
  /** Why the remote could not be read last time, or empty. */
  offline: string;
  /** When it was last read there, since Brisa started. */
  read: number | null;
};

/** The last answer of each project: the files come only when the branch moved. */
const last = new Map<string, Issues>();

/** With `fetch`, asks the remote first and sends what waits. */
export async function issuesRead(root: string, fetch = false): Promise<Issues> {
  const known = last.get(root);
  const found = await invoke<Omit<Issues, "files"> & { files: File[] | null }>("issues_read", { root, fetch, known: known?.commit ?? "" });
  const same = known && known.commit === found.commit;
  const issues = { ...found, files: found.files ?? (same ? known.files : []), template: found.files || !same ? found.template : known.template };
  last.set(root, issues);
  return issues;
}
export const issuesInit = (root: string) => invoke<void>("issues_init", { root });
/** `path` is null when it waits to be sent. `taken`: the number it would have had, when someone took it first. */
export const issuesCreate = (root: string, text: string) => invoke<{ path: string | null; key: string; taken: string | null }>("issues_create", { root, text });
/** Moves the file between `open/` and `closed/` when the status asks for it. Fails when `before` is not what the branch has. */
export const issuesUpdate = (root: string, path: string, before: string, text: string) => invoke<string>("issues_update", { root, path, before, text });
export const issuesSend = (root: string) => invoke<void>("issues_send", { root });
/** Keeps an image here until an issue that links it is saved. Answers its name in the branch's `images/`. */
export const issuesImageAdd = (root: string, name: string, data: string) => invoke<string>("issues_image_add", { root, name, data });
export const issuesImage = (root: string, name: string) => invoke<ArrayBuffer>("issues_image", { root, name });
/** The picture on the clipboard as PNG in base64, where the paste event does not have it (Linux). */
export const issuesClipboardImage = () => invoke<string | null>("issues_clipboard_image");
export const issuesDiscard = (root: string, key: string) => invoke<void>("issues_discard", { root, key });
