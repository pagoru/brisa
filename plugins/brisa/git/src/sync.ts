/** Push, with a look at what it will do first. */
import { ask, message } from "@brisa/parts/dialog";
import * as git from "@brisa/parts/git/api";
import { attempt, operate } from "@brisa/parts/git/repo";
import { through } from "@brisa/parts/plugins/host/hooks";

const commits = (n: number) => `${n} ${n === 1 ? "commit" : "commits"}`;

const REBASE = "Pull (Rebase) and Push";
const MERGE = "Pull (Merge) and Push";
const OTHER = "More…";

/** Git refused because the remote branch has commits this one does not. */
export const rejected = (e: unknown) => /\[rejected\]|non-fast-forward|fetch first|stale info/i.test(String(e));

/** Fetches quietly, so the plan knows what the remote has now. A failure is left for the push to report. */
const refresh = (root: string) => git.fetch(root, true).catch(() => {});

export function push(root: string, retried = false): Promise<boolean> {
  return attempt(root, "Push failed", async () => {
    await refresh(root);
    const plan = await git.pushPlan(root);
    const send = (plan: git.Push, force: boolean) =>
      through(root, "git.push", ({ branch, force }) => git.push(root, plan.remote, branch ?? plan.branch, force ?? false), { branch: plan.branch, force });
    const target = `${plan.remote}/${plan.branch}`;
    if (!plan.new && !plan.behind && !plan.commits.length) {
      await message(`${target} already has everything.`, { title: "Nothing to push" });
      return;
    }
    const list = plan.commits.slice(0, 10).map((subject) => `• ${subject}`);
    if (plan.commits.length > list.length) list.push(`… and ${plan.commits.length - list.length} more`);

    if (plan.behind) {
      const choice = await message(
        `${target} has ${commits(plan.behind)} that your branch does not.\n\nPull them in first, then push:\n${list.join("\n")}`,
        { title: "Push rejected", kind: "warning", buttons: { yes: REBASE, no: MERGE, cancel: OTHER } },
      );
      if (choice === REBASE || choice === MERGE) {
        const pulled = await operate(root, "Pull", () => git.pull(root, choice === REBASE));
        if (pulled) await push(root, retried);
        return;
      }
      if (choice !== OTHER) return;
      const force = await ask(
        `Force push replaces the ${commits(plan.behind)} on ${target} with yours. Anything only there is lost.\n\n` +
          list.join("\n"),
        { title: "Force push?", kind: "warning", okLabel: "Force Push" },
      );
      if (force) await send(plan, true);
      return;
    }

    const sure = await ask(
      [plan.new ? `Create ${target} with ${commits(plan.commits.length)}:` : `Push to ${target}:`, ...list].join("\n"),
      { title: "Push", okLabel: "Push" },
    );
    if (!sure) return;
    try {
      await send(plan, false);
    } catch (e) {
      // The remote moved after the look above. Look again, once, and offer pulling.
      if (!rejected(e) || retried) throw e;
      await push(root, true);
    }
  });
}
