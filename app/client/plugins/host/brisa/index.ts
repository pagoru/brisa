/** Makes the `brisa` that a plugin gets: everything it can do, in one project. */
import type { Brisa } from "../../api/brisa";
import { asProblem, problem } from "../errors";
import { show, write } from "../log";
import { owned, type Running } from "../registry";
import { createState } from "../state";
import { trustLooked } from "../../../trust/trust";
import { createDialogs, createEvents, createJobs, createPlugins, createProject, createProjects, createTime } from "./app";
import { createEditors, createLanguages, createProblems, createSearch } from "./code";
import { createContext } from "./context";
import { createFiles } from "./files";
import { createGit } from "./git";
import { createNet } from "./net";
import { createSecrets, createSettings, createStorage } from "./own";
import { createProcess, createTasks, createTerminals } from "./run";
import { createClipboard, createCommands, createHooks, createMenus, createPanels, createRail, createSlots, createTheme, createViews, createWindow } from "./window";

/** Calls between the two halves of a plugin. */
export type Halves = {
  /** Asks the Rust half. */
  ask: (name: string, input: unknown) => Promise<unknown>;
  /** What the TypeScript half answers. */
  answers: Map<string, (input: unknown) => unknown>;
};
export const alone = (): Halves => ({
  ask: async (name) => {
    throw problem("not-found", `This plugin has no Rust half to answer “${name}”`);
  },
  answers: new Map(),
});

/** Makes sure that the folder of what a plugin keeps is known before it runs. */
export const dataFolderOf = (installed: string, id: string) => `${installed.replaceAll("\\", "/").replace(/\/[^/]+$/, "")}/plugin-data/${id}`;

export async function createBrisa(run: Running, { dataFolder, version, named, halves, stored = true }: { dataFolder: string; version: string; named: string[]; halves: Halves; stored?: boolean }): Promise<Brisa> {
  if (stored) run.data = dataFolder;
  // Whether programs may run is known before anything asks.
  if (stored) await trustLooked(run.root);
  const context = createContext(run);
  const storage = await createStorage(context, stored);
  const say = (kind: "in" | "out", name: string, value: unknown) => write(run.id, `${name} ${show(value)}`, kind, run.root);
  return {
    id: run.id,
    version: run.version,
    folder: run.folder,
    log: (...values) => write(run.id, values.map(show).join(" "), undefined, run.root),
    state: (first) => createState(first),
    call: async (name, input) => {
      say("out", name, input);
      try {
        const answer = await halves.ask(name, input);
        say("in", name, answer);
        return answer as never;
      } catch (error) {
        throw asProblem(error);
      }
    },
    answer: (name, answer) => {
      halves.answers.set(name, answer as (input: unknown) => unknown);
      return owned(run, () => void halves.answers.delete(name));
    },
    onStop: (stop) => {
      run.stops.push(stop);
      return () => void run.stops.splice(run.stops.indexOf(stop) >>> 0, 1);
    },
    commands: createCommands(context, named),
    menus: createMenus(context),
    dialogs: createDialogs(context),
    jobs: createJobs(context),
    editor: createEditors(context, dataFolder),
    events: createEvents(context),
    time: createTime(context),
    files: createFiles(context, dataFolder),
    git: createGit(context),
    hooks: createHooks(context),
    languages: createLanguages(context),
    net: createNet(context, dataFolder),
    panels: createPanels(context),
    plugins: createPlugins(context, named, version),
    problems: createProblems(context),
    search: createSearch(context),
    project: createProject(context),
    projects: createProjects(context),
    process: createProcess(context),
    terminal: createTerminals(context),
    tasks: createTasks(context),
    settings: createSettings(context),
    slots: createSlots(context),
    storage,
    secrets: createSecrets(context),
    theme: createTheme(context),
    window: createWindow(context),
    rail: createRail(context),
    views: createViews(context),
    clipboard: createClipboard(context),
    permissions: { has: context.has, ask: context.ask },
  };
}
