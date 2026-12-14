/** Page scripts of the storage copy. Plain, so a Node script can run them too. See persist.ts. */

export type Snapshots = Record<string, string>;

/** `localhost`, `127.0.0.1` and `[::1]` are one site; a dev server may be reached by any of them. */
export const hostOf = (hostname: string) => (/^(localhost|127\.0\.0\.1|\[::1\]|::1)$/.test(hostname) ? "localhost" : hostname);

/** Where the last copy for a project's host is kept, whatever port it was on. */
export const siteKey = (scope: string, hostname: string) => `site:${scope}|${hostOf(hostname)}`;

/**
 * Runs in every new document, before the page, so nothing the app writes on load can block it. The
 * copy of this exact origin makes the storage match it (the profile may be stale after a hard kill);
 * else the last copy of this project's host fills in what is missing, which covers a new port.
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
  const exact = ${JSON.stringify(sites)}[location.origin];
  if (exact) {
    // The copy is newer than the profile (Chrome writes it lazily, so it may hold a key deleted since).
    const items = JSON.parse(exact);
    for (const k of Object.keys(localStorage)) if (!(k in items)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(items)) if (localStorage.getItem(k) !== v) localStorage.setItem(k, v);
  } else {
    const saved = ${JSON.stringify(last)}[host];
    if (saved) for (const [k, v] of Object.entries(JSON.parse(saved))) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }
} catch {} })();`;
}

/** The expression that reads the page's origin and localStorage. */
export const READ = `(() => { try {
  if (!location.origin.startsWith("http")) return null;
  return JSON.stringify({ origin: location.origin, items: Object.fromEntries(Object.entries(localStorage)) });
} catch { return null; } })()`;
