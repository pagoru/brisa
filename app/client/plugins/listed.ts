/** Reading the list of plugins that the official repository has. No UI and no disk here. */
import { agreesTo, readManifest, type Manifest } from "./host/manifest";
import { ofSettings } from "../settings/schema";
import { byId } from "./list";

export type Entry = {
  id: string;
  manifest: Manifest;
  file: string;
  sha256: string;
  size: number;
  /** The GitHub name of who wrote it. */
  by: string;
  /** What is new in this version. */
  changes?: string;
};

/** The entries of `index.json` that this Brisa can run, and the ids of those that turned out to be harmful, with why. */
export function readIndex(text: string): { entries: Entry[]; harmful: Record<string, string> } {
  const { plugins = [], harmful = {} } = JSON.parse(text) as { plugins?: any[]; harmful?: Record<string, string> };
  const entries = plugins.flatMap(({ manifest: raw, file, sha256, size, by, changes }): Entry[] => {
    const { manifest } = readManifest(JSON.stringify(raw), raw?.id);
    if (!manifest || byId(manifest.id) || ofSettings(manifest.id) || Object.hasOwn(harmful, manifest.id)) return [];
    return [{ id: manifest.id, manifest, file, sha256, size, by, changes }];
  });
  return { entries: entries.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name)), harmful };
}

/** Whether version `a` is after `b`. */
export function isNewer(a: string, b: string) {
  const [left, right] = [a, b].map((it) => it.split(".").map(Number));
  const at = left.findIndex((part, i) => part !== right[i]);
  return at >= 0 && left[at] > right[at];
}

/** What a new version asks for, or changes, that the one of now does not. */
export function newIn(old: Manifest | undefined, next: Manifest): string[] {
  const all = (it: Manifest) => [...agreesTo(it), ...Object.keys(it.changes), ...Object.keys(it.requires).map((id) => `Needs ${id}`)];
  const before = old ? all(old) : [];
  return all(next).filter((it) => !before.includes(it));
}
