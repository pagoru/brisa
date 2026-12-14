/** Page scripts of the storage copy. Plain, so a Node script can run them too. See persist.ts. */

export type Snapshots = Record<string, string>;

/** `localhost`, `127.0.0.1` and `[::1]` are one site; a dev server may be reached by any of them. */
export const hostOf = (hostname: string) => (/^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(hostname) ? "localhost" : hostname);

/** Where the last copy for a project's host is kept, whatever port it was on. */
export const siteKey = (scope: string, hostname: string) => `site:${scope}|${hostOf(hostname)}`;

/**
 * Runs in every new document, before the page. Puts back the keys the page does not have yet, so a
 * default the app writes on load (or another tab of the same site) cannot block the restore. The copy
 * of this exact origin wins; else the last copy of this project's host, which covers a new port.
 * `seen` are the origins this browser run has already restored: a reload there restores nothing, so a
 * key the page deleted (or changed) stays that way instead of coming back from the copy.
 */
export function restoreScript(snapshots: Snapshots, scope = "", seen: string[] = []): string {
  const sites: Snapshots = {};
  const last: Snapshots = {};
  const prefix = `site:${scope}|`;
  for (const [key, value] of Object.entries(snapshots)) {
    if (key.startsWith("http")) sites[key] = value;
    else if (scope && key.startsWith(prefix)) last[key.slice(prefix.length)] = value;
  }
  return `(() => { try {
  if (${JSON.stringify(seen)}.includes(location.origin)) return;
  const host = /^(localhost|127\\.0\\.0\\.1|\\[::1\\]|::1)$/.test(location.hostname) ? "localhost" : location.hostname;
  const saved = ${JSON.stringify(sites)}[location.origin] ?? ${JSON.stringify(last)}[host];
  if (saved) for (const [k, v] of Object.entries(JSON.parse(saved))) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
} catch {} })();`;
}

/** The expression that reads the page's origin and localStorage. */
export const READ = `(() => { try {
  if (!location.origin.startsWith("http")) return null;
  return JSON.stringify({ origin: location.origin, items: Object.fromEntries(Object.entries(localStorage)) });
} catch { return null; } })()`;
