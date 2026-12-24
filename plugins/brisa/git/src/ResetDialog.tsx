/** Moving the branch to another commit, with what each way does to your work. */
import { message } from "@brisa/parts/dialog";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as git from "@brisa/parts/git/api";
import { attempt } from "@brisa/parts/git/repo";

const MODES = [
  ["soft", "Soft", "Their changes stay, staged. Your files do not change."],
  ["mixed", "Mixed", "Their changes stay, unstaged. Your files do not change."],
  ["keep", "Keep", "Files go back, but uncommitted changes stay. Refuses if they overlap."],
  ["hard", "Hard", "Files match the commit. Uncommitted changes are saved in a stash first."],
] as const;

type Props = { root: string; hash: string; branch: string; onClose: () => void };

export function ResetDialog({ root, hash, branch, onClose }: Props) {
  const [mode, setMode] = useState<string>("mixed");
  const [leaving, setLeaving] = useState<git.Plan>();
  useEffect(() => {
    git.rebasePlan(root, hash, null).then(setLeaving, () => {});
  }, []);

  const run = () => {
    onClose();
    attempt(root, "Reset failed", async () => {
      if (await git.reset(root, hash, mode)) {
        await message("Your uncommitted changes are in the stash. Bring them back with ⋯ → Unstash Latest.", {
          title: "Changes stashed",
        });
      }
    });
  };

  const count = leaving?.commits.length ?? 0;
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <strong>Reset {branch || "HEAD"} to {hash.slice(0, 8)}</strong>
        {leaving && (
          <div className="hint">
            {count === 0
              ? "No commits of its own leave the branch."
              : `${count} ${count === 1 ? "commit leaves" : "commits leave"} the branch. It is now at ${leaving.head.slice(0, 8)}.`}
          </div>
        )}
        {MODES.map(([value, label, explanation]) => (
          <label key={value} className="choice">
            <input type="radio" checked={mode === value} onChange={() => setMode(value)} />
            <span>
              <b>{label}</b>
              <span className="hint">{explanation}</span>
            </span>
          </label>
        ))}
        <div className="buttons">
          <button onClick={onClose} autoFocus>Cancel</button>
          <button className="primary" onClick={run}>Reset</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
