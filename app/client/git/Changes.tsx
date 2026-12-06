import { ask } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { fileIcon } from "../icons";
import { baseName } from "../project";
import * as git from "./api";
import { attempt } from "./repo";

type Props = {
  root: string;
  repo: git.Overview;
  onOpen: (path: string) => void;
  /** Changes when the message box should take the focus. */
  focus?: number;
};

/** Changed files with checkboxes, and a message: only what is checked gets committed. */
export function Changes({ root, repo, onOpen, focus }: Props) {
  // The message survives closing the card or the app.
  const key = `brisa.commit:${root}`;
  const [message, setMessage] = useState(() => localStorage.getItem(key) ?? "");
  /** Files whose checkbox differs from the default: tracked files in, new files out. */
  const [flipped, setFlipped] = useState(() => new Set<string>());
  const [amend, setAmend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => localStorage.setItem(key, message), [message]);
  useEffect(() => {
    if (focus) box.current?.focus();
  }, [focus]);

  const merging = repo.operation !== null;
  const checked = (c: git.Change) => (c.kind !== "untracked") !== flipped.has(c.path);
  const chosen = repo.changes.filter(checked);
  const conflicts = repo.changes.some((c) => c.kind === "conflict");
  const set = (files: git.Change[], on: boolean) =>
    setFlipped((before) => {
      const next = new Set(before);
      for (const c of files) {
        if (on === (c.kind !== "untracked")) next.delete(c.path);
        else next.add(c.path);
      }
      return next;
    });

  const ready = !busy && !conflicts && message.trim() !== "" && (chosen.length > 0 || amend || merging);

  const toggleAmend = async (on: boolean) => {
    setAmend(on);
    if (!on || message.trim()) return;
    const last = await git.lastCommit(root).catch(() => undefined);
    if (last) setMessage((current) => current || last.message);
  };

  const commit = async () => {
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
      await git.commit(root, chosen.map((c) => c.path), message, amend);
      setMessage("");
      setAmend(false);
      setFlipped(new Set());
    });
    setBusy(false);
    if (done) box.current?.focus();
  };

  const groups = [
    { title: "Conflicts", files: repo.changes.filter((c) => c.kind === "conflict") },
    { title: "Changes", files: repo.changes.filter((c) => c.kind !== "conflict" && c.kind !== "untracked") },
    { title: "Untracked", files: repo.changes.filter((c) => c.kind === "untracked") },
  ].filter((group) => group.files.length);

  return (
    <div className="git-changes">
      {repo.operation && (
        <div className="git-note">
          A {repo.operation} is in progress. {conflicts
            ? "Fix the conflicted files, then run git add on them in a terminal."
            : "Committing includes everything it staged."}
        </div>
      )}
      <div className="tree">
        {groups.map((group) => (
          <section key={group.title}>
            <label className="row hint">
              <Check
                on={group.files.every(checked)}
                some={group.files.some(checked)}
                disabled={group.title === "Conflicts"}
                onChange={(on) => set(group.files, on)}
              />
              {group.title} ({group.files.length})
            </label>
            {group.files.map((change) => (
              <div
                key={change.path}
                className={[
                  "row",
                  change.kind === "renamed" ? "modified" : change.kind,
                  change.path === selected && "selected",
                ].filter(Boolean).join(" ")}
                title={change.old ? `${change.old} → ${change.path}` : change.path}
                onClick={() => setSelected(change.path)}
                onDoubleClick={() => change.kind !== "deleted" && onOpen(`${repo.top}/${change.path}`)}
              >
                <Check
                  on={checked(change)}
                  disabled={change.kind === "conflict"}
                  onChange={(on) => set([change], on)}
                />
                {fileIcon(baseName(change.path))}
                <span className="name">{baseName(change.path)}</span>
                <span className="hint">{change.path.slice(0, -baseName(change.path).length - 1)}</span>
              </div>
            ))}
          </section>
        ))}
        {repo.changes.length === 0 && <div className="center">Nothing to commit</div>}
      </div>
      <div className="git-message">
        <textarea
          ref={box}
          value={message}
          placeholder="Commit message"
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.metaKey) commit();
          }}
        />
        <div className="git-bar">
          <label title="Replace the last commit">
            <input type="checkbox" checked={amend} disabled={!repo.head} onChange={(e) => toggleAmend(e.target.checked)} />
            Amend
          </label>
          <span className="hint">{chosen.length} {chosen.length === 1 ? "file" : "files"} selected</span>
          <button className="primary" disabled={!ready} title="⌘Enter" onClick={commit}>
            {busy ? "Committing…" : amend ? "Amend Commit" : "Commit"}
          </button>
        </div>
      </div>
    </div>
  );
}

type CheckProps = { on: boolean; some?: boolean; disabled?: boolean; onChange: (on: boolean) => void };

function Check({ on, some, disabled, onChange }: CheckProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current!.indeterminate = !on && !!some;
  });
  return (
    <input
      ref={input}
      type="checkbox"
      checked={on}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
