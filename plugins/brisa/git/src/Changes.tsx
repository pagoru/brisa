import { ask } from "@brisa/parts/dialog";
import { K, isMod } from "@brisa/parts/keys";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import * as git from "@brisa/parts/git/api";
import { DiffView, type Selection } from "@brisa/parts/git/DiffView";
import { useSplit } from "@brisa/parts/git/Splitter";
import { FileRow } from "./FileRow";
import { changeRows } from "@brisa/parts/git/changeTree";
import { chevron, folderIcon } from "@brisa/parts/icons";
import { setting } from "@brisa/parts/settings/store";
import { conflictItems, Stopped, useMerge } from "./Conflicts";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { attempt, useGitData } from "@brisa/parts/git/repo";
import { push } from "@brisa/parts/git/sync";
import { through } from "@brisa/parts/plugins/host/hooks";
import { SlotOf } from "@brisa/parts/plugins/host/kit";
import { pluginItems } from "@brisa/parts/plugins/host/menus";
import { useRowLook } from "@brisa/parts/plugins/host/rows";

type Props = {
  root: string;
  repo: git.Overview;
  onOpen: (path: string) => void;
  onHistory: (path: string) => void;
  /** Changes when the message box should take the focus. */
  focus?: number;
  /** False while hidden: no diffs are read. */
  active: boolean;
};

