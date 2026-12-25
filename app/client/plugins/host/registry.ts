/**
 * What the running plugins added to the window, for the parts of Brisa that draw it. Everything is owned by
 * the plugin that added it, in one project, and goes when it stops.
 */
import { useSyncExternalStore, type ReactNode } from "react";
import type { Brisa, Command, HookPoints, Language, Mark, MenuItem, OpenFile, Off, Panel, PanelChange, Problem, Provider, RowChange, RowInfo, Setting, SlotProps, State } from "../api/brisa";
import type { Source } from "./compile";
import type { PermissionMap } from "./manifest";

/** One plugin in one project. */
export type Running = {
  readonly id: string;
  readonly root: string;
  readonly version: string;
  readonly folder: string;
  /** Where its files are that `data:/` names. */
  data?: string;
  readonly permissions: PermissionMap;
  /** What plugin.json says that it hooks. */
  readonly changes: string[] | "any";
  /** Another one for each start, for components that must begin again. */
  readonly turn: number;
  /** False while it starts, and once another version took its place: nothing it added shows. */
  live: boolean;
  /** Take back what it added. */
  readonly offs: Set<Off>;
  readonly stops: (() => unknown)[];
  /** Its code in the window, for the lines of errors. */
  url: string;
  sources: Source[];
  brisa: Brisa;
};

