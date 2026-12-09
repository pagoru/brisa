import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useState } from "react";
import { icons } from "../icons";
import { showHistory, useProject } from "../project";
import * as git from "./api";
import { Changes } from "./Changes";
import { OriginDialog } from "./OriginDialog";
import { Log } from "./Log";
import { useGitData } from "./repo";
import { Toolbar } from "./Toolbar";
import "./git.css";

type Params = { view?: "changes" | "log"; focus?: number };

export function GitCard({ api, containerApi, params }: IDockviewPanelProps<Params>) {
  const { root, openFile } = useProject();
  const view = params.view ?? "changes";
  const [visible, setVisible] = useState(api.isVisible);
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);

  const [adding, setAdding] = useState(false);
  const { data: repo, error } = useGitData(root, visible, () => git.overview(root));

  // What stopped is dealt with in Changes.
  useEffect(() => {
    if (repo?.operation) api.updateParameters({ view: "changes" });
  }, [repo?.operation]);

  if (repo === null) {
    return (
      <div className="center">
        This project is not a git repository
        <button className="primary" onClick={() => setAdding(true)}>Add origin from GitHub…</button>
        {adding && <OriginDialog root={root} isRepo={false} onClose={() => setAdding(false)} />}
      </div>
    );
  }
  if (!repo) return <div className="center error">{error}</div>;

  const tab = (name: Params["view"], label: string) => (
    <button className={view === name ? "on" : ""} onClick={() => api.updateParameters({ view: name })}>{label}</button>
  );

  return (
    <div className="git">
      <div className="git-bar git-top">
        {tab("changes", repo.changes.length ? `Changes ${repo.changes.length}` : "Changes")}
        {tab("log", "Log")}
        <span className="git-gap" />
        <Toolbar root={root} />
        <span className="git-head" title={repo.upstream ? `tracks ${repo.upstream}` : "No upstream branch"}>
          {icons.branch}
          {repo.branch || `detached at ${repo.head.slice(0, 8)}`}
          {repo.ahead > 0 && <span className="hint">↑{repo.ahead}</span>}
          {repo.behind > 0 && <span className="hint">↓{repo.behind}</span>}
        </span>
      </div>
      {!repo.origin && (
        <div className="git-bar">
          <span className="hint">No origin remote.</span>
          <button onClick={() => setAdding(true)}>Add origin from GitHub…</button>
        </div>
      )}
      {adding && <OriginDialog root={root} isRepo onClose={() => setAdding(false)} />}
      {/* Both stay mounted, so selections and the message are still there. */}
      <div className="git-view" hidden={view !== "changes"}>
        <Changes
          root={root}
          repo={repo}
          onOpen={openFile}
          onHistory={(file) => showHistory(containerApi, file)}
          focus={params.focus}
          active={visible && view === "changes"}
        />
      </div>
      <div className="git-view" hidden={view !== "log"}>
        <Log root={root} active={visible && view === "log"} current={repo.branch} />
      </div>
    </div>
  );
}
