/** Continue or abort what stopped, and settle conflicted files. */
import { ask } from "@tauri-apps/plugin-dialog";
import * as git from "./api";
import { attempt, operate } from "./repo";

/** What git calls "ours" and "theirs" depends on what is going on. */
const sides = (operation: git.Overview["operation"]) =>
  operation === "rebase"
    // A rebase replays your commits onto the other branch, so "ours" is that branch.
    ? { ours: ["Keep Base", "the base branch's"], theirs: ["Take Commit", "the replayed commit's"] }
    : { ours: ["Keep Current", "the current branch's"], theirs: ["Take Incoming", "the incoming"] };

export function Stopped({ root, repo }: { root: string; repo: git.Overview }) {
  const { operation } = repo;
  if (!operation) return null;
  const conflicts = repo.changes.some((c) => c.kind === "conflict");

  const abort = async () => {
    const sure = await ask(
      `Abort the ${operation}? The branch returns to how it was before. Edits made since it stopped, including resolved conflicts, are discarded.`,
      { title: `Abort ${operation}`, kind: "warning", okLabel: "Abort" },
    );
    if (sure) await operate(root, "Abort", () => git.step(root, "abort"));
  };
  const skip = async () => {
    const sure = await ask(
      "Leave this commit out and go on? Its changes are discarded. Commits being squashed into it would join the one before.",
      { title: "Skip commit", kind: "warning", okLabel: "Skip" },
    );
    if (sure) await operate(root, "Skip", () => git.step(root, "skip"));
  };

  return (
    <div className="git-stopped">
      <span>
        <strong>A {operation} is in progress{repo.progress ? ` (${repo.progress})` : ""}.</strong>{" "}
        {conflicts ? "Settle the conflicted files, then continue." : "Continue when you are ready."}
      </span>
      <button className="primary" disabled={conflicts} onClick={() => operate(root, "Continue", () => git.step(root, "continue"))}>
        Continue
      </button>
      {operation !== "merge" && <button onClick={skip}>Skip</button>}
      <button onClick={abort}>Abort</button>
    </div>
  );
}

/** Buttons on a conflicted file. Double-click the file to edit it. */
export function Conflict({ root, repo, path }: { root: string; repo: git.Overview; path: string }) {
  const side = sides(repo.operation);
  const take = async (which: "ours" | "theirs") => {
    const [label, whose] = side[which];
    const sure = await ask(`Replace ${path} with ${whose} version? Edits you made in it are lost.`, {
      title: label,
      kind: "warning",
      okLabel: label,
    });
    if (sure) await attempt(root, label, () => git.resolve(root, path, which));
  };
  const button = (label: string, title: string, run: () => void) => (
    <button
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        run();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {label}
    </button>
  );

  return (
    <>
      {button(side.ours[0], `Use ${side.ours[1]} version`, () => take("ours"))}
      {button(side.theirs[0], `Use ${side.theirs[1]} version`, () => take("theirs"))}
      {button("Resolved", "I fixed the file by hand", () =>
        void attempt(root, "Not resolved yet", () => git.resolve(root, path, "edited")))}
    </>
  );
}
