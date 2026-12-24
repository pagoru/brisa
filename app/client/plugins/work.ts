/** Working on plugins: the folder of the user's own ones opens as a project, with Plugin Tools beside the code. */
import type { DockviewApi } from "dockview-react";
import { bring, openEditor, showFiles, showPluginTools } from "../project";
import { OPEN_PROJECT } from "../sync/SharedProjects";
import { freshPlugin, idFor, type Start, type Written } from "./fresh";
import { writePlugins } from "./host/core";
import { sourceOf } from "./host/official";
import { agree, hasCopy, itemOf, pluginsFolder, preferInstalled, reload, sourceIn } from "./host/host";
import { onProjects, projectOf } from "./host/projects";
import { byId } from "./list";
import { isOn, turnOn } from "./store";
import { writeTypes } from "./types";

const settingsShut = () => document.querySelector<HTMLElement>(".settings-backdrop:not([hidden]) .close")?.click();

/** The dock of a project, once its window is up. */
function opened(root: string): Promise<DockviewApi> {
  return new Promise((done) => {
    const look = () => {
      const dock = projectOf(root)?.dock;
      if (!dock) return;
      off();
      // After the cards that it had are back.
      requestAnimationFrame(() => setTimeout(() => done(dock)));
    };
    const off = onProjects(look);
    look();
  });
}

/** Opens the plugins folder, with a file of it, and with Plugin Tools at one of the plugins. */
export async function openPlugins(path?: string, tool?: string) {
  settingsShut();
  await writeTypes().catch(console.error);
  const root = pluginsFolder();
  window.dispatchEvent(new CustomEvent(OPEN_PROJECT, { detail: root }));
  const dock = await opened(root);
  if (isOn("project")) showFiles(dock);
  if (path && isOn("editor")) openEditor(dock, `${root}/${path}`);
  if (tool === undefined) return;
  if (!isOn("plugin-tools")) turnOn("plugin-tools");
  const code = dock.activePanel;
  showPluginTools(dock, tool);
  if (path && code) bring(dock, code), code.api.setActive();
}

/** The file to start reading a plugin at. */
export function mainOf(id: string) {
  const it = itemOf(id);
  const main = it?.manifest?.main ?? (it?.manifest?.core && Object.keys(it.files).find((path) => path.endsWith("lib.rs"))) ?? "plugin.json";
  return `${id}/${main}`;
}

const underId = (id: string, files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([path, text]) => [`${id}/${path}`, text]));

/** Writes a new plugin, turns it on and opens it. */
export async function createPlugin(name: string, written: Written, start: Start) {
  const id = idFor(name, (id) => !!byId(id) || !!itemOf(id) || hasCopy(id));
  const { main, files } = freshPlugin(id, name, written, start);
  await writePlugins(underId(id, files), true);
  await reload();
  agree(id);
  await openPlugins(`${id}/${main}`, id);
}

/** Opens the code of a panel of Brisa, which from then on runs from the copy in the plugins folder. */
export async function editOfficial(id: string) {
  const from = sourceIn(id);
  if (!from) return;
  if (!hasCopy(from)) await writePlugins(underId(from, await sourceOf(from)), true);
  await preferInstalled(from, false);
  agree(from);
  await reload();
  await openPlugins(mainOf(from), from);
}

/** Opens the code of a plugin. An installed one is copied to the user's folder first, and runs from there. */
export async function editPlugin(id: string) {
  const it = itemOf(id);
  if (byId(id)) return editOfficial(id);
  if (!it) return;
  if (!it.own) {
    if (!hasCopy(id)) await writePlugins(underId(id, it.files), true);
    await preferInstalled(id, false);
    agree(id);
  }
  await openPlugins(mainOf(id), id);
}
