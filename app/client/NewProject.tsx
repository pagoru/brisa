/** New Project: from a folder on this computer, or by cloning a GitHub repository. */
import { open } from "@tauri-apps/plugin-dialog";
import { message } from "./dialog";
import { useState } from "react";
import { createPortal } from "react-dom";
import { gitBranches, projectClone, projectGitInit, type GithubRepo } from "./backend";
import { folderPath } from "./folderPath";
import { shortPath } from "./project";
import { RepoList, useRepos } from "./RepoList";
import "./git/git.css";
import "./newProject.css";

const PARENT = "brisa.cloneParent";

/** `owner/name`, or an address ending in `name` or `name.git`. */
export function repoName(input: string) {
  const last = input.trim().replace(/\/+$/, "").split(/[/:]/).pop() ?? "";
  return last.replace(/\.git$/, "");
}

/** `initial` starts on the GitHub tab with this repository chosen. */
type Props = { onClose: () => void; onCreate: (root: string) => void; initial?: { address: string; name: string } };

export function NewProject({ onClose, onCreate, initial }: Props) {
  const [tab, setTab] = useState<"folder" | "github">(initial ? "github" : "folder");
  const [busy, setBusy] = useState(false);
  const fail = (title: string) => (e: unknown) => message(String(e), { title, kind: "error" });

  // Folder
  const [folder, setFolder] = useState("");
  const [isRepo, setIsRepo] = useState(true);
  const [init, setInit] = useState(false);
  const chooseFolder = async () => {
    const picked = await open({ directory: true, title: "Choose Project Folder" });
    if (!picked) return;
    setFolder(folderPath(picked));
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
  const [address, setAddress] = useState(initial?.address ?? "");
  const [name, setName] = useState<string>();
  const [parent, setParent] = useState(() => localStorage.getItem(PARENT) ?? "");
  const { repos, why } = useRepos(tab === "github");
  const folderName = name ?? repoName(address);
  const chooseParent = async () => {
    const picked = await open({ directory: true, title: "Clone Into Folder" });
    if (picked) setParent(folderPath(picked));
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
            <RepoList repos={repos} why={why} filter={address} onPick={pick} />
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
