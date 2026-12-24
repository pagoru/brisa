/**
 * The plugins folder also has the ones that nobody changed, to read and to change. Those run as they are
 * installed; what Brisa wrote is known by its hash, so the first change makes a folder the user's own.
 */
const SHOWN = "brisa.plugins.shown";
const shown = (): Record<string, string> => JSON.parse(localStorage.getItem(SHOWN) ?? "{}");

const hashes = new WeakMap<Record<string, string>, string>();
/** cyrb53, which is enough to tell an edit. */
export function hashOf(files: Record<string, string>) {
  const known = hashes.get(files);
  if (known) return known;
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const text of Object.keys(files).sort().flatMap((path) => [path, files[path]])) {
    for (let at = 0; at <= text.length; at++) {
      // The end of each text counts too.
      const code = at < text.length ? text.charCodeAt(at) : 0x10000;
      a = Math.imul(a ^ code, 2654435761);
      b = Math.imul(b ^ code, 1597334677);
    }
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const hash = (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  hashes.set(files, hash);
  return hash;
}

/** Whether Brisa wrote the folder of this one, changed or not. */
export const wasShown = (id: string) => Object.hasOwn(shown(), id);
/** Whether a folder is just as Brisa wrote it. */
export const asWritten = (id: string, files: Record<string, string>) => shown()[id] === hashOf(files);
export function remember(id: string, files?: Record<string, string>) {
  const all = shown();
  if (files) all[id] = hashOf(files);
  else delete all[id];
  localStorage.setItem(SHOWN, JSON.stringify(all));
}
