/**
 * What the parts of Brisa that are no plugin of their own yet offer to plugins: `brisa.plugins.use("github")` and
 * the like. docs/plugins/panels has them. The panels say theirs in their offer.ts.
 */
import { githubStatus } from "../../backend";
import { cleanFolder, readFolder, saveFolder } from "../../find/folder";
import { overview } from "../../git/api";
import { githubRepo } from "../../git/githubRepo";
import { invoke } from "../../invoke";
import { showGit, showHistory } from "../../project";
import { isWorkflow, latestRuns, projectRuns, runWorkflow } from "../../workflows";
import { offerOwn } from "./brisa/app";
import { allFiles } from "./core";
import { shortOf } from "./editor";
import { problem } from "./errors";
import { dockOf, hears, insideOf, plainly } from "./offering";
import { stateOf } from "./state";

offerOwn("project", ({ run: { root } }) => ({
  folder: stateOf(() => readFolder(root) || undefined, hears("brisa:search-folder"), (folder) => saveFolder(root, cleanFolder(folder ?? ""))),
}));

offerOwn("changes", ({ run: { root } }) => ({
  message: stateOf(() => localStorage.getItem(`brisa.commit:${root}`) ?? "", hears("brisa:commit-message"), (text) => {
    localStorage.setItem(`brisa.commit:${root}`, text);
    window.dispatchEvent(new Event("brisa:commit-message"));
  }),
  open: async () => showGit(dockOf(root), "changes"),
}));

offerOwn("log", ({ run: { root } }) => ({
  open: async () => showGit(dockOf(root), "log"),
  history: async (path) => showHistory(dockOf(root), insideOf(root, path)),
}));

offerOwn("github", ({ run: { root }, need }) => ({
  user: async () => (need("github", "read"), (await githubStatus()).login ?? undefined),
  repository: async () => (need("github", "read"), githubRepo((await overview(root))?.origin) || undefined),
  request: async (method, path, body) => {
    need("github", method.toUpperCase() === "GET" ? "read" : "write");
    const text = await plainly(invoke<string>("plugin_github", { method, path, body: body === undefined ? null : JSON.stringify(body) }));
    return (text ? JSON.parse(text) : undefined) as never;
  },
}));

offerOwn("workflows", ({ run: { root } }) => ({
  list: async () => {
    const runs = latestRuns(projectRuns(root));
    const files = (await allFiles(root, false)).map(({ path }) => path).filter((path) => isWorkflow(root, path)).map((path) => shortOf(root, path));
    return files.map((path) => ({ path, state: [...runs].find((run) => run.path === path)?.status }));
  },
  run: async (path) => {
    const full = insideOf(root, path);
    if (!isWorkflow(root, full)) throw problem("not-found", `${path} is no workflow of the project`);
    return runWorkflow(dockOf(root), root, full);
  },
}));