let version = 0;
let waiting = false;
const listeners = new Set<() => void>();
/** Says that something was added or taken back, once for all of a turn. */
export function tell() {
  if (waiting) return;
  waiting = true;
  queueMicrotask(() => {
    waiting = false;
    version++;
    [...listeners].forEach((listener) => listener());
  });
}
export function onRegistry(listener: () => void): Off {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
/** Draws again when a plugin adds or takes back something. */
export const useRegistry = () => useSyncExternalStore(onRegistry, () => version);

/** The place of each plugin, which stays when it starts again. */
const places = new Map<string, number>();
const placeOf = (id: string) => {
  if (!places.has(id)) places.set(id, places.size);
  return places.get(id)!;
};

export type Entry<T> = { owner: Running; it: T; key: number };
let keys = 0;

function createList<T>() {
  let entries: Entry<T>[] = [];
  const add = (owner: Running, it: T): Off => {
    const entry = { owner, it, key: ++keys };
    entries = [...entries, entry].sort((a, b) => placeOf(a.owner.id) - placeOf(b.owner.id) || a.key - b.key);
    const off = () => {
      if (!owner.offs.delete(off)) return;
      entries = entries.filter((other) => other !== entry);
      if (owner.live) tell();
    };
    owner.offs.add(off);
    if (owner.live) tell();
    return off;
  };
  /** Those of a project, in the order the plugins came. */
  const inside = (root: string) => entries.filter(({ owner }) => owner.live && owner.root === root);
  const all = () => entries.filter(({ owner }) => owner.live);
  return { add, in: inside, all, any: () => entries.length > 0 };
}

export type Slot = { slot: string; render: (props: SlotProps) => ReactNode; order: number };
export type Menu = { place: string; items: (target: string) => MenuItem[] };
export type Hook = { name: keyof HookPoints; at: "before" | "after" | "around"; run: (...input: never[]) => unknown };
export type RailButton = { id: string; title: string; icon: string; run: () => void; end?: boolean };
export type SettingsPanel = { page?: string; render: React.ComponentType };

export const panels = createList<Panel>();
/** The panels of Brisa, by the kind of card that each one draws. */
export const cards = createList<Panel>();
export const changes = createList<{ panel: string; change: PanelChange }>();
export const commands = createList<Command>();
export const menus = createList<Menu>();
export const slots = createList<Slot>();
export const definedSlots = createList<{ slot: string; about: string }>();
export const marks = createList<(file: OpenFile) => Mark[]>();
export const extensions = createList<{ make: (file: OpenFile, where: { old: boolean }) => unknown; old: boolean }>();
export const hooks = createList<Hook>();
export const railButtons = createList<RailButton>();
export const hiddenRail = createList<string>();
export const settingsPanels = createList<SettingsPanel>();
export const offers = createList<object>();

/** Makes sure that what a plugin did outside the lists is taken back too. */
export function owned(owner: Running, off: Off): Off {
  const once = () => void (owner.offs.delete(once) && off());
  owner.offs.add(once);
  return once;
}

/** How plugins change a row of a panel: what each says, the last one winning. */
export function rowChange(root: string, panel: string, row: RowInfo): RowChange | undefined {
  if (!changes.any()) return;
  let all: RowChange | undefined;
  for (const { owner, it } of changes.in(root)) {
    if (it.panel !== panel || !it.change.row) continue;
    const change = guarded(owner, () => it.change.row!(row));
    if (change) all = { ...all, ...change };
  }
  return all;
}

let report: (owner: Running, error: unknown) => void = (_, error) => console.error(error);
/** Where the errors of plugins go: their log. */
export const reportTo = (to: typeof report) => void (report = to);
export const reportError = (owner: Running, error: unknown) => report(owner, error);

/** Runs a part of a plugin that Brisa needs an answer from now. It must not break the window. */
export function guarded<T>(owner: Running, run: () => T): T | undefined {
  try {
    return run();
  } catch (error) {
    report(owner, error);
  }
}

/** Files that open in a panel of a plugin instead of the editor. */
export const openers = createList<{ pattern: string; panel: string }>();
export const taskSources = createList<Parameters<Brisa["tasks"]["provide"]>[0]>();
export const terminalLinks = createList<{ pattern: RegExp; open: (match: RegExpMatchArray) => void }>();

export type Theme = Parameters<Brisa["theme"]["add"]>[0];
export const themes = createList<Theme>();
export const schemes = createList<{ id: string; scheme: Record<string, unknown> }>();
export const fileIcons = createList<{ pattern: string; icon: string }>();
export const styles = createList<string>();
let questions = 0;
/** While people are asked whether a plugin may do something, no plugin decides how that looks. */
export const plain = () => questions > 0;
export async function plainly<T>(ask: () => Promise<T>): Promise<T> {
  questions++;
  tell();
  try {
    return await ask();
  } finally {
    questions--;
    tell();
  }
}
export const headerParts = createList<Record<string, boolean | undefined>>();
export const headers = createList<React.ComponentType>();
export const rails = createList<React.ComponentType>();
export const titles = createList<string>();
export const searchTabs = createList<Parameters<Brisa["search"]["add"]>[0]>();
export const checks = createList<{ languages: string[]; check: (file: OpenFile, signal: AbortSignal) => Promise<Problem[]> | Problem[] }>();
export const languages = createList<Language>();
export const formatters = createList<{ languages: string[]; format: (text: string, path: string) => Promise<string> }>();
export const providers = createList<{ languages: string[]; provider: Provider }>();
export type OwnSettings = { settings: Record<string, Setting>; states: Record<string, State<unknown>> };
export const settingsPages = createList<OwnSettings>();

/** Counts on the buttons and tabs of panels, by project and panel. */
const badges = new Map<string, number | "dot">();
export const badgeOf = (root: string, panel: string) => badges.get(`${root}\n${panel}`);
export function setBadge(owner: Running, panel: string, badge?: number | "dot") {
  const key = `${owner.root}\n${panel}`;
  if (badges.get(key) === badge) return;
  if (badge === undefined) badges.delete(key);
  else {
    if (!badges.has(key)) owned(owner, () => (badges.delete(key), tell()));
    badges.set(key, badge);
  }
  tell();
}

/** The keys that a person gave to the commands of plugins, in place of theirs. */
let chosen: (id: string) => string[] | undefined = () => undefined;
export const keysFrom = (read: typeof chosen) => void (chosen = read);
export const keysFor = (_: Running, it: Command): string[] => chosen(it.id) ?? (it.keys ? [it.keys] : []);
