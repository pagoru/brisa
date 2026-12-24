import { useState } from "react";
import { icons } from "@brisa/parts/icons";
import type { Ref } from "@brisa/parts/git/api";
import { checkout } from "@brisa/parts/git/branchActions";

type Props = {
  root: string;
  refs: Ref[];
  /** The branch whose history the log shows, or null for all. */
  shown: string | null;
  onShow: (full: string | null) => void;
  onMenu: (e: React.MouseEvent, branch: Ref) => void;
  onNew: () => void;
};

/** Click shows a branch's history, double-click is Checkout, right-click has the rest. */
export function Branches({ root, refs, shown, onShow, onMenu, onNew }: Props) {
  const [query, setQuery] = useState("");
  const found = refs.filter((r) => `${r.remote ?? ""}/${r.name}`.toLowerCase().includes(query.toLowerCase()));
  const remotes = [...new Set(found.flatMap((r) => r.remote ?? []))];
  const groups = [
    { title: "Local", refs: found.filter((r) => !r.remote) },
    ...remotes.map((remote) => ({ title: remote, refs: found.filter((r) => r.remote === remote) })),
  ];

  return (
    <aside className="git-branches">
      <div className="git-bar">
        <input placeholder="Filter branches" value={query} spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
        <button title="New branch from the current commit" onClick={onNew}>{icons.plus}</button>
      </div>
      <div className="tree">
        <div className={shown === null ? "row selected" : "row"} onClick={() => onShow(null)}>All branches</div>
        {groups.map((group) => (
          <section key={group.title}>
            <div className="row hint">{group.title}</div>
            {group.refs.map((branch) => (
              <div
                key={branch.full}
                className={["row", branch.full === shown && "selected", branch.current && "current"]
                  .filter(Boolean).join(" ")}
                title={[
                  branch.upstream && `tracks ${branch.upstream}${branch.track ? ` (${branch.track})` : ""}`,
                  branch.worktree && `checked out in ${branch.worktree}`,
                ].filter(Boolean).join("\n") || undefined}
                onClick={() => onShow(branch.full === shown ? null : branch.full)}
                onDoubleClick={() => !branch.current && !branch.worktree && checkout(root, branch)}
                onContextMenu={(e) => onMenu(e, branch)}
              >
                {icons.branch}
                <span>{branch.name}</span>
                <span className="hint">{marks(branch)}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}

function marks(branch: Ref) {
  const count = (word: string) => new RegExp(`${word} (\\d+)`).exec(branch.track)?.[1];
  return [
    count("ahead") && `↑${count("ahead")}`,
    count("behind") && `↓${count("behind")}`,
    branch.track === "gone" && "gone",
    branch.worktree && "in worktree",
  ].filter(Boolean).join(" ");
}
