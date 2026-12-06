/** What can be done with a branch. Anything destructive asks first. */
import { ask } from "@tauri-apps/plugin-dialog";
import { gitSwitch } from "../backend";
import * as git from "./api";
import type { MenuItem, Question } from "./popups";
import { attempt } from "./repo";

export function checkout(root: string, branch: git.Ref) {
  return attempt(root, `Could not switch to ${branch.name}`, () =>
    branch.remote ? git.track(root, branch.remote, branch.name) : gitSwitch(root, branch.name));
}

/** `start` is a full ref or a commit hash; `from` is how it reads. */
export function newBranch(root: string, start: string, from: string): Question {
  return {
    title: `New branch from ${from}`,
    option: "Check out",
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

export function branchMenu(root: string, branch: git.Ref, current: string, prompt: (q: Question) => void): MenuItem[] {
  const shown = branch.remote ? `${branch.remote}/${branch.name}` : branch.name;
  const elsewhere = branch.worktree !== null;
  return [
    { label: "Check Out", disabled: branch.current || elsewhere, run: () => void checkout(root, branch) },
    { label: `New Branch from ${shown}…`, run: () => prompt(newBranch(root, branch.full, shown)) },
    "separator",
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
