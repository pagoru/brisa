/** Every GitHub repository you can access (through `gh`), grouped by owner and filtered by what is typed. */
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

const day = (iso: string) => iso.slice(0, 10);

/** Repositories grouped by owner (your account and organizations), newest push first. */
export function groupByOwner(repos: GithubRepo[]): [string, GithubRepo[]][] {
  const groups = new Map<string, GithubRepo[]>();
  for (const repo of repos) groups.set(repo.owner, [...(groups.get(repo.owner) ?? []), repo]);
  return [...groups];
}

export function RepoList({ repos, why, filter, onPick }: Props) {
  const wanted = filter.trim().toLowerCase();
  const shown = (repos ?? []).filter((r) =>
    `${r.nameWithOwner} ${r.description}`.toLowerCase().includes(wanted)
  );
  return (
    <div className="repos">
      {!repos && <div className="hint">Loading your repositories…</div>}
      {repos && shown.length === 0 && (
        <div className="hint">{why || "No repository matches. The text above is used as an address."}</div>
      )}
      {groupByOwner(shown).map(([owner, group]) => (
        <div key={owner}>
          <div className="hint owner">{owner} ({group.length})</div>
          {group.map((repo) => (
            <div key={repo.url} className="repo" onClick={() => onPick(repo)}>
              <strong>{repo.nameWithOwner.slice(owner.length + 1)}</strong>
              {repo.isPrivate && <span className="hint">private</span>}
              <span className="hint">{repo.description}</span>
              <span className="hint updated" title="Last push">{day(repo.pushedAt)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
