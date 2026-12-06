/** Push, with a look at what it will do first. */
import { ask, message } from "@tauri-apps/plugin-dialog";
import * as git from "./api";
import { attempt } from "./repo";

const commits = (n: number) => `${n} ${n === 1 ? "commit" : "commits"}`;

export function push(root: string) {
  return attempt(root, "Push failed", async () => {
    const plan = await git.pushPlan(root);
    const target = `${plan.remote}/${plan.branch}`;
    if (!plan.new && !plan.behind && !plan.commits.length) {
      await message(`${target} already has everything.`, { title: "Nothing to push" });
      return;
    }
    const list = plan.commits.slice(0, 10).map((subject) => `• ${subject}`);
    if (plan.commits.length > list.length) list.push(`… and ${plan.commits.length - list.length} more`);

    const sure = plan.behind
      ? await ask(
        `${target} has ${commits(plan.behind)} that your branch does not. Pull first to keep them.\n\n` +
          `Force push replaces them with yours:\n${list.join("\n")}`,
        { title: "Force push?", kind: "warning", okLabel: "Force Push" },
      )
      : await ask(
        [plan.new ? `Create ${target} with ${commits(plan.commits.length)}:` : `Push to ${target}:`, ...list].join("\n"),
        { title: "Push", okLabel: "Push" },
      );
    if (sure) await git.push(root, plan.remote, plan.branch, plan.behind > 0);
  });
}
