/** The project's issues: those of its GitHub repository, and those Brisa keeps on the `issues` branch. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useState } from "react";
import { overview } from "@brisa/parts/git/api";
import { useGitData } from "@brisa/parts/git/repo";
import { githubMark, logo } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { BranchIssues } from "./BranchIssues";
import { githubRepo } from "@brisa/parts/git/githubRepo";
import { useOn } from "@brisa/parts/plugins/store";
import { GithubIssues } from "./GithubIssues";
import "@brisa/parts/git/git.css";
import "./issues.css";

type Tab = "github" | "brisa";

export function IssuesCard({ api, params }: IDockviewPanelProps<{ tab?: Tab }>) {
  const { root } = useProject();
  const [visible, setVisible] = useState(api.isVisible);
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);
  const { data: git } = useGitData(root, visible, () => overview(root));
  const repo = useOn("github") ? githubRepo(git?.origin) : undefined;
  // The tab stays with the project's layout.
  const tab: Tab = repo && params.tab !== "brisa" ? "github" : "brisa";
  if (git === undefined) return null;

  return (
    <div className="git issues">
      {repo && (
        <div className="issues-tabs" role="tablist">
          <button role="tab" aria-selected={tab === "github"} title={`Issues of ${repo} on GitHub`} onClick={() => api.updateParameters({ tab: "github" })}>{githubMark}{repo}</button>
          <button role="tab" aria-selected={tab === "brisa"} title="Issues on this repository's issues branch" onClick={() => api.updateParameters({ tab: "brisa" })}>{logo}Brisa</button>
        </div>
      )}
      {/* Both stay, so what is being written in one is there after a look at the other. */}
      {repo && <div className="issues-page" hidden={tab !== "github"}><GithubIssues key={repo} repo={repo} visible={visible && tab === "github"} /></div>}
      <div className="issues-page" hidden={tab !== "brisa"}><BranchIssues visible={visible && tab === "brisa"} /></div>
    </div>
  );
}
