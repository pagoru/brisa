/** Continue or abort what stopped, and settle conflicted files. */
import { type ReactNode, useRef, useState } from "react";
import { ask, message } from "@brisa/parts/dialog";
import { baseName } from "@brisa/parts/project";
import { settleEditors } from "@brisa/parts/temp";
import * as git from "@brisa/parts/git/api";
import type { Versions } from "./merge3";
import { MergeDialog } from "./MergeDialog";
import { glyph } from "./MergeLinks";
import { PickDialog } from "./PickDialog";
import type { MenuItem } from "@brisa/parts/git/popups";
import { attempt, operate } from "@brisa/parts/git/repo";

/** What git calls "ours" and "theirs" depends on what is going on. */
const sides = (operation: git.Overview["operation"]) =>
  operation === "rebase"
    // A rebase replays your commits onto the other branch, so "ours" is that branch.
    ? { ours: ["Keep Base", "the base branch's"], theirs: ["Take Commit", "the replayed commit's"] }
    : { ours: ["Keep Current", "the current branch's"], theirs: ["Take Incoming", "the incoming"] };

const conflicted = (repo: git.Overview) => repo.changes.filter((c) => c.kind === "conflict").map((c) => c.path);

/** `onResolve` goes through the conflicted files. */
export function Stopped({ root, repo, onResolve }: { root: string; repo: git.Overview; onResolve: () => void }) {
  const { operation } = repo;
  if (!operation) return null;
  const conflict = conflicted(repo).length > 0;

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
        ? <button className="primary resolve" onClick={onResolve}>Resolve Conflicts</button>
        : <button className="primary" onClick={() => operate(root, "Continue", () => git.step(root, "continue"))}>Continue</button>}
      {operation !== "merge" && <button onClick={skip}>Skip</button>}
      <button onClick={abort}>Abort</button>
    </div>
  );
}

/** After the last conflict, offers to go on with what stopped. */
async function finish(root: string) {
  const repo = await git.overview(root).catch(() => null);
  if (!repo?.operation || conflicted(repo).length) return;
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

/** Without `versions`, there are no lines to merge. */
type Opened = { path: string; file: git.ConflictFile; versions?: Versions; operation: git.Overview["operation"] };

const previous = glyph("M10 3.5L5.5 8l4.5 4.5");
const next = glyph("M6 3.5L10.5 8 6 12.5");

/**
 * The merge view, or both versions to pick one when a file has no lines to merge.
 * `resolve` opens one file, `resolveAll` goes through every conflicted one.
 */
export function useMerge(root: string, repo: git.Overview) {
  /** The files visited. Only `shown` is visible; the others wait with what was decided in them. */
  const [opened, setOpened] = useState<Opened[]>([]);
  const [shown, setShown] = useState<string>();
  const [all, setAll] = useState(false);
  const unsaved = useRef(new Set<string>());
  const busy = useRef(false);

  const reset = () => {
    unsaved.current.clear();
    setOpened([]);
    setShown(undefined);
  };
  const close = async () => {
    const lost = [...unsaved.current];
    if (lost.length) {
      const what = lost.length === 1 ? `What you merged in ${baseName(lost[0])} is lost, and the file stays` : `What you merged in ${lost.length} files is lost, and they stay`;
      const sure = await ask(`Close without saving? ${what} in conflict.`, { title: "Discard merge", kind: "warning", okLabel: "Discard" });
      if (!sure) return;
    }
    reset();
  };

  const load = async (path: string, skippable: boolean): Promise<Opened | undefined> => {
    let file: git.ConflictFile;
    try {
      // Edits by hand may still be only in memory.
      await settleEditors(root);
      file = await git.conflict(root, path);
    } catch (e) {
      await message(String(e), { title: "Resolve failed", kind: "error" });
      return;
    }
    const { base, ours, theirs } = file;
    if (file.binary || ours === null || theirs === null) return { path, file, operation: repo.operation };
    if (file.edited) {
      const sure = await ask(`${baseName(path)} was already edited by hand. The merge view starts again from both versions, and Apply replaces those edits.`, {
        title: "Edited by hand",
        kind: "warning",
        okLabel: "Merge Again",
        cancelLabel: skippable ? "Skip File" : "Cancel",
      });
      if (!sure) return;
    }
    return { path, file, versions: { base, ours, theirs }, operation: repo.operation };
  };
  /** Shows the first of these that opens. One edited by hand can be skipped. */
  const show = async (paths: string[]) => {
    for (const path of paths) {
      if (!opened.some((o) => o.path === path)) {
        const found = await load(path, paths.length > 1);
        if (!found) continue;
        setOpened((list) => [...list, found]);
      }
      setShown(path);
      return true;
    }
    return false;
  };
  /** One at a time: a second click while a file loads would open it twice. */
  const once = async (work: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await work();
    } finally {
      busy.current = false;
    }
  };
  /** Settles a file, then goes to the next one when going through all. */
  const settle = (path: string, label: string, work: () => Promise<unknown>) =>
    once(async () => {
      if (!(await attempt(root, label, work))) return;
      unsaved.current.delete(path);
      const now = all ? await git.overview(root).catch(() => null) : null;
      const left = !all ? [] : now ? conflicted(now) : files.filter((p) => p !== path);
      const at = files.indexOf(path);
      const after = files.slice(at + 1).concat(files.slice(0, Math.max(at, 0))).filter((p) => left.includes(p));
      if (await show(after)) return setOpened((list) => list.filter((o) => o.path !== path));
      reset();
      await finish(root);
    });

  const files = conflicted(repo);
  const at = files.indexOf(shown ?? "");
  const move = (title: string, icon: ReactNode, paths: string[]) => (
    <button className="merge-icon" title={title} aria-label={title} disabled={!paths.length} onClick={() => void once(() => show(paths))}>{icon}</button>
  );
  const pager = all && at >= 0 && files.length > 1 && (
    <span className="merge-files">
      {move("Previous file", <>{previous}Previous</>, files.slice(0, at).reverse())}
      <span className="hint">File {at + 1} of {files.length}</span>
      {move("Next file", <>Next{next}</>, files.slice(at + 1))}
    </span>
  );
  const view = opened.map(({ path, file, versions, operation }) => {
    const heading = operation === "rebase" ? ["Base", "Commit"] : ["Local", "Incoming"];
    const shared = {
      path,
      left: `${heading[0]}: ${file.ours_name}`,
      right: `${heading[1]}: ${file.theirs_name}`,
      files: pager,
      hidden: path !== shown,
      onClose: () => void close(),
    };
    return versions ? (
      <MergeDialog
        key={path}
        {...shared}
        versions={versions}
        onEdited={(edited) => void unsaved.current[edited ? "add" : "delete"](path)}
        onApply={(text) => settle(path, "Not saved", () => git.saveMerge(root, path, file.key, text))}
      />
    ) : <PickDialog key={path} {...shared} root={root} file={file} onPick={(side) => void settle(path, "Resolve failed", () => git.resolve(root, path, side))} />;
  });
  const begin = (every: boolean, paths: string[]) =>
    void once(async () => {
      setAll(every);
      await show(paths);
    });
  return { resolve: (path: string) => begin(false, [path]), resolveAll: () => begin(true, files), view };
}
