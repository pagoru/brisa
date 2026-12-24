/** Which plugins are on, and turning them on and off. The choice is in the settings, so sync carries it. */
import { useSyncExternalStore } from "react";
import { ask, message } from "../dialog";
import { getSettings, onSettings, setting, update } from "../settings/store";
import { defaults } from "../settings/schema";
import { byId, cardsWithout, choose, goesWith, listed, offNames, plugins, pluginOn, removedFrom, toTurnOn, usersOf } from "./list";

export const isOn = (id: string) => pluginOn(id, getSettings().values);
/** `isOn`, for a component: it draws again when that changes. */
export const useOn = (id: string) => useSyncExternalStore(onSettings, () => isOn(id));
/** The kinds of cards that are off. */
export const cardsOff = () => cardsWithout(getSettings().values);
/** Whether there is a panel to open. */
export const anyPanel = () => plugins.some((it) => it.cards && isOn(it.id));

/** Calls `listener` when a plugin goes on or off, with whether it is on. Returns what stops it. */
export function onPlugin(id: string, listener: (on: boolean) => void) {
  let last = isOn(id);
  return onSettings(() => {
    const now = isOn(id);
    if (now === last) return;
    last = now;
    listener(now);
  });
}

function names(key: "plugins.off" | "plugins.removed", ids: string[], there: boolean) {
  const all = offNames(setting(key));
  ids.forEach((id) => (there ? all.add(id) : all.delete(id)));
  const text = [...all].join(" ");
  if (text !== setting(key)) update(key, text || undefined);
}

function flip(ids: string[], on: boolean) {
  const off = offNames(setting("plugins.off"));
  for (const it of ids.map((id) => byId(id)!)) {
    if (it.setting) update(it.setting, on);
    else if (on) off.delete(it.id);
    else off.add(it.id);
  }
  const text = [...off].join(" ");
  if (text !== setting("plugins.off")) update("plugins.off", text || undefined);
  if (on) names("plugins.removed", ids, false);
}

/** Turns on a plugin and what it needs. */
export const turnOn = (id: string) => flip(toTurnOn(id, getSettings().values), true);

/** The names of those that others wrote and need a plugin. host.ts knows them. */
let others: (id: string) => string[] = () => [];
export const othersFrom = (read: typeof others) => void (others = read);

/** Turns off a plugin. Those that need it go with it, which is asked first, and come back with it. */
export async function turnOff(id: string) {
  const it = byId(id)!;
  const gone = usersOf(id, getSettings().values);
  const users = [...gone.map((it) => it.name), ...[id, ...gone.map((it) => it.id)].flatMap(others)];
  const said = [users.length ? `${listed([...new Set(users)])} ${users.length > 1 ? "need" : "needs"} it, and will be off too.` : "", it.stops ?? ""].filter(Boolean).join("\n\n");
  if (said && !(await ask(said, { title: `Turn off ${it.name}?`, okLabel: "Turn Off" }))) return;
  flip([id], false);
  // Who turned it off knows it.
  noOffer(id);
}

export const isRemoved = (id: string) => removedFrom(byId(id)!, getSettings().values);

/** Takes a plugin of Brisa out of what is installed, with those that need it. `turnOn` brings it back. */
export async function uninstall(id: string): Promise<boolean> {
  const it = byId(id)!;
  const gone = goesWith(id).filter((it) => !isRemoved(it.id));
  const waiting = [...new Set([id, ...gone.map((it) => it.id)].flatMap(others))];
  const said = [
    gone.length ? `${listed(gone.map((it) => it.name))} ${gone.length > 1 ? "need" : "needs"} it, and will be uninstalled too.` : "",
    waiting.length ? `${listed(waiting)} ${waiting.length > 1 ? "need" : "needs"} it, and will be off.` : "",
    it.stops ?? "",
    "Its settings stay. Browse has it if you want it back.",
  ].filter(Boolean).join("\n\n");
  if (!(await ask(said, { title: `Uninstall ${it.name}?`, okLabel: "Uninstall" }))) return false;
  const ids = [id, ...gone.map((it) => it.id)];
  names("plugins.removed", ids, true);
  flip(ids, false);
  ids.forEach(noOffer);
  return true;
}

const NO_OFFERS = "brisa.noOffers";
const refused = () => offNames(localStorage.getItem(NO_OFFERS) ?? "");
/** Whether a plugin may still be offered over files. */
export const offered = (id: string) => !refused().has(id);
/** Never offers it again. */
export const noOffer = (id: string) => localStorage.setItem(NO_OFFERS, [...refused().add(id)].join(" "));

/** Remembers that the first screen was answered with `set`. */
export const answer = (set: string) => void (set !== setting("plugins.chosen") && update("plugins.chosen", set));

/** Turns on exactly these, and remembers that the first screen was answered with `set`. */
export function apply(ids: string[], set: string) {
  const { off, switches } = choose(ids, getSettings().values);
  for (const [key, on] of switches) update(key, on === defaults[key] ? undefined : on);
  if (off !== setting("plugins.off")) update("plugins.off", off || undefined);
  names("plugins.removed", ids, false);
  answer(set);
}

const CHOOSE = "brisa:choose-plugins";
/** Shows the first screen again, to change what was picked. */
export const chooseAgain = () => void window.dispatchEvent(new Event(CHOOSE));
export function onChoose(listener: () => void) {
  window.addEventListener(CHOOSE, listener);
  return () => window.removeEventListener(CHOOSE, listener);
}

/**
 * Whether a plugin is on, for what opens its panel. When it is off, asks to turn it on, and runs `then` after.
 */
export function allowed(id: string, then: () => void) {
  if (isOn(id)) return true;
  const { name } = byId(id)!;
  void ask(`${name} is turned off. Turn it on?`, { title: name, okLabel: "Turn On" }).then((yes) => {
    if (!yes) return;
    turnOn(id);
    if (isOn(id)) then();
    // The file is broken, or brisa.json has the last word.
    else void message("The settings could not be changed. See Settings for why.", { title: name, kind: "error" });
  });
  return false;
}
