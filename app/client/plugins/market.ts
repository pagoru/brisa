/**
 * The plugins of the official repository: what there is, installing them, and their new versions. The list
 * comes from a release of pagoru/brisa that its workflow fills. See docs/plugins/publish.md.
 */
import { useSyncExternalStore } from "react";
import { openOutside } from "../backend";
import { ask, message } from "../dialog";
import { setting } from "../settings/store";
import { invoke } from "../invoke";
import { installWith } from "./host/brisa/app";
import { agree, getItems, harmfulFrom, itemOf, nameOf, reload, switched } from "./host/host";
import { agreesTo, type Manifest } from "./host/manifest";
import { byId } from "./list";
import { isNewer, newIn, readIndex, type Entry } from "./listed";
import { isOn, turnOn } from "./store";

export type { Entry };
export type Market = {
  entries: Entry[];
  /** With a new version, by id: the version, or nothing when it comes from an address. */
  updates: Record<string, string>;
  busy: ReadonlySet<string>;
  looking: boolean;
  error?: string;
};

let now: Market = { entries: [], updates: {}, busy: new Set(), looking: false };
const listeners = new Set<() => void>();
const set = (next: Partial<Market>) => {
  now = { ...now, ...next };
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useMarket = () => useSyncExternalStore(subscribe, () => now);
export const entryOf = (id: string) => now.entries.find((it) => it.id === id);

/** Looks at what there is. Brisa keeps the answer for a day, unless `fresh`. */
export async function look(fresh = false) {
  if (now.looking) return;
  set({ looking: true, error: undefined });
  try {
    const text = await invoke<string | null>("plugins_index", { fresh });
    const { entries, harmful } = readIndex(text ?? "{}");
    harmfulFrom(harmful);
    set({ entries });
  } catch (error) {
    set({ error: String(error) });
  }
  await findUpdates();
  set({ looking: false });
}

async function findUpdates() {
  const updates: Record<string, string> = {};
  await Promise.all(getItems().map(async ({ id, own, from, manifest }) => {
    if (own || !from) return;
    if (from.address) {
      const commit = await invoke<string>("plugin_newest", { address: from.address }).catch(() => "");
      if (commit && commit !== from.commit) updates[id] = "";
      return;
    }
    const entry = entryOf(id);
    if (entry && (!manifest || isNewer(entry.manifest.version, manifest.version))) updates[id] = entry.manifest.version;
  }));
  set({ updates });
}

async function working(id: string, work: () => Promise<void>) {
  if (now.busy.has(id)) return;
  set({ busy: new Set([...now.busy, id]) });
  try {
    await work();
    await reload();
  } finally {
    const { [id]: _, ...updates } = now.updates;
    set({ busy: new Set([...now.busy].filter((it) => it !== id)), updates: itemOf(id) ? updates : now.updates });
  }
}
const fetchIt = ({ id, file, sha256 }: Entry) => working(id, () => invoke("plugin_install", { name: id, file, sha256 }));

/** What people read before they say yes. */
export function agreement(manifest: Manifest) {
  const list = (title: string, lines: string[]) => (lines.length ? [`${title}\n${lines.map((line) => `• ${line}`).join("\n")}`] : []);
  const may = agreesTo(manifest);
  return [
    ...(may.length ? list("It may:", may) : ["It asks for nothing outside its panels."]),
    ...list("It changes:", Object.entries(manifest.changes).map(([id, what]) => `${byId(id)?.name ?? id}: ${what}`)),
    ...(manifest.main ? ["Its TypeScript runs inside the window, so only turn on what you trust."] : []),
  ];
}

/** Gets the ones that a plugin needs and are not there, and turns on Brisa's own. */
async function needs(manifest: Manifest) {
  for (const id of Object.keys(manifest.requires)) {
    if (byId(id)) isOn(id) || turnOn(id);
    else if (!itemOf(id)) await install(id);
  }
}

/** Asks, and then installs a plugin and turns it on. */
export async function install(id: string): Promise<boolean> {
  if (byId(id)) return isOn(id) || (turnOn(id), isOn(id));
  if (itemOf(id)) return true;
  if (!now.entries.length) await look();
  const entry = entryOf(id);
  if (!entry) throw new Error(`There is no plugin called ${id}`);
  const { manifest, by } = entry;
  if (!(await ask([`${manifest.about}. By ${by}.`, ...agreement(manifest)].join("\n\n"), { title: `Install ${manifest.name}?`, okLabel: "Install" }))) return false;
  await fetchIt(entry);
  agree(id);
  await needs(manifest);
  return true;
}
installWith(install);

/** Installs what is at a Git address. It asks for what it wants once it is there, as nothing knows it before. */
export async function installFrom(address: string): Promise<string | undefined> {
  const said = "Nobody has looked at it for Brisa, as someone does with the plugins of the list. Only add what you trust.";
  if (!(await ask(`${said}\n\n${address}`, { title: "Add a plugin from this address?", okLabel: "Add" }))) return;
  const id = await invoke<string>("plugin_install_from", { address });
  await reload();
  const it = itemOf(id);
  if (!it?.manifest) return id;
  if (await ask(agreement(it.manifest).join("\n\n"), { title: `Turn on ${nameOf(it)}?`, okLabel: "Turn On" })) {
    agree(id);
    await needs(it.manifest);
  }
  return id;
}

/** Gets the new version. `alone` leaves those that would ask something. */
export async function updateIt(id: string, alone = false) {
  const it = itemOf(id), entry = entryOf(id);
  if (!it || now.updates[id] === undefined) return;
  if (it.from?.address) {
    // Nobody can say what is in it before it is here, so it waits for the user.
    if (alone) return;
    const { address } = it.from;
    return working(id, () => invoke("plugin_install_from", { address }));
  }
  if (!entry) return;
  const more = newIn(it.manifest, entry.manifest);
  if (more.length) {
    if (alone) return;
    if (!(await ask(agreement(entry.manifest).join("\n\n"), { title: `${nameOf(it)} ${entry.manifest.version} asks for more`, okLabel: "Update" }))) return;
  }
  const on = switched(it);
  await fetchIt(entry);
  if (more.length && on) agree(id);
}

export const failed = (title: string) => (error: unknown) => void message(error instanceof Error ? error.message : String(error), { title, kind: "error" });

/** At the start: what is harmful goes off, and new versions are found, or come by themselves. */
export async function startMarket() {
  const some = () => getItems().some((it) => !it.own);
  if (!some()) return;
  await look();
  if (!setting("plugins.autoUpdate")) return;
  for (const id of Object.keys(now.updates)) await updateIt(id, true).catch(console.error);
}

/** Sends one of the user's own to the official repository, as a pull request. */
export async function publish(id: string) {
  const it = itemOf(id);
  if (!it?.own) return;
  const { manifest, files, problems, error } = it;
  if (!manifest || error) throw new Error([...problems, error].filter(Boolean).join("\n"));
  const { name, version } = manifest, there = entryOf(id);
  const wrong = [
    ...(files["README.md"] ? [] : ["Write a README.md that says what it does"]),
    ...(files["CHANGELOG.md"]?.includes(`## ${version}`) ? [] : [`Write a CHANGELOG.md with “## ${version}” and what is new in it`]),
    ...(there && !isNewer(version, there.manifest.version) ? [`Version ${there.manifest.version} is published already: give it a higher one`] : []),
  ];
  if (wrong.length) throw new Error(wrong.join("\n"));
  const said = `Opens a pull request with its folder on github.com/pagoru/brisa, from a fork in your account. Everyone can see it.\n\nWhat is built, and files that begin with a dot, stay here.`;
  if (!(await ask(said, { title: `Publish ${name} ${version}?`, okLabel: "Publish" }))) return;
  const about = `${manifest.about}.\n\n${agreement(manifest).filter((it) => !it.startsWith("Its TypeScript")).join("\n\n")}`;
  const { url } = await invoke<{ url: string }>("plugin_publish", { name: id, title: `${there ? "Update" : "Add"} the plugin ${name} ${version}`, about });
  await openOutside(url);
}
