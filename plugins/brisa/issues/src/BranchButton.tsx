/** Starts work on a GitHub issue: a branch linked to it, made there and checked out here. Later it is the way back to that branch. */
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as git from "@brisa/parts/git/api";
import { checkout } from "@brisa/parts/git/branchActions";
import { attempt, useGitData } from "@brisa/parts/git/repo";
import { icons } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { isBranchOf, isValidBranch } from "./branchName";
import { issueBranch } from "./github";

/** The remote whose address made this the project's repository. */
const REMOTE = "origin";

type Props = {
  id: number;
  /** The name it gets unless it is changed. */
  name: string;
  repo: string;
  /** Where it starts unless another is picked. */
  main: string;
  active: boolean;
};

export function BranchButton({ id, name, repo, main, active }: Props) {
  const { root } = useProject();
  const { data } = useGitData(root, active, () => Promise.all([git.overview(root), git.refs(root)]));
  const [at, setAt] = useState<DOMRect>();
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!data) return null;
  const [overview, refs] = data;
  // The one checked out, else one that is here, else one of the remote.
  const mine = refs.filter((r) => isBranchOf(r.name, id)).sort((a, b) => Number(b.current) - Number(a.current) || Number(!!a.remote) - Number(!!b.remote))[0];

  if (mine) {
    return (
      <button className="issue-branch" disabled={busy || mine.current} title={mine.current ? `${mine.name} is checked out` : `Check out ${mine.name}`} onClick={() => void checkout(root, mine)}>
        {mine.current ? icons.check : icons.branch}
        <span>{mine.current ? "Checked Out" : "Check Out Branch"}</span>
      </button>
    );
  }
  const create = async (branch: string, base: string) => {
    setBusy(true);
    let made = "";
    // GitHub names it when the name was left alone: only it knows where it cuts a long title.
    await attempt(root, `Could not create ${branch}`, async () => (made = await issueBranch(root, repo, id, branch === name ? null : branch, base)));
    if (made) await checkout(root, { remote: REMOTE, name: made });
    setBusy(false);
  };
  return (
    <>
      <button
        ref={button}
        className="issue-branch"
        disabled={busy}
        // Keeps the click from reaching the open popup's "clicked outside" handler.
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => setAt(at ? undefined : button.current!.getBoundingClientRect())}
      >
        {icons.branch}
        <span>{busy ? "Creating…" : "Create Branch"}</span>
      </button>
      {at && <BranchPopup at={at} name={name} main={main} refs={refs} dirty={!!overview?.changes.length} onClose={() => setAt(undefined)} onCreate={(branch, base) => void create(branch, base)} />}
    </>
  );
}

type PopupProps = { at: DOMRect; name: string; main: string; refs: git.Ref[]; dirty: boolean; onClose: () => void; onCreate: (name: string, base: string) => void };

function BranchPopup({ at, name, main, refs, dirty, onClose, onCreate }: PopupProps) {
  const popup = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(name);
  // GitHub makes it, so it can only start from what is there.
  const there = refs.filter((r) => r.remote === REMOTE).map((r) => r.name);
  const bases = [...new Set([...(main ? [main] : []), ...there])];
  const [base, setBase] = useState(bases[0] ?? "");
  const taken = refs.some((r) => r.name === value);
  const ready = !!base && !taken && isValidBranch(value);
  useLayoutEffect(() => {
    const element = popup.current!;
    // Keep it inside the window.
    element.style.left = `${Math.max(8, Math.min(at.right - element.offsetWidth, window.innerWidth - element.offsetWidth - 8))}px`;
    element.style.top = `${Math.min(at.bottom + 4, window.innerHeight - element.offsetHeight - 8)}px`;
    const outside = (e: Event) => !element.contains(e.target as Node) && onClose();
    window.addEventListener("mousedown", outside);
    return () => window.removeEventListener("mousedown", outside);
  }, [at]);

  return createPortal(
    <form
      ref={popup}
      className="menu context issue-branch-popup"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onClose();
        onCreate(value, base);
      }}
    >
      <label>
        Branch name
        <textarea
          autoFocus
          rows={Math.min(4, Math.ceil(value.length / 44) || 1)}
          value={value}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            e.currentTarget.form!.requestSubmit();
          }}
          onChange={(e) => setValue(e.target.value.replace(/\s/g, "-"))}
        />
      </label>
      <label>
        From
        <select value={base} onChange={(e) => setBase(e.target.value)}>
          {bases.map((b) => <option key={b} value={b}>{b === main ? `${b} (default)` : b}</option>)}
        </select>
      </label>
      <span className="hint">{taken ? "There is a branch with this name already." : value && !isValidBranch(value) ? "Git does not allow this name." : "Named as GitHub does. It is created there too, linked to this issue."}</span>
      {dirty && <span className="hint">Your uncommitted changes come along.</span>}
      <div className="buttons">
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!ready}>Create and Check Out</button>
      </div>
    </form>,
    document.body,
  );
}
