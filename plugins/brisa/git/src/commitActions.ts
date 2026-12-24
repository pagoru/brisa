/** What can be done with commits picked in the log. */
import { ask } from "@brisa/parts/dialog";
import * as git from "@brisa/parts/git/api";
import { newBranch } from "@brisa/parts/git/branchActions";
import type { MenuItem, Question } from "@brisa/parts/git/popups";
import type { RebaseTarget } from "@brisa/parts/git/RebaseDialog";
import { attempt, operate } from "@brisa/parts/git/repo";

type Open = {
  prompt: (question: Question) => void;
  rebase: (target: RebaseTarget) => void;
  reset: (hash: string) => void;
};

async function checkoutCommit(root: string, hash: string) {
  const sure = await ask(
    `Checkout ${hash.slice(0, 8)}? You will be on no branch: start one before committing, or the commits are easy to lose.`,
    { title: "Checkout", okLabel: "Checkout" },
  );
  if (sure) await attempt(root, "Checkout failed", () => git.checkoutCommit(root, hash));
}

async function apply(root: string, revert: boolean, commits: git.Commit[]) {
  const verb = revert ? "Revert" : "Cherry-pick";
  // The log lists newest first: picking goes oldest first, reverting newest first.
  const ordered = revert ? commits : [...commits].reverse();
  const sure = await ask(
    [
      revert ? "Add commits that undo:" : "Copy onto the current branch:",
      ...ordered.map((c) => `• ${c.hash.slice(0, 8)} ${c.subject}`),
    ].join("\n"),
    { title: verb, okLabel: verb },
  );
  if (sure) await operate(root, verb, () => git.apply(root, revert, ordered.map((c) => c.hash)));
}

/** `selected` is in log order and holds the commit that was right-clicked. */
export function commitMenu(root: string, branch: string, selected: git.Commit[], open: Open): MenuItem[] {
  const many = selected.length > 1;
  const [first] = selected;
  const suffix = many ? ` ${selected.length} Commits` : "";
  return [
    { label: `Cherry-Pick${suffix}…`, run: () => void apply(root, false, selected) },
    { label: `Revert${suffix}…`, run: () => void apply(root, true, selected) },
    "separator",
    { label: "Checkout…", disabled: many, run: () => void checkoutCommit(root, first.hash) },
    {
      label: "New Branch from Here…",
      disabled: many,
      run: () => open.prompt(newBranch(root, first.hash, first.hash.slice(0, 8))),
    },
    { label: `Reset ${branch || "HEAD"} to Here…`, disabled: many, run: () => open.reset(first.hash) },
    {
      label: "Rebase Interactively from Here…",
      disabled: many,
      run: () => open.rebase({ from: first.hash, title: `Rewrite ${branch || "HEAD"} from ${first.hash.slice(0, 8)}` }),
    },
    "separator",
    {
      label: many ? "Copy Hashes" : "Copy Hash",
      run: () => void navigator.clipboard.writeText(selected.map((c) => c.hash).join("\n")),
    },
  ];
}
