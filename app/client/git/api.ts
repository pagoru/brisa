/** Typed wrappers for the Git card's commands in app/core/src/git. */
import { invoke } from "../invoke";
import { track } from "../background";

const baseName = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

export type Kind = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict";
export type Change = { path: string; old: string | null; kind: Kind; staged: boolean; unstaged: boolean };
export type Overview = {
  /** The repository's top folder; change paths are relative to it. */
  top: string;
  /** Empty when HEAD is detached. */
  branch: string;
  /** Empty before the first commit. */
  head: string;
  upstream: string | null;
  /** Address of the origin remote, if there is one. */
  origin: string | null;
  ahead: number;
  behind: number;
  operation: "merge" | "rebase" | "cherry-pick" | "revert" | null;
  /** How far a stopped rebase got, such as `2 of 5`. */
  progress: string | null;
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
export type Part = { path: string; hunks: string[] };
export type Hunk = { key: string; old_start: number; new_start: number; lines: string[] };
export type Diff = { binary: boolean; truncated: boolean; hunks: Hunk[] };
export type Details = {
  hash: string;
  parents: string[];
  author: string;
  email: string;
  time: number;
  committer: string;
  message: string;
  files: Change[];
};
export const commit = (root: string, paths: string[], parts: Part[], message: string, amend: boolean) =>
  invoke<void>("git_commit", { root, paths, parts, message, amend });
export const stage = (root: string, path: string, on: boolean) => invoke<void>("git_stage", { root, path, on });
export const restore = (root: string, path: string) => invoke<void>("git_restore", { root, path });
export const workingDiff = (root: string, path: string) => invoke<Diff>("git_working_diff", { root, path });
export const commitDetails = (root: string, hash: string) => invoke<Details>("git_commit_details", { root, hash });
export const commitDiff = (root: string, hash: string, path: string, old: string | null) =>
  invoke<Diff>("git_commit_diff", { root, hash, path, old });
/** The file as the commit left it. */
export const textAt = (root: string, hash: string, path: string) => invoke<string>("git_text_at", { root, hash, path });
export const lastCommit = (root: string) => invoke<{ message: string; pushed: boolean }>("git_last_commit", { root });
export const createBranch = (root: string, branch: string, start: string, checkout: boolean) =>
  invoke<void>("git_create_branch", { root, branch, start, checkout });
/** Switches and fast-forwards. Resolves to why the branch could not be updated, if so. */
export type CheckoutMode = "keep" | "stash" | "discard" | "force";
export type Revision = { hash: string; author: string; time: number; subject: string; path: string; old: string | null };
export const fileLog = (path: string, limit: number) => invoke<Revision[]>("git_file_log", { path, limit });
export const checkout = (root: string, remote: string | null, branch: string, mode: CheckoutMode) =>
  invoke<string | null>("git_checkout", { root, remote, branch, mode });
/** Fast-forwards local branches that are only behind their upstream; returns the names. */
export const updateBranches = (root: string, branch?: string) =>
  invoke<string[]>("git_update_branches", { root, branch: branch ?? null });
export const renameBranch = (root: string, branch: string, to: string) =>
  invoke<void>("git_rename_branch", { root, branch, to });
export const uniqueCommits = (root: string, branch: string) => invoke<number>("git_unique_commits", { root, branch });
export const deleteBranch = (root: string, branch: string, force: boolean) =>
  invoke<void>("git_delete_branch", { root, branch, force });
export const deleteRemoteBranch = (root: string, remote: string, branch: string) =>
  invoke<void>("git_delete_remote_branch", { root, remote, branch });

export type Outcome = { stopped: boolean; note: string | null };
export type Planned = { hash: string; author: string; message: string; pushed: boolean };
export type Plan = { base: string | null; head: string; commits: Planned[]; merges: number };
export type Action = "pick" | "reword" | "squash" | "fixup" | "drop";
export type Step = { hash: string; action: Action; message: string | null };
export type Push = { remote: string; branch: string; new: boolean; commits: string[]; behind: number };

export const checkoutCommit = (root: string, hash: string) => invoke<void>("git_checkout_commit", { root, hash });
export const reset = (root: string, hash: string, mode: string) => invoke<boolean>("git_reset", { root, hash, mode });
export const apply = (root: string, revert: boolean, hashes: string[]) =>
  invoke<Outcome>("git_apply", { root, revert, hashes });
export const merge = (root: string, from: string) => invoke<Outcome>("git_merge", { root, from });
export const rebasePlan = (root: string, onto: string | null, from: string | null) =>
  invoke<Plan>("git_rebase_plan", { root, onto, from });
export const rebase = (root: string, base: string | null, head: string, steps: Step[]) =>
  invoke<Outcome>("git_rebase", { root, base, head, steps });
export const step = (root: string, how: "continue" | "skip" | "abort") => invoke<Outcome>("git_step", { root, how });
export const resolve = (root: string, path: string, side: "ours" | "theirs" | "edited") =>
  invoke<void>("git_resolve", { root, path, side });
export type ConflictFile = {
  /** The versions git keeps; null for one that does not exist. */
  base: string | null;
  ours: string | null;
  theirs: string | null;
  ours_size: number | null;
  theirs_size: number | null;
  /** No lines to merge. The versions are then only what can be read of their start. */
  binary: boolean;
  /** The file on disk was already edited by hand. */
  edited: boolean;
  ours_name: string;
  theirs_name: string;
  key: string;
};
export const conflict = (root: string, path: string) => invoke<ConflictFile>("git_conflict", { root, path });
export const conflictBytes = (root: string, path: string, ours: boolean) =>
  invoke<ArrayBuffer>("git_conflict_bytes", { root, path, ours });
/** Writes the merged text and stages the file. */
export const saveMerge = (root: string, path: string, key: string, content: string) =>
  invoke<void>("git_save_merge", { root, path, key, content });
export const fetch = (root: string, background = false) =>
  track("Fetching", () => invoke<void>("git_fetch", { root, background }), { detail: baseName(root), key: `fetch:${root}`, quiet: background, retry: () => void fetch(root, background).catch(() => {}) });
export const pull = (root: string, rebase: boolean) =>
  track("Pulling", () => invoke<Outcome>("git_pull", { root, rebase }), { detail: baseName(root), key: `pull:${root}` });
export const pushPlan = (root: string) => invoke<Push>("git_push_plan", { root });
export const push = (root: string, remote: string, branch: string, force: boolean) =>
  track("Pushing", () => invoke<void>("git_push", { root, remote, branch, force }), { detail: `${remote}/${branch}`, key: `push:${root}` });
export const stash = (root: string, pop: boolean) => invoke<void>("git_stash", { root, pop });
