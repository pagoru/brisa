/**
 * Saved views. Global ones are in `views.json` (this computer only) or `views-synced.json` (the ones that
 * also follow the user between computers, carried by settings sync); project ones in the project's workspace.
 */
import { useEffect, useState } from "react";
import { viewsRead, viewsWrite } from "../backend";
import { choose } from "../dialog";
import { takeSharedViews } from "../settings/store";
import { getSync, syncNow } from "../sync/store";
import { fromMap, readViews, toMap, writeViews } from "../sync/views";
import type { Grid, Layout } from "./layout";

/** A `pinned` view always shows its saved layout, not the way it was left. `synced` is only set on global views. */
export type View = { id: string; name: string; icon: string; grid: Grid; pinned?: boolean; synced?: boolean };

/** What a project keeps: its own views, the one shown, and how each other one was left. */
export type ProjectViews = { own: View[]; current: string; states: Record<string, Layout> };

/** Also sent by a sync run that changed `views-synced.json`. */
export const CHANGED = "brisa:views";

const readLocal = async (): Promise<View[]> => {
  const text = await viewsRead();
  return text ? JSON.parse(text).views : [];
};

const readSynced = async (): Promise<View[]> => fromMap(readViews(await viewsRead(true)) ?? {});

/** The views of all projects, as last read: plugins ask for them. */
let lastRead: View[] = [];
export const globalViews = () => lastRead;

const read = async (): Promise<View[]> => (lastRead = [...(await readLocal()), ...(await readSynced())]);

/** Reads again before writing, so a view saved in another window is not lost. */
export async function changeGlobal(change: (views: View[]) => View[]) {
  const next = change(await read());
  const plain = ({ synced: _, ...rest }: View) => rest;
  const local = next.filter((v) => !v.synced).map(plain);
  const synced = next.filter((v) => v.synced);
  await viewsWrite(JSON.stringify({ version: 1, views: local }, null, 2));
  await viewsWrite(writeViews(toMap(synced)), true);
  window.dispatchEvent(new Event(CHANGED));
  void syncNow();
}

export function useGlobalViews(onError: (e: string) => void) {
  const [views, setViews] = useState<View[]>([]);
  useEffect(() => {
    const load = () => read().then(setViews, (e) => onError(`views.json: ${e}`));
    load();
    window.addEventListener(CHANGED, load);
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener(CHANGED, load);
      window.removeEventListener("focus", load);
    };
  }, []);
  return views;
}

export const withoutMark = ({ synced: _, ...rest }: View): View => rest;

/**
 * Puts `view` in its scope, taking it out of the other one: a global view that `sync`s (by default as it
 * was) also goes to the other computers. A project view hides a global one of the same name in that project.
 */
export async function placeView(project: ProjectViews, view: View, toGlobal: boolean, sync = !!view.synced): Promise<ProjectViews> {
  const drop = (list: View[]) => list.filter((v) => v.id !== view.id);
  const put = (list: View[], next: View) =>
    list.some((v) => v.id === next.id) ? list.map((v) => (v.id === next.id ? next : v)) : [...list, next];
  await changeGlobal(toGlobal ? (list) => put(list, { ...withoutMark(view), synced: sync }) : drop);
  return { ...project, own: toGlobal ? drop(project.own) : put(project.own, withoutMark(view)) };
}

/**
 * Makes a project view global. A global view of the same name makes it ask: keep both (this one is renamed) or
 * replace the global one. `undefined`: the user cancelled.
 */
export async function makeGlobal(project: ProjectViews, view: View, sync: boolean): Promise<ProjectViews | undefined> {
  const clash = (await read()).find((v) => v.name === view.name && v.id !== view.id);
  let next = view;
  if (clash) {
    const answer = await choose(
      `A global view named “${view.name}” already exists. Keep both renames this one to “${view.name} (this project)”. Replace changes the global one in all projects.`,
      { title: "Make view global", kind: "warning" },
      ["Cancel", "Keep both", "Replace global"],
      "Cancel",
    );
    if (answer === "Cancel") return;
    if (answer === "Keep both") next = { ...view, name: `${view.name} (this project)` };
    else await changeGlobal((list) => list.filter((v) => v.id !== clash.id));
  }
  return placeView(project, next, true, sync);
}

/** Deletes a view from wherever it is, with how each project left it. */
export async function removeView(project: ProjectViews, view: View): Promise<ProjectViews> {
  await changeGlobal((list) => list.filter((v) => v.id !== view.id));
  const { [view.id]: _, ...states } = project.states;
  return {
    own: project.own.filter((v) => v.id !== view.id),
    current: project.current === view.id ? "" : project.current,
    states,
  };
}

/** Whether new views start out syncing: the setting, and only where sync is on. */
export const syncNew = (on: boolean) => on && getSync().enabled;

/** Moves views that an earlier Brisa put in settings.json, where they synced, back to this computer. */
export const migrateViews = () =>
  takeSharedViews((found) =>
    changeGlobal((list) => [...list, ...found.filter((view) => !list.some((v) => v.id === view.id))]),
  );

