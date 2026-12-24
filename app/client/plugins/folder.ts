/** Puts the code of every installed plugin into the plugins folder, so that opening it shows them all. */
import { removePlugin, writePlugins } from "./host/core";
import { folderFiles, forgetPreferred, installedFiles, meanwhile, officialIds, removeShown } from "./host/host";
import { sourceOf } from "./host/official";
import { asWritten, hashOf, remember } from "./host/shown";
import { isRemoved } from "./store";

export const underId = (id: string, files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([path, text]) => [`${id}/${path}`, text]));

let last = Promise.resolve();
/** Writes those that are missing, and those of another version that nobody changed. What the user changed stays. */
export function fillFolder(): Promise<void> {
  return (last = last.catch(() => {}).then(() => meanwhile(fill)));
}
/** Takes out the code of those that were uninstalled, unless the user changed it. */
const tidy = async () => {
  for (const id of officialIds()) if (isRemoved(id)) await removeShown(id);
};
export const tidyFolder = () => meanwhile(tidy);

async function fill() {
  await tidy();
  const all = [
    ...await Promise.all(officialIds().filter((id) => !isRemoved(id)).map(async (id) => [id, await sourceOf(id)] as const)),
    ...installedFiles(),
  ];
  const wrote: (typeof all)[number][] = [];
  for (const [id, files] of all) {
    const there = folderFiles(id);
    if (there && hashOf(there) === hashOf(files)) remember(id, files);
    else if (!there || asWritten(id, there)) {
      // A file that the new version does not have must go.
      if (there && Object.keys(there).some((path) => !Object.hasOwn(files, path))) await removePlugin(id, true);
      wrote.push([id, files]);
    }
  }
  if (!wrote.length) return;
  await writePlugins(Object.assign({}, ...wrote.map(([id, files]) => underId(id, files))));
  for (const [id, files] of wrote) remember(id, files), forgetPreferred(id);
}
