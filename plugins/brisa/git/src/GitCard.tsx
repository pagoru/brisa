import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useState } from "react";
import { icons } from "@brisa/parts/icons";
import { showGit, showHistory, useProject } from "@brisa/parts/project";
import * as git from "@brisa/parts/git/api";
import { Changes } from "./Changes";
import { OriginDialog } from "./OriginDialog";
import { Log } from "./Log";
import { useGitData } from "@brisa/parts/git/repo";
import { Toolbar } from "./Toolbar";
import { GitOff } from "@brisa/parts/trust/GitOff";
import { useTrust } from "@brisa/parts/trust/trust";
import "@brisa/parts/git/git.css";

type Params = { focus?: number };
type View = "changes" | "log";

/** The Changes and Log cards share this shell: the repository bar and one page. */
function GitCard({ api, containerApi, params, view }: IDockviewPanelProps<Params> & { view: View }) {
  const { root, openFile } = useProject();
  const [visible, setVisible] = useState(api.isVisible);
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);

  const [adding, setAdding] = useState(false);
  const { data: repo, error } = useGitData(root, visible, () => git.overview(root));
  const { question } = useTrust(root);

  if (question) return <GitOff root={root} />;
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

  return (
    <div className={view === "log" ? "git in-log" : "git"}>
      <div className="git-bar git-top">
        <span className="git-title">{view === "changes" ? "Changes" : "Log"}</span>
        {view === "changes" && repo.changes.length > 0 && <span className="hint">{repo.changes.length}</span>}
        <span className="git-gap" />
        <Toolbar root={root} />
        <span className="git-head" title={repo.upstream ? `tracks ${repo.upstream}` : "No upstream branch"}>
          {icons.branch}
          <span className="name">{repo.branch || `detached at ${repo.head.slice(0, 8)}`}</span>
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
      {view === "changes" ? (
        <div className="git-view">
          <Changes
            root={root}
            repo={repo}
            onOpen={openFile}
            onHistory={(file) => showHistory(containerApi, file)}
            focus={params.focus}
            active={visible}
          />
        </div>
      ) : (
        <div className="git-view">
          {repo.operation && (
            <div className="git-bar">
              <span className="hint">A {repo.operation} is in progress.</span>
              <button onClick={() => showGit(containerApi, "changes")}>Open Changes</button>
            </div>
          )}
          <Log root={root} active={visible} current={repo.branch} />
        </div>
      )}
    </div>
  );
}

export const ChangesCard = (props: IDockviewPanelProps<Params>) => <GitCard {...props} view="changes" />;
export const LogCard = (props: IDockviewPanelProps<Params>) => <GitCard {...props} view="log" />;
