/** Choose what a rebase does with each commit, and see the result before running it. */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as git from "./api";
import { groups, startSteps, toSteps, type Row } from "./rebase";
import { operate } from "./repo";

export type RebaseTarget = {
  /** Replay the current branch onto this ref… */
  onto?: string;
  /** …or rewrite it from this commit on. */
  from?: string;
  title: string;
};

const ACTIONS: [git.Action, string][] = [
  ["pick", "Pick"],
  ["reword", "Reword"],
  ["squash", "Squash"],
  ["fixup", "Fixup"],
  ["drop", "Drop"],
];

export function RebaseDialog({ root, target, onClose }: { root: string; target: RebaseTarget; onClose: () => void }) {
  const [plan, setPlan] = useState<git.Plan>();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [dragged, setDragged] = useState<string>();

  useEffect(() => {
    git.rebasePlan(root, target.onto ?? null, target.from ?? null).then(
      (found) => {
        setPlan(found);
        setRows(startSteps(found.commits));
      },
      (e) => setError(String(e)),
    );
    const release = () => setDragged(undefined);
    window.addEventListener("pointerup", release);
    return () => window.removeEventListener("pointerup", release);
  }, []);

  const change = (hash: string, patch: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.commit.hash === hash ? { ...r, ...patch } : r)));
  const move = (hash: string, to: number) =>
    setRows((all) => {
      const from = all.findIndex((r) => r.commit.hash === hash);
      if (from < 0 || to < 0 || to >= all.length) return all;
      const next = [...all];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  const result = groups(rows);
  const pushed = plan?.commits.filter((c) => c.pushed).length ?? 0;
  const dropped = rows.filter((r) => r.action === "drop").length;
  const invalid = result.some((g) => !g.leader)
    ? "The first commit has nothing to squash into."
    : result.some((g) => g.needsMessage && !g.message.trim())
    ? "Write a message."
    : "";

  const run = () => {
    onClose();
    operate(root, "Rebase", () => git.rebase(root, plan!.base, plan!.head, toSteps(rows)));
  };

  return createPortal(
    <div className="scrim">
      <div className="dialog wide" onKeyDown={(e) => e.key === "Escape" && onClose()} tabIndex={-1}>
        <strong>{target.title}</strong>
        {error && <div className="error">{error}</div>}
        {plan && plan.commits.length === 0 && (
          <div className="hint">
            The current branch has no commits of its own to replay. Use Merge to catch up with the other branch.
          </div>
        )}
        {rows.length > 0 && (
          <>
            <div className="hint">Oldest first. Drag a row, or use the arrows, to reorder.</div>
            <div className="rebase-rows">
              {rows.map((row, i) => {
                const group = result.find((g) => g.leader?.commit.hash === row.commit.hash);
                return (
                  <div
                    key={row.commit.hash}
                    className={`rebase-row ${row.action}${dragged === row.commit.hash ? " dragged" : ""}`}
                    onPointerEnter={() => dragged && move(dragged, i)}
                  >
                    <div className="line">
                      <span className="grip" onPointerDown={() => setDragged(row.commit.hash)}>⋮⋮</span>
                      <select
                        value={row.action}
                        onChange={(e) => change(row.commit.hash, { action: e.target.value as git.Action })}
                      >
                        {ACTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      <span className="subject" title={row.commit.message}>{row.commit.message.split("\n")[0]}</span>
                      <span className="hint">
                        {row.commit.hash.slice(0, 8)} {row.commit.author}
                        {row.commit.pushed && " · pushed"}
                      </span>
                      <button title="Move up" disabled={i === 0} onClick={() => move(row.commit.hash, i - 1)}>↑</button>
                      <button title="Move down" disabled={i === rows.length - 1} onClick={() => move(row.commit.hash, i + 1)}>
                        ↓
                      </button>
                    </div>
                    {group?.needsMessage && (
                      <textarea
                        aria-label="New commit message"
                        value={group.message}
                        onChange={(e) => change(row.commit.hash, { message: e.target.value })}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="rebase-result">
              <div className="hint">
                Result, newest first, on top of {target.onto
                  ? target.onto.replace(/^refs\/(heads|remotes)\//, "")
                  : plan?.base?.slice(0, 8) ?? "nothing (new first commit)"}
              </div>
              {[...result].reverse().map((g, i) => (
                <div key={g.leader?.commit.hash ?? i}>
                  • {(g.needsMessage ? g.message : g.leader?.commit.message ?? "").split("\n")[0]}
                  {g.squashed > 0 && <span className="hint">{" "}({g.squashed} squashed into it)</span>}
                </div>
              ))}
              {dropped > 0 && <div className="error">{dropped} dropped: their changes are removed.</div>}
              {pushed > 0 && (
                <div className="error">{pushed} of these are on a remote. Pushing afterwards needs force.</div>
              )}
              {plan!.merges > 0 && <div className="error">Merge commits in this range are flattened.</div>}
              <div className="hint">
                Uncommitted changes are set aside and put back. Before the rebase the branch was at{" "}
                {plan!.head.slice(0, 8)}.
              </div>
            </div>
          </>
        )}
        <div className="buttons">
          <span className="error">{invalid}</span>
          <button onClick={onClose} autoFocus>Cancel</button>
          <button className="primary" disabled={!rows.length || !!invalid} onClick={run}>Rebase</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
