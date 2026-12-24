/** New Project: from a language template, from a folder on this computer, or by cloning a GitHub repository. */
import { open } from "@tauri-apps/plugin-dialog";
import { message } from "./dialog";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { gitBranches, projectClone, projectCreate, projectGitInit, tempCreate, templateList, type GithubRepo, type TemplateChoice } from "./backend";
import { GithubAccount } from "./GithubAccount";
import { isOn } from "./plugins/store";
import { fileIcon, githubMark, languageIcon } from "./icons";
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
  const [tab, setTab] = useState<"folder" | "github" | "new">(initial ? "github" : "new");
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

  // New: a starter template, in a folder or temporary
  const [templates, setTemplates] = useState<TemplateChoice[]>([]);
  const [template, setTemplate] = useState("deno");
  const [temporary, setTemporary] = useState(true);
  const [fileAt, setFileAt] = useState(0);
  const [gitInit, setGitInit] = useState(true);
  const chosen = templates.find((t) => t.id === template);
  const [newName, setNewName] = useState("");
  const [newParent, setNewParent] = useState(() => localStorage.getItem(PARENT) ?? "");
  useEffect(() => void templateList().then(setTemplates, fail("Could not list templates")), []);
  const chooseNewParent = async () => {
    const picked = await open({ directory: true, title: "Create In Folder" });
    if (picked) setNewParent(folderPath(picked));
  };
  const create = async () => {
    setBusy(true);
    try {
      if (temporary) return onCreate(await tempCreate(template));
      const root = await projectCreate(newParent, newName.trim(), template, gitInit);
      localStorage.setItem(PARENT, newParent);
      onCreate(root);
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
  const [signedIn, setSignedIn] = useState<boolean>();
  const { repos, why } = useRepos(tab === "github" && signedIn === true);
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
          <button className={tab === "new" ? "on" : ""} onClick={() => setTab("new")}>New</button>
          <button className={tab === "folder" ? "on" : ""} onClick={() => setTab("folder")}>From folder</button>
          {(isOn("github") || initial) && <button className={tab === "github" ? "on" : ""} onClick={() => setTab("github")}>{githubMark}From GitHub</button>}
        </div>
        {tab === "new" ? (
          <>
            <div className="languages">
              {templates.map((t) => (
                <div
                  key={t.id}
                  className={`language${t.id === template ? " on" : ""}`}
                  onClick={() => (setTemplate(t.id), setFileAt(0))}
                >
                  {languageIcon(t.id)}
                  <span>
                    <b>{t.label}</b>
                    <span className="hint">{t.desc}</span>
                  </span>
                </div>
              ))}
              <div className={`language${template === "empty" ? " on" : ""}`} onClick={() => (setTemplate("empty"), setFileAt(0))}>
                {languageIcon("empty")}
                <span>
                  <b>Empty</b>
                  <span className="hint">No files, no config</span>
                </span>
              </div>
            </div>
            <div className="preview">
              <div className="tree">
                {chosen?.files.map((f, i) => (
                  <div key={f.path} className={i === fileAt ? "on" : ""} onClick={() => setFileAt(i)}>
                    {fileIcon(f.path)}
                    {f.path}
                  </div>
                ))}
                {!chosen?.files.length && <div className="hint">An empty folder</div>}
              </div>
              <pre>{chosen?.files[fileAt]?.content ?? "Nothing is created. Add files from the terminal."}</pre>
            </div>
            {chosen?.run && (
              <div className="command">
                <span className="prompt">$</span>
                <code>{chosen.run}</code>
                <span className="hint">Shift+F10 runs it</span>
                <button onClick={() => void navigator.clipboard.writeText(chosen.run)}>Copy</button>
              </div>
            )}
            <label className="choice">
              <input type="checkbox" checked={temporary} onChange={(e) => setTemporary(e.target.checked)} />
              <span>
                <b>Temporary</b>
                <span className="hint">Deleted when you close it. Save it later from the title bar.</span>
              </span>
            </label>
            {!temporary && (
              <>
                <div className="field">
                  <input readOnly value={newParent ? shortPath(newParent) : ""} placeholder="Folder to create it in" />
                  <button onClick={chooseNewParent} disabled={busy}>Choose…</button>
                </div>
                <div className="field">
                  <span className="hint">Folder name</span>
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} />
                </div>
                <label className="choice">
                  <input type="checkbox" checked={gitInit} onChange={(e) => setGitInit(e.target.checked)} />
                  <span><b>Initialize git</b></span>
                </label>
              </>
            )}
            <div className="buttons">
              <button onClick={onClose} disabled={busy}>Cancel</button>
              <button className="primary" onClick={create} disabled={busy || (!temporary && (!newParent || !newName.trim()))}>
                Create and Open
              </button>
            </div>
          </>
        ) : tab === "folder" ? (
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
            {signedIn === false && (
              <div className="banner">
                <span className="hint">Sign in to GitHub to list your repositories, or paste an address.</span>
                <GithubAccount compact onChange={(login) => setSignedIn(!!login)} />
              </div>
            )}
            {signedIn === undefined && <GithubAccount compact onChange={(login) => setSignedIn(!!login)} />}
            <input
              autoFocus
              value={address}
              placeholder="Search your repositories, or paste owner/name or an address"
              onChange={(e) => (setAddress(e.target.value), setName(undefined))}
            />
            {signedIn === true && <RepoList repos={repos} why={why} filter={address} onPick={pick} />}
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
