/** Typed wrappers for the Git card's commands in app/core/src/git. */
import { invoke } from "@tauri-apps/api/core";

export type Kind = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict";
export type Change = { path: string; old: string | null; kind: Kind };
export type Overview = {
  /** The repository's top folder; change paths are relative to it. */
  top: string;
  /** Empty when HEAD is detached. */
  branch: string;
  /** Empty before the first commit. */
  head: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  operation: "merge" | "rebase" | "cherry-pick" | "revert" | null;
  changes: Change[];
};
export type Ref = {
  full: string;
  remote: string | null;
  name: string;
  upstream: string;
  track: string;
  current: boolean;
  worktree: string | null;
};
export type Commit = {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  time: number;
  refs: string[];
  subject: string;
};

export const overview = (root: string) => invoke<Overview | null>("git_overview", { root });
export const refs = (root: string) => invoke<Ref[]>("git_refs", { root });
export const log = (root: string, limit: number, from: string | null) =>
  invoke<Commit[]>("git_log", { root, limit, from });
export const commit = (root: string, paths: string[], message: string, amend: boolean) =>
  invoke<void>("git_commit", { root, paths, message, amend });
export const lastCommit = (root: string) => invoke<{ message: string; pushed: boolean }>("git_last_commit", { root });
export const createBranch = (root: string, branch: string, start: string, checkout: boolean) =>
  invoke<void>("git_create_branch", { root, branch, start, checkout });
export const track = (root: string, remote: string, branch: string) => invoke<void>("git_track", { root, remote, branch });
export const renameBranch = (root: string, branch: string, to: string) =>
  invoke<void>("git_rename_branch", { root, branch, to });
export const uniqueCommits = (root: string, branch: string) => invoke<number>("git_unique_commits", { root, branch });
export const deleteBranch = (root: string, branch: string, force: boolean) =>
  invoke<void>("git_delete_branch", { root, branch, force });
export const deleteRemoteBranch = (root: string, remote: string, branch: string) =>
  invoke<void>("git_delete_remote_branch", { root, remote, branch });
