/** Working on plugins: the folder of the user's own ones opens as a project, with Plugin Tools beside the code. */
import type { DockviewApi } from "dockview-react";
import { bring, openEditor, showFiles, showPluginTools } from "../project";
import { OPEN_PROJECT } from "../sync/SharedProjects";
import { freshPlugin, idFor, type Start, type Written } from "./fresh";
import { writePlugins } from "./host/core";
import { fillFolder, underId } from "./folder";
import { message } from "../dialog";
import { agree, anyItem, folderFiles, hasCopy, isPreferred, itemOf, pluginsFolder, preferInstalled, reload, sourceIn } from "./host/host";
import { onProjects, projectOf } from "./host/projects";
import { byId } from "./list";
import { isOn, turnOn } from "./store";
import { writeTypes } from "./types";

const failed = (title: string) => (error: unknown) => void message(String(error), { title, kind: "error" });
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

/** Opens the plugins folder, which shows all the plugins that are installed, with a file of it, and with Plugin Tools at one of the plugins. */
export async function openPlugins(path?: string, tool?: string) {
  settingsShut();
  await Promise.all([writeTypes(), fillFolder()].map((work) => work.catch(failed("Open the Plugins Folder"))));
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
  const it = anyItem(id);
  const main = it?.manifest?.main ?? (it?.manifest?.core && Object.keys(it.files).find((path) => path.endsWith("lib.rs"))) ?? "plugin.json";
  return `${id}/${main}`;
}

/** Writes a new plugin, turns it on and opens it. */
export async function createPlugin(name: string, written: Written, start: Start) {
  const id = idFor(name, (id) => !!byId(id) || !!itemOf(id) || !!folderFiles(id));
  const { main, files } = freshPlugin(id, name, written, start);
  await writePlugins(underId(id, files), true);
  await reload();
  agree(id);
  await openPlugins(`${id}/${main}`, id);
}

/** Opens the code of a plugin. One that was changed before runs from the folder again; others do at their first change. */
export async function editPlugin(id: string) {
  const from = byId(id) ? sourceIn(id) : id;
  if (!from) return;
  if (isPreferred(from) && hasCopy(from)) await preferInstalled(from, false);
  await openPlugins(mainOf(from), from);
}
