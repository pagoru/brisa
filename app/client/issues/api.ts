/** Typed wrappers for the Issues card's commands. The core reads and writes the branch without checking it out. */
import { invoke } from "../invoke";
import type { File } from "./parse";

export type Waiting = { key: string; text: string };
export type Issues = {
  /** `none`: the repository has no issues branch. */
  state: "ready" | "none" | "norepo";
  /** Its remote, such as `pagoru/brisa`; empty without one. */
  remote: string;
  template: string;
  files: File[];
  /** Written here and not sent yet. */
  waiting: Waiting[];
  /** Why the remote could not be read, and the time of what is shown. */
  offline: boolean;
  read: number;
};

export const issuesRead = (root: string, fetch = false) => invoke<Issues>("issues_read", { root, fetch });
export const issuesInit = (root: string) => invoke<void>("issues_init", { root });
/** `path` is null when it waits to be sent. `taken`: the number it would have had, when someone took it first. */
export const issuesCreate = (root: string, text: string) => invoke<{ path: string | null; key: string; taken: string | null }>("issues_create", { root, text });
/** Moves the file between `open/` and `closed/` when the status asks for it. Fails when `before` is not what the branch has. */
export const issuesUpdate = (root: string, path: string, before: string, text: string) => invoke<string>("issues_update", { root, path, before, text });
export const issuesSend = (root: string) => invoke<void>("issues_send", { root });
export const issuesDiscard = (root: string, key: string) => invoke<void>("issues_discard", { root, key });
