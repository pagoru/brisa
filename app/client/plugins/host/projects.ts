/** What the plugins of a project reach of its window: each open project tells it here. */
import type { DockviewApi } from "dockview-react";
import type { Project } from "../../project";
import type { ActionId } from "../../keymap";
import type { ProjectViews } from "../../views/store";
import { tell } from "./registry";
import { createState } from "./state";

export type Open = {
  root: string;
  dock: DockviewApi;
  project: Project;
  shown: ReturnType<typeof createState<boolean>>;
  /** The file in front, or empty. */
  file: () => string;
  /** Does one of the actions of cards. False when it is one of the editor. */
  act: (action: ActionId) => boolean;
  /** Search Everywhere, at a tab and with some text. */
  search: (tab?: string, text?: string) => void;
  views: () => ProjectViews;
  setViews: (views: ProjectViews) => void;
};

const open = new Map<string, Open>();
const listeners = new Set<() => void>();

export const projectOf = (root: string) => open.get(root);
export const openRoots = () => [...open.keys()];
/** The project in front. */
export const frontRoot = () => [...open.values()].find((it) => it.shown.get())?.root;

export function onProjects(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function addProject(it: Omit<Open, "shown">, shown: boolean) {
  const mine = { ...it, shown: createState(shown) };
  open.set(it.root, mine);
  listeners.forEach((listener) => listener());
  return () => {
    if (open.get(it.root) !== mine) return;
    open.delete(it.root);
    listeners.forEach((listener) => listener());
  };
}

export function showProject(root: string, shown: boolean) {
  open.get(root)?.shown.set(shown);
  tell();
}
