import { issuesCreate, issuesRead, issuesUpdate } from "./api";
import { CLOSED, parseIssue, parseTemplate, setField, write } from "./parse";
import type { Issue, PluginApis } from "@brisa/api";
import { problem } from "@brisa/parts/plugins/host/errors";
import { dockOf, plainly } from "@brisa/parts/plugins/host/offering";
import { showIssues } from "@brisa/parts/project";

/** What this panel gives to other plugins: `brisa.plugins.use("issues")`. docs/plugins/panels has it. Each calls what the panel itself calls, so it works with the panel closed too. */
export const offerTo = (root: string) => (): PluginApis["issues"] => {
  const all = async () => {
    const found = await plainly(issuesRead(root));
    if (found.state !== "ready") throw problem("not-found", "The repository has no issues branch");
    return found;
  };
  const issueOf = ({ id, fields, body, path }: ReturnType<typeof parseIssue>): Issue => ({
    id, title: fields.summary ?? "", status: fields.status ?? "open", open: !CLOSED.includes(fields.status), fields, body, path,
  });
  return {
    list: async () => (await all()).files.map(parseIssue).map(issueOf),
    create: async ({ title, fields = {}, body = {} }) => {
      const template = parseTemplate((await all()).template);
      const values = Object.fromEntries(template.fields.map(({ name, value, choices }) => [name, choices.length ? choices[0] : value]));
      const { path, key } = await plainly(issuesCreate(root, write(template, { ...values, status: "open", ...fields, summary: title }, body)));
      return /(?:^|\/)(\d+)[^/]*$/.exec(path ?? "")?.[1] ?? key;
    },
    setField: async (id, name, value) => {
      const it = (await all()).files.find((file) => parseIssue(file).id === id);
      if (!it) throw problem("not-found", `There is no issue ${id}`);
      await plainly(issuesUpdate(root, it.path, it.text, setField(it.text, name, value)));
    },
    open: async () => showIssues(dockOf(root)),
  };
};
