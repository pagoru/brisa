/** Adds `origin` from GitHub: an existing repository, or a new one. Runs `git init` when needed. */
import { message } from "@brisa/parts/dialog";
import { useState } from "react";
import { createPortal } from "react-dom";
import { gitAddOrigin, githubCreateRepo } from "@brisa/parts/backend";
import { baseName } from "@brisa/parts/project";
import { repoName } from "@brisa/parts/NewProject";
import { RepoList, useRepos } from "@brisa/parts/RepoList";
import { changed } from "@brisa/parts/git/repo";
import { push } from "@brisa/parts/git/sync";
import "@brisa/parts/newProject.css";

type Props = { root: string; isRepo: boolean; onClose: () => void };

export function OriginDialog({ root, isRepo, onClose }: Props) {
  const [tab, setTab] = useState<"existing" | "new">("existing");
  const [address, setAddress] = useState("");
  const [name, setName] = useState(() => baseName(root));
  const [isPrivate, setPrivate] = useState(true);
  const [pushAfter, setPushAfter] = useState(false);
  const [busy, setBusy] = useState(false);
  const { repos, why } = useRepos(true);

  const run = async () => {
    setBusy(true);
    try {
      const target = tab === "new" ? await githubCreateRepo(name.trim(), isPrivate) : address.trim();
      await gitAddOrigin(root, target);
      changed(root);
      onClose();
      if (pushAfter) await push(root);
    } catch (e) {
      await message(String(e), { title: "Could not add origin", kind: "error" });
    } finally {
      setBusy(false);
    }
  };

  const ready = tab === "new" ? name.trim() !== "" : address.trim() !== "";
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog wide new-project" onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}>
        <strong>Add origin from GitHub</strong>
        {!isRepo && <div className="hint">This folder is not a git repository yet. git init runs first.</div>}
        <div className="tabs">
          <button className={tab === "existing" ? "on" : ""} onClick={() => setTab("existing")}>Existing repository</button>
          <button className={tab === "new" ? "on" : ""} onClick={() => setTab("new")}>Create new</button>
        </div>
        {tab === "existing" ? (
          <>
            <input
              autoFocus
              value={address}
              placeholder="Search your repositories, or paste owner/name or an address"
              onChange={(e) => setAddress(e.target.value)}
            />
            <RepoList repos={repos} why={why} filter={address} onPick={(r) => setAddress(r.nameWithOwner)} />
            {address.trim() && <div className="hint">Origin: {repoName(address)}</div>}
          </>
        ) : (
          <>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Repository name" />
            <label className="choice">
              <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
              <span><b>Private</b><span className="hint">Needs the GitHub CLI signed in (gh auth login).</span></span>
            </label>
          </>
        )}
        <label className="choice">
          <input type="checkbox" checked={pushAfter} onChange={(e) => setPushAfter(e.target.checked)} />
          <span><b>Push after adding</b><span className="hint">Shows what will be pushed first. Needs a commit.</span></span>
        </label>
        <div className="buttons">
          <button onClick={onClose} disabled={busy}>Cancel</button>
          <button className="primary" onClick={run} disabled={busy || !ready}>Add Origin</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
