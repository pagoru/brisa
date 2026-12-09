/** Your GitHub repositories (through `gh`), filtered by what is typed. Shared by the dialogs. */
import { useEffect, useState } from "react";
import { githubRepos, type GithubRepo } from "./backend";

/** Loaded on the first use. `why` is gh's message when the list cannot be had. */
export function useRepos(active: boolean) {
  const [repos, setRepos] = useState<GithubRepo[]>();
  const [why, setWhy] = useState("");
  useEffect(() => {
    if (!active || repos) return;
    githubRepos().then(setRepos, (e) => (setRepos([]), setWhy(String(e))));
  }, [active]);
  return { repos, why };
}

type Props = { repos: GithubRepo[] | undefined; why: string; filter: string; onPick: (repo: GithubRepo) => void };

export function RepoList({ repos, why, filter, onPick }: Props) {
  const wanted = filter.trim().toLowerCase();
  const shown = (repos ?? []).filter((r) => r.nameWithOwner.toLowerCase().includes(wanted));
  return (
    <div className="repos">
      {!repos && <div className="hint">Loading your repositories…</div>}
      {repos && shown.length === 0 && (
        <div className="hint">{why || "No repository matches. The text above is used as an address."}</div>
      )}
      {shown.slice(0, 50).map((repo) => (
        <div key={repo.url} className="repo" onClick={() => onPick(repo)}>
          <strong>{repo.nameWithOwner}</strong>
          {repo.isPrivate && <span className="hint">private</span>}
          <span className="hint">{repo.description}</span>
        </div>
      ))}
    </div>
  );
}