/** Changed files and their lines with checkboxes: only what is checked gets committed. */
export function Changes({ root, repo, onOpen, onHistory, focus, active }: Props) {
  // The message survives closing the card or the app, and after a commit it stays as the last one.
  const key = `brisa.commit:${root}`;
  const [message, setMessage] = useState(() => localStorage.getItem(key) ?? "");
  // A plugin wrote it.
  useEffect(() => {
    const read = () => setMessage(localStorage.getItem(key) ?? "");
    window.addEventListener("brisa:commit-message", read);
    return () => window.removeEventListener("brisa:commit-message", read);
  }, [key]);
  /** Files whose checkbox differs from the default: tracked files in, new files out. */
  const [flipped, setFlipped] = useState(() => new Set<string>());
  /** Modified files of which only some hunks are checked. */
  const [partial, setPartial] = useState(() => new Map<string, Set<string>>());
  const [amend, setAmend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState("");
  const [menu, setMenu] = useState<MenuAt>();
  const merge = useMerge(root, repo);
  /** Folders collapsed in the tree, per project. */
  const closedKey = `brisa.changes.closed:${root}`;
  const [closed, setClosed] = useState(() => new Set<string>(JSON.parse(localStorage.getItem(closedKey) ?? "[]")));
  const asTree = setting("git.changesTree");
  const fold = (path: string) =>
    setClosed((before) => {
      const next = new Set(before);
      if (!next.delete(path)) next.add(path);
      localStorage.setItem(closedKey, JSON.stringify([...next]));
      return next;
    });
  const box = useRef<HTMLTextAreaElement>(null);
  const { width: side, splitter } = useSplit(`brisa.git.changesWidth:${root}`, 380, 200, 800);

  useEffect(() => localStorage.setItem(key, message), [message]);
  useEffect(() => {
    if (focus) box.current?.focus();
  }, [focus]);

  const merging = repo.operation !== null;
  const some = (c: git.Change) => c.kind === "modified" && partial.has(c.path);
  const checked = (c: git.Change) => !some(c) && (c.kind !== "untracked") !== flipped.has(c.path);
  const chosen = repo.changes.filter(checked);
  const parts = repo.changes.filter(some).map((c) => ({ path: c.path, hunks: [...partial.get(c.path)!] }));
  const count = chosen.length + parts.length;
  const conflicts = repo.changes.some((c) => c.kind === "conflict");
  const setParts = (path: string, hunks?: Set<string>) =>
    setPartial((before) => {
      const next = new Map(before);
      if (hunks) next.set(path, hunks);
      else next.delete(path);
      return next;
    });
  const set = (files: git.Change[], on: boolean) => {
    files.forEach((c) => partial.has(c.path) && setParts(c.path));
    setFlipped((before) => {
      const next = new Set(before);
      for (const c of files) {
        if (on === (c.kind !== "untracked")) next.delete(c.path);
        else next.add(c.path);
      }
      return next;
    });
  };

  const file = repo.changes.find((c) => c.path === selected) ?? repo.changes[0];
  const loaded = useGitData(
    root,
    active && !!file,
    async () => ({ path: file!.path, diff: await git.workingDiff(root, file!.path) }),
    [file?.path, file?.kind, file?.staged],
  );
  const diff = file && loaded.data?.path === file.path ? loaded.data.diff : undefined;

  // Hunks that were edited since they were checked are dropped from the selection.
  useEffect(() => {
    const kept = file && partial.get(file.path);
    if (!kept || !diff) return;
    const still = diff.hunks.filter((h) => kept.has(h.key)).map((h) => h.key);
    if (still.length === kept.size) return;
    if (still.length) setParts(file.path, new Set(still));
    else set([file], false);
  }, [diff]);

  const selection: Selection | undefined = file?.kind === "modified" && !merging && repo.head && diff
    ? {
      has: (key) => (partial.get(file.path)?.has(key) ?? checked(file)),
      set: (key, on) => {
        const all = diff.hunks.map((h) => h.key);
        const next = new Set(partial.get(file.path) ?? (checked(file) ? all : []));
        if (on) next.add(key);
        else next.delete(key);
        if (next.size === 0 || next.size === all.length) set([file], next.size > 0);
        else setParts(file.path, next);
      },
    }
    : undefined;

  const ready = !busy && !conflicts && message.trim() !== "" && (count > 0 || amend || merging);

  const toggleAmend = async (on: boolean) => {
    setAmend(on);
    if (!on || message.trim()) return;
    const last = await git.lastCommit(root).catch(() => undefined);
    if (last) setMessage((current) => current || last.message);
  };

  const commit = async (andPush = false) => {
    if (!ready) return;
    if (amend && (await git.lastCommit(root).catch(() => undefined))?.pushed) {
      const sure = await ask(
        "The last commit is already on a remote. Amending rewrites it, and pushing will then need force. Amend anyway?",
        { title: "Amend a pushed commit", kind: "warning", okLabel: "Amend" },
      );
      if (!sure) return;
    }
    setBusy(true);
    const done = await attempt(root, "Commit failed", async () => {
      await through(root, "git.commit", async (commit) => {
        await git.commit(root, commit.paths, parts, commit.message, commit.amend ?? false);
        return (await git.log(root, 1, null))[0]?.hash ?? "";
      }, { message, paths: chosen.map((c) => c.path), amend });
      // The message stays, per project, until a new one replaces it.
      setAmend(false);
      setFlipped(new Set());
      setPartial(new Map());
    });
    if (done && andPush) await push(root);
    setBusy(false);
    if (done) {
      box.current?.focus();
      box.current?.select(); // typing replaces the kept message
    }
  };

  const restore = async (change: git.Change) => {
    const sure = await ask(
      change.kind === "added"
        ? `${change.path} is new, so restoring deletes it. This cannot be undone.`
        : `Throw away the changes to ${change.path}, staged ones too? This cannot be undone.`,
      { title: "Restore file", kind: "warning", okLabel: "Restore" },
    );
    if (!sure) return;
    set([change], change.kind !== "untracked");
    await attempt(root, "Restore failed", () => git.restore(root, change.path));
  };

  const restoreFolder = async (name: string, files: git.Change[]) => {
    const list = files.filter((c) => c.kind !== "untracked" && c.kind !== "conflict");
    if (!list.length) return;
    const sure = await ask(
      `Throw away the changes to ${list.length} ${list.length === 1 ? "file" : "files"} in ${name}, staged ones too? New files that were added are deleted. This cannot be undone.`,
      { title: "Restore folder", kind: "warning", okLabel: "Restore" },
    );
    if (!sure) return;
    set(list, false);
    await attempt(root, "Restore failed", async () => {
      for (const c of list) await git.restore(root, c.path);
    });
  };

  const openFolderMenu = (name: string, files: git.Change[], x: number, y: number) => {
    const stage = (on: boolean) => () =>
      void attempt(root, on ? "Stage failed" : "Unstage failed", async () => {
        for (const c of files) {
          if (c.kind !== "conflict" && (on ? c.unstaged : c.staged)) await git.stage(root, c.path, on);
        }
      });
    setMenu({
      x,
      y,
      items: [
        { label: "Select All", run: () => set(files.filter((c) => c.kind !== "conflict"), true) },
        { label: "Deselect All", run: () => set(files, false) },
        "separator",
        { label: "Stage", run: stage(true) },
        { label: "Unstage", run: stage(false) },
        "separator",
        { label: "Restore…", disabled: files.every((c) => c.kind === "untracked" || c.kind === "conflict"), run: () => void restoreFolder(name, files) },
        ...pluginItems(root, "changes", name),
      ],
    });
  };

  const openMenu = (change: git.Change, x: number, y: number) => {
    setSelected(change.path);
    const conflict = change.kind === "conflict";
    const stage = (on: boolean) => () =>
      void attempt(root, on ? "Stage failed" : "Unstage failed", () => git.stage(root, change.path, on));
    setMenu({
      x,
      y,
      items: conflict ? [
        { label: "Resolve", run: () => merge.resolve(change.path) },
        "separator",
        ...conflictItems(root, repo, change.path),
        "separator",
        { label: "Open File", run: () => onOpen(`${repo.top}/${change.path}`) },
        { label: "Show History", run: () => onHistory(`${repo.top}/${change.path}`) },
        ...pluginItems(root, "changes", change.path),
      ] : [
        { label: "Open Diff", run: () => setSelected(change.path) },
        {
          label: "Show History",
          disabled: change.kind === "untracked" || change.kind === "added" || change.kind === "deleted",
          run: () => onHistory(`${repo.top}/${change.path}`),
        },
        "separator",
        { label: "Stage", disabled: !change.unstaged, run: stage(true) },
        { label: "Unstage", disabled: !change.staged, run: stage(false) },
        "separator",
        { label: "Restore…", disabled: change.kind === "untracked", run: () => void restore(change) },
        ...pluginItems(root, "changes", change.path),
      ],
    });
  };

  const lookOf = useRowLook(root, "changes");
  const groups = [
    { title: "Conflicts", files: repo.changes.filter((c) => c.kind === "conflict") },
    { title: "Changes", files: repo.changes.filter((c) => c.kind !== "conflict" && c.kind !== "untracked") },
    { title: "Untracked", files: repo.changes.filter((c) => c.kind === "untracked") },
  ].filter((group) => group.files.length);

  return (
    <div className="git-changes">
      <div className="git-commit-side" style={{ "--side-w": `${side}px` } as CSSProperties}>
        <Stopped root={root} repo={repo} onResolve={merge.resolveAll} />
        <SlotOf root={root} name="changes.top" />
        <div className="tree">
          {groups.map((group) => (
            <section key={group.title}>
              <label className="row hint">
                <Check
                  name={group.title}
                  on={group.files.every(checked)}
                  some={group.files.some((c) => checked(c) || some(c))}
                  disabled={group.title === "Conflicts"}
                  onChange={(on) => set(group.files, on)}
                />
                {group.title} ({group.files.length})
              </label>
              {(asTree ? changeRows(group.files, closed) : group.files.map((change) => ({ type: "file" as const, change, depth: 0 }))).map((row) => {
                const pad = { paddingLeft: `calc(${22 + row.depth * 14}px * var(--ui-scale))` };
                if (row.type === "folder") {
                  const open = !closed.has(row.path);
                  return (
                    <div
                      key={`d:${row.path}`}
                      className="row folder"
                      style={pad}
                      title={row.path}
                      onClick={() => fold(row.path)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openFolderMenu(row.path, row.files, e.clientX, e.clientY);
                      }}
                    >
                      <Check
                        name={row.path}
                        on={row.files.every(checked)}
                        some={row.files.some((c) => checked(c) || some(c))}
                        disabled={row.files.every((c) => c.kind === "conflict")}
                        onChange={(on) => set(row.files.filter((c) => c.kind !== "conflict"), on)}
                      />
                      {chevron(open)}
                      {folderIcon(false)}
                      <span className="name">{row.name}</span>
                      <span className="hint">{row.files.length}</span>
                    </div>
                  );
                }
                const change = row.change;
                const look = lookOf(change.path, change.path.split("/").pop()!, "file");
                if (look?.hidden) return null;
                return (
                  <FileRow
                    key={change.path}
                    change={change}
                    look={look}
                    style={pad}
                    selected={change.path === file?.path}
                    onSelect={() => setSelected(change.path)}
                    onOpen={() => change.kind === "conflict" ? merge.resolve(change.path) : onOpen(`${repo.top}/${change.path}`)}
                    onMenu={(x, y) => openMenu(change, x, y)}
                    actions={change.kind === "conflict"
                      ? (
                        <>
                          {!asTree && <span className="hint">{change.path.split("/").slice(0, -1).join("/")}</span>}
                          <span className="git-gap" />
                          <button
                            className="primary resolve"
                            onClick={(e) => {
                              e.stopPropagation();
                              merge.resolve(change.path);
                            }}
                            onDoubleClick={(e) => e.stopPropagation()}
                          >
                            Resolve
                          </button>
                        </>
                      )
                      : asTree ? <span /> : undefined}
                  >
                    <Check
                      name={change.path}
                      on={checked(change)}
                      some={some(change)}
                      disabled={change.kind === "conflict"}
                      onChange={(on) => set([change], on)}
                    />
                  </FileRow>
                );
              })}
            </section>
          ))}
          {repo.changes.length === 0 && <div className="center">Nothing to commit</div>}
        </div>
        <div className="git-message">
          <div className="git-commit-opts">
            <label title="Replace the last commit">
              <input type="checkbox" checked={amend} disabled={!repo.head} onChange={(e) => toggleAmend(e.target.checked)} />
              Amend
            </label>
            <span className="hint">{count} {count === 1 ? "file" : "files"} selected</span>
          </div>
          <SlotOf root={root} name="changes.message.before" />
          <textarea
            ref={box}
            value={message}
            placeholder="Commit message"
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && isMod(e)) commit();
            }}
          />
          <SlotOf root={root} name="changes.message.after" />
          <div className="git-commit-buttons">
            <button className="primary" disabled={!ready} title={K("⌘Enter")} onClick={() => commit()}>
              {busy ? "Committing…" : amend ? "Amend" : "Commit"}
            </button>
            <button className="secondary" disabled={!ready || !!repo.operation || !repo.branch} onClick={() => commit(true)}>
              Commit and Push
            </button>
            <SlotOf root={root} name="changes.buttons" />
          </div>
        </div>
      </div>
      {file && splitter}
      {file && (
        <DiffView
          title={file.path}
          diff={diff}
          selection={selection}
          editable={file.kind === "deleted" || file.kind === "conflict"
            ? undefined
            : { root, path: file.path, file: `${repo.top}/${file.path}` }}
        />
      )}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {merge.view}
    </div>
  );
}

type CheckProps = { name: string; on: boolean; some?: boolean; disabled?: boolean; onChange: (on: boolean) => void };

function Check({ name, on, some, disabled, onChange }: CheckProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current!.indeterminate = !on && !!some;
  });
  return (
    <input
      ref={input}
      type="checkbox"
      aria-label={name}
      checked={on}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
