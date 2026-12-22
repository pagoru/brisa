/** Continue or abort what stopped, and settle conflicted files. */
import { useState } from "react";
import { ask, choose, message } from "../dialog";
import { baseName } from "../project";
import * as git from "./api";
import type { Versions } from "./merge3";
import { MergeDialog } from "./MergeDialog";
import type { MenuItem } from "./popups";
import { attempt, operate } from "./repo";

/** What git calls "ours" and "theirs" depends on what is going on. */
const sides = (operation: git.Overview["operation"]) =>
  operation === "rebase"
    // A rebase replays your commits onto the other branch, so "ours" is that branch.
    ? { ours: ["Keep Base", "the base branch's"], theirs: ["Take Commit", "the replayed commit's"] }
    : { ours: ["Keep Current", "the current branch's"], theirs: ["Take Incoming", "the incoming"] };

/** `onResolve` opens a conflicted file. */
export function Stopped({ root, repo, onResolve }: { root: string; repo: git.Overview; onResolve: (path: string) => void }) {
  const { operation } = repo;
  if (!operation) return null;
  const conflict = repo.changes.find((c) => c.kind === "conflict");

  const abort = async () => {
    const sure = await ask(
      `Abort the ${operation}? The branch returns to how it was before. Edits made since it stopped, including resolved conflicts, are discarded.`,
      { title: `Abort ${operation}`, kind: "warning", okLabel: "Abort" },
    );
    if (sure) await operate(root, "Abort", () => git.step(root, "abort"));
  };
  const skip = async () => {
    const sure = await ask(
      "Leave this commit out and go on? Its changes are discarded. Commits being squashed into it would join the one before.",
      { title: "Skip commit", kind: "warning", okLabel: "Skip" },
    );
    if (sure) await operate(root, "Skip", () => git.step(root, "skip"));
  };

  return (
    <div className="git-stopped">
      <span>
        <strong>A {operation} is in progress{repo.progress ? ` (${repo.progress})` : ""}.</strong>{" "}
        {conflict ? "Settle the conflicted files, then continue." : "Continue when you are ready."}
      </span>
      {conflict
        ? <button className="primary" onClick={() => onResolve(conflict.path)}>Resolve Conflicts…</button>
        : <button className="primary" onClick={() => operate(root, "Continue", () => git.step(root, "continue"))}>Continue</button>}
      {operation !== "merge" && <button onClick={skip}>Skip</button>}
      <button onClick={abort}>Abort</button>
    </div>
  );
}

/** After the last conflict, offers to go on with what stopped. */
async function finish(root: string) {
  const repo = await git.overview(root).catch(() => null);
  if (!repo?.operation || repo.changes.some((c) => c.kind === "conflict")) return;
  const what = repo.operation === "merge" ? "Commit the merge now?" : `Continue the ${repo.operation} now?`;
  const sure = await ask(`Every conflict is resolved. ${what}`, { title: `Continue ${repo.operation}`, okLabel: "Continue", cancelLabel: "Later" });
  if (sure) await operate(root, "Continue", () => git.step(root, "continue"));
}

/** Menu entries that settle a conflicted file without the merge view. */
export function conflictItems(root: string, repo: git.Overview, path: string): MenuItem[] {
  const side = sides(repo.operation);
  const take = (which: "ours" | "theirs") => async () => {
    const [label, whose] = side[which];
    const sure = await ask(`Replace ${path} with ${whose} version? Edits you made in it are lost.`, {
      title: label,
      kind: "warning",
      okLabel: label,
    });
    if (sure && (await attempt(root, label, () => git.resolve(root, path, which)))) await finish(root);
  };
  const edited = async () => {
    if (await attempt(root, "Not resolved yet", () => git.resolve(root, path, "edited"))) await finish(root);
  };
  return [
    { label: side.ours[0], run: () => void take("ours")() },
    { label: side.theirs[0], run: () => void take("theirs")() },
    { label: "Mark as Resolved", run: () => void edited() },
  ];
}

/** A binary file, or one that a side deleted: there are no lines to merge, so one side is taken whole. */
async function pick(root: string, path: string, file: git.ConflictFile) {
  const name = baseName(path);
  const both = file.ours === null && file.theirs === null;
  const text = both
    ? `${name} was deleted or renamed on both sides.`
    : file.ours === null
    ? `${name} was deleted in ${file.ours_name} (left) and changed in ${file.theirs_name} (right).`
    : file.theirs === null
    ? `${name} was changed in ${file.ours_name} (left) and deleted in ${file.theirs_name} (right).`
    : `${name} is not a text file, so its lines cannot be merged. Left is ${file.ours_name}, right is ${file.theirs_name}.`;
  const label = (side: string, version: string | null) =>
    file.ours !== null && file.theirs !== null ? `Use ${side}` : `Use ${side} (${version === null ? "delete" : "keep"})`;
  const left = both ? "Delete" : label("Left", file.ours);
  const right = label("Right", file.theirs);
  const answer = await choose(text, { title: `Resolve ${path}`, kind: "warning" }, both ? ["Cancel", left] : ["Cancel", left, right], "Cancel");
  if (answer === "Cancel") return;
  if (await attempt(root, "Resolve failed", () => git.resolve(root, path, answer === left ? "ours" : "theirs"))) await finish(root);
}

type Opened = { path: string; file: git.ConflictFile; versions: Versions; operation: git.Overview["operation"] };

/** `resolve` opens the merge view on a file, or asks for a side when it has no lines to merge. */
export function useMerge(root: string, repo: git.Overview) {
  const [opened, setOpened] = useState<Opened>();
  const resolve = async (path: string) => {
    let file: git.ConflictFile;
    try {
      file = await git.conflict(root, path);
    } catch (e) {
      return void message(String(e), { title: "Resolve failed", kind: "error" });
    }
    const { base, ours, theirs } = file;
    if (file.binary || ours === null || theirs === null) return pick(root, path, file);
    if (file.edited) {
      const sure = await ask(`${baseName(path)} was already edited by hand. The merge view starts again from both versions, and Apply replaces those edits.`, {
        title: "Edited by hand",
        kind: "warning",
        okLabel: "Merge Again",
      });
      if (!sure) return;
    }
    setOpened({ path, file, versions: { base, ours, theirs }, operation: repo.operation });
  };
  const close = () => setOpened(undefined);
  const heading = opened?.operation === "rebase" ? ["Base", "Commit"] : ["Local", "Incoming"];
  const view = opened && (
    <MergeDialog
      key={opened.file.key}
      path={opened.path}
      versions={opened.versions}
      left={`${heading[0]}: ${opened.file.ours_name}`}
      right={`${heading[1]}: ${opened.file.theirs_name}`}
      onApply={async (text) => {
        if (!(await attempt(root, "Not saved", () => git.saveMerge(root, opened.path, opened.file.key, text)))) return;
        close();
        await finish(root);
      }}
      onClose={close}
    />
  );
  return { resolve: (path: string) => void resolve(path), view };
}
