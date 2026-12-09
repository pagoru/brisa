/** New Project: from a folder on this computer, or by cloning a GitHub repository. */
import { message, open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { gitBranches, githubRepos, projectClone, projectGitInit, type GithubRepo } from "./backend";
import { shortPath } from "./project";
import "./git/git.css";
import "./newProject.css";

const PARENT = "brisa.cloneParent";

/** `owner/name`, or an address ending in `name` or `name.git`. */
export function repoName(input: string) {
  const last = input.trim().replace(/\/+$/, "").split(/[/:]/).pop() ?? "";
  return last.replace(/\.git$/, "");
}

type Props = { onClose: () => void; onCreate: (root: string) => void };

export function NewProject({ onClose, onCreate }: Props) {
  const [tab, setTab] = useState<"folder" | "github">("folder");
  const [busy, setBusy] = useState(false);
  const fail = (title: string) => (e: unknown) => message(String(e), { title, kind: "error" });

  // Folder
  const [folder, setFolder] = useState("");
  const [isRepo, setIsRepo] = useState(true);
  const [init, setInit] = useState(false);
  const chooseFolder = async () => {
    const picked = await open({ directory: true, title: "Choose Project Folder" });
    if (!picked) return;
    setFolder(picked);
    setIsRepo((await gitBranches(picked)) !== null);
  };
  const fromFolder = async () => {
    setBusy(true);
    try {
      if (init && !isRepo) await projectGitInit(folder);
      onCreate(folder);
    } catch (e) {
      await fail("Could not create the project")(e);
    } finally {
      setBusy(false);
    }
  };

  // GitHub
  const [address, setAddress] = useState("");
  const [name, setName] = useState<string>();
  const [parent, setParent] = useState(() => localStorage.getItem(PARENT) ?? "");
  const [repos, setRepos] = useState<GithubRepo[]>();
  const [why, setWhy] = useState("");
  useEffect(() => {
    if (tab !== "github" || repos) return;
    githubRepos().then(setRepos, (e) => (setRepos([]), setWhy(String(e))));
  }, [tab]);
  const folderName = name ?? repoName(address);
  const chooseParent = async () => {
    const picked = await open({ directory: true, title: "Clone Into Folder" });
    if (picked) setParent(picked);
  };
  const pick = (repo: GithubRepo) => (setAddress(repo.nameWithOwner), setName(undefined));
  const clone = async () => {
    setBusy(true);
    try {
      const root = await projectClone(address, parent, folderName);
      localStorage.setItem(PARENT, parent);
      onCreate(root);
    } catch (e) {
      await fail("Could not clone")(e);
    } finally {
      setBusy(false);
    }
  };
  const shown = (repos ?? []).filter((r) => r.nameWithOwner.toLowerCase().includes(address.trim().toLowerCase()));

  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog wide new-project" onKeyDown={(e) => e.key === "Escape" && !busy && onClose()}>
        <strong>New Project</strong>
        <div className="tabs">
          <button className={tab === "folder" ? "on" : ""} onClick={() => setTab("folder")}>From folder</button>
          <button className={tab === "github" ? "on" : ""} onClick={() => setTab("github")}>From GitHub</button>
        </div>
        {tab === "folder" ? (
          <>
            <div className="field">
              <input readOnly value={folder ? shortPath(folder) : ""} placeholder="No folder chosen" />
              <button onClick={chooseFolder} disabled={busy}>Choose…</button>
            </div>
            {folder && !isRepo && (
              <label className="choice">
                <input type="checkbox" checked={init} onChange={(e) => setInit(e.target.checked)} />
                <span>
                  <b>Initialize git</b>
                  <span className="hint">Runs git init. You can add origin from GitHub in the Git card.</span>
                </span>
              </label>
            )}
            <div className="buttons">
              <button onClick={onClose} disabled={busy}>Cancel</button>
              <button className="primary" onClick={fromFolder} disabled={busy || !folder}>Open</button>
            </div>
          </>
        ) : (
          <>
            <input
              autoFocus
              value={address}
              placeholder="Search your repositories, or paste owner/name or an address"
              onChange={(e) => (setAddress(e.target.value), setName(undefined))}
            />
            <div className="repos">
              {!repos && <div className="hint">Loading your repositories…</div>}
              {repos && shown.length === 0 && (
                <div className="hint">{why || "No repository matches. The text above is used as an address."}</div>
              )}
              {shown.slice(0, 50).map((repo) => (
                <div key={repo.url} className="repo" onClick={() => pick(repo)}>
                  <strong>{repo.nameWithOwner}</strong>
                  {repo.isPrivate && <span className="hint">private</span>}
                  <span className="hint">{repo.description}</span>
                </div>
              ))}
            </div>
            <div className="field">
              <input readOnly value={parent ? shortPath(parent) : ""} placeholder="Folder to clone into" />
              <button onClick={chooseParent} disabled={busy}>Choose…</button>
            </div>
            <div className="field">
              <span className="hint">Folder name</span>
              <input value={folderName} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="buttons">
              <button onClick={onClose} disabled={busy}>Cancel</button>
              <button className="primary" onClick={clone} disabled={busy || !address.trim() || !parent || !folderName}>
                {busy ? "Cloning…" : "Clone and Open"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
