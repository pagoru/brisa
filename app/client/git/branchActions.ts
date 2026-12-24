/** What can be done with a branch. Anything destructive asks first. */
import { ask, message } from "../dialog";
import * as git from "./api";
import type { MenuItem, Question } from "./popups";
import type { RebaseTarget } from "./RebaseDialog";
import { attempt, operate } from "./repo";
import { through } from "../plugins/host/hooks";

type Branch = Pick<git.Ref, "remote" | "name">;

/** When uncommitted work is in the way, offers to stash it or to throw it away. */
export async function checkout(root: string, branch: Branch, mode: git.CheckoutMode = "keep") {
  let note: string | null = null;
  let blocked = "";
  await attempt(root, `Could not switch to ${branch.name}`, async () => {
    try {
      await through(root, "git.checkout", async () => void (note = await git.checkout(root, branch.remote, branch.name, mode)), branch.name);
    } catch (e) {
      if (mode !== "keep" || !String(e).includes("would be overwritten")) throw e;
      blocked = String(e);
    }
  });
  if (blocked) await checkoutOptions(root, branch, blocked);
  if (note) await message(note, { title: "Checkout", kind: "warning" });
}

/** `why` is git's refusal, when there was one. */
export async function checkoutOptions(root: string, branch: Branch, why = "") {
  const untracked = why.includes("untracked");
  const stash = "Stash and Checkout";
  const lose = untracked ? "Force Checkout" : "Discard Changes";
  const explain = untracked
    ? `${stash} sets your changes aside; ⋯ in the Git card brings them back. ${lose} overwrites those files and cannot be undone.`
    : `${stash} sets your changes aside; ⋯ in the Git card brings them back. ${lose} loses your edits to tracked files and cannot be undone.`;
  const picked = await message([why, explain].filter(Boolean).join("\n\n"), {
    title: `Checkout ${branch.name}`,
    kind: "warning",
    buttons: { yes: stash, no: lose, cancel: "Cancel" },
  });
  if (picked === stash) await checkout(root, branch, "stash");
  else if (picked === lose) await checkout(root, branch, untracked ? "force" : "discard");
}

async function destructive(root: string, branch: Branch, mode: "discard" | "force") {
  const sure = await ask(
    mode === "force"
      ? `Switch to ${branch.name}, losing your uncommitted edits and overwriting any new file that is in the way? This cannot be undone.`
      : `Switch to ${branch.name} and lose your uncommitted edits to tracked files? New files stay. This cannot be undone.`,
    { title: "Checkout", kind: "warning", okLabel: mode === "force" ? "Force Checkout" : "Discard and Checkout" },
  );
  if (sure) await checkout(root, branch, mode);
}

/** `start` is a full ref or a commit hash; `from` is how it reads. */
export function newBranch(root: string, start: string, from: string): Question {
  return {
    title: `New branch from ${from}`,
    option: "Checkout",
    ok: "Create",
    run: (name, checkout) =>
      void attempt(root, `Could not create ${name}`, () => git.createBranch(root, name, start, checkout)),
  };
}

async function remove(root: string, branch: git.Ref) {
  const { name, remote } = branch;
  if (remote) {
    const sure = await ask(`Delete ${name} on ${remote}? This removes it for everyone who uses ${remote}.`, {
      title: "Delete remote branch",
      kind: "warning",
      okLabel: "Delete",
    });
    if (sure) await attempt(root, `Could not delete ${remote}/${name}`, () => git.deleteRemoteBranch(root, remote, name));
    return;
  }
  await attempt(root, `Could not delete ${name}`, async () => {
    const lost = await git.uniqueCommits(root, name);
    const warning = lost
      ? `${name} has ${lost} ${lost === 1 ? "commit" : "commits"} that no other branch or tag has. Delete anyway?`
      : `Delete ${name}? Its commits are also in another branch or tag.`;
    const sure = await ask(warning, { title: "Delete branch", kind: "warning", okLabel: "Delete" });
    if (sure) await git.deleteBranch(root, name, lost > 0);
  });
}

async function merge(root: string, branch: git.Ref, shown: string, current: string) {
  const sure = await ask(`Merge ${shown} into ${current || "HEAD"}?`, { title: "Merge", okLabel: "Merge" });
  if (sure) await operate(root, "Merge", () => git.merge(root, branch.full));
}

export function branchMenu(
  root: string,
  branch: git.Ref,
  current: string,
  prompt: (q: Question) => void,
  rebase: (target: RebaseTarget) => void,
): MenuItem[] {
  const shown = branch.remote ? `${branch.remote}/${branch.name}` : branch.name;
  const elsewhere = branch.worktree !== null;
  return [
    { label: "Checkout", disabled: branch.current || elsewhere, run: () => void checkout(root, branch) },
    {
      label: "Stash and Checkout",
      disabled: branch.current || elsewhere,
      run: () => void checkout(root, branch, "stash"),
    },
    {
      label: "Discard Changes and Checkout…",
      disabled: branch.current || elsewhere,
      run: () => void destructive(root, branch, "discard"),
    },
    {
      label: "Force Checkout…",
      disabled: branch.current || elsewhere,
      run: () => void destructive(root, branch, "force"),
    },
    { label: `New Branch from ${shown}…`, run: () => prompt(newBranch(root, branch.full, shown)) },
    "separator",
    {
      label: `Merge into ${current || "HEAD"}…`,
      disabled: branch.current,
      run: () => void merge(root, branch, shown, current),
    },
    {
      label: `Rebase ${current || "HEAD"} onto ${shown}…`,
      disabled: branch.current,
      run: () => rebase({ onto: branch.full, title: `Rebase ${current || "HEAD"} onto ${shown}` }),
    },
    "separator",
    ...(branch.remote ? [] : [{
      label: "Update",
      disabled: branch.current || elsewhere || !/behind/.test(branch.track) || /ahead/.test(branch.track),
      run: () => void updateBranches(root, branch.name),
    }]),
    ...(branch.remote ? [] : [{
      label: "Rename…",
      run: () =>
        prompt({
          title: `Rename ${branch.name}`,
          initial: branch.name,
          ok: "Rename",
          run: (to) =>
            void attempt(root, `Could not rename ${branch.name}`, () => git.renameBranch(root, branch.name, to)),
        }),
    }]),
    {
      label: branch.remote ? `Delete on ${branch.remote}…` : "Delete…",
      disabled: branch.current || elsewhere || (!branch.remote && branch.name === current),
      run: () => void remove(root, branch),
    },
  ];
}

/** Fetches, then fast-forwards the local branches that are only behind. Says what it did. */
export async function updateBranches(root: string, only?: string) {
  await attempt(root, "Update failed", async () => {
    await git.fetch(root, true);
    const done = await git.updateBranches(root, only);
    await message(
      done.length ? `Updated ${done.join(", ")}.` : "Nothing to update: no other branch is only behind its upstream.",
      { title: "Update branches" },
    );
  });
}
