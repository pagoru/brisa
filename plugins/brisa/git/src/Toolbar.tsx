/** Fetch, pull, push and the stash. */
import { useState } from "react";
import * as git from "@brisa/parts/git/api";
import { ContextMenu, type MenuAt, type MenuItem } from "@brisa/parts/git/popups";
import { attempt, operate } from "@brisa/parts/git/repo";
import { push } from "@brisa/parts/git/sync";
import { updateBranches } from "@brisa/parts/git/branchActions";

export function Toolbar({ root }: { root: string }) {
  const [busy, setBusy] = useState("");
  const [menu, setMenu] = useState<MenuAt>();

  const run = (label: string, work: () => Promise<unknown>) => async () => {
    setBusy(label);
    await work();
    setBusy("");
  };
  const open = (items: MenuItem[]) => (e: React.MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    setMenu({ x: box.left, y: box.bottom + 4, items });
  };

  if (busy) return <span className="hint">{busy}…</span>;
  return (
    <>
      <button
        title="Fetch every remote and forget branches deleted there"
        onClick={run("Fetching", () => attempt(root, "Fetch failed", () => git.fetch(root)))}
      >
        Fetch
      </button>
      <button
        onClick={open([
          { label: "Pull with Rebase", run: run("Pulling", () => operate(root, "Pull", () => git.pull(root, true))) },
          { label: "Pull with Merge", run: run("Pulling", () => operate(root, "Pull", () => git.pull(root, false))) },
          "separator",
          {
            label: "Update Other Branches",
            run: run("Updating", () => updateBranches(root)),
          },
        ])}
      >
        Pull ▾
      </button>
      <button onClick={run("Pushing", () => push(root))}>Push</button>
      <button
        title="Stash"
        onClick={open([
          { label: "Stash All Changes", run: () => void attempt(root, "Stash failed", () => git.stash(root, false)) },
          { label: "Unstash Latest", run: () => void attempt(root, "Unstash failed", () => git.stash(root, true)) },
        ])}
      >
        ⋯
      </button>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </>
  );
}
