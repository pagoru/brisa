/**
 * Our own copy of the previewed sites' localStorage and cookies. Chrome writes its profile lazily,
 * so a hard kill of Brisa and Chrome loses the last seconds, or more. We save what the pages hold
 * every moment and put it back when a page opens with nothing. See docs/preview-chrome.md.
 */
import { invoke } from "@tauri-apps/api/core";
import type { Send } from "./cdp";

// deno-lint-ignore no-explicit-any
type Data = any;
export type Snapshots = Record<string, string>;

const COOKIES = "cookies";
const EVERY = 1500;
/** What was last written for each key, so that only changes are written. */
const saved = new Map<string, string | null>();

export const loadSnapshots = (): Promise<Snapshots> => invoke<Snapshots>("preview_store_get").catch(() => ({}));

function save(key: string, value: string | null) {
  if (saved.get(key) === value) return;
  saved.set(key, value);
  void invoke("preview_store_set", { key, value }).catch(() => saved.delete(key));
}

/** Runs in every new document, before the page: fills an empty localStorage from the snapshot. */
export function restoreScript(snapshots: Snapshots): string {
  const sites: Snapshots = {};
  for (const [key, value] of Object.entries(snapshots)) if (key.startsWith("http")) sites[key] = value;
  return `(() => { try {
  const saved = ${JSON.stringify(sites)}[location.origin];
  if (saved && localStorage.length === 0) for (const [k, v] of Object.entries(JSON.parse(saved))) localStorage.setItem(k, v);
} catch {} })();`;
}

/** The expression that reads the page's origin and localStorage. */
export const READ = `(() => { try {
  if (!location.origin.startsWith("http")) return null;
  return JSON.stringify({ origin: location.origin, items: Object.fromEntries(Object.entries(localStorage)) });
} catch { return null; } })()`;

/** Saves the page's localStorage when it changes, until `stop`. */
export function watchStorage(send: Send): () => void {
  const timer = setInterval(async () => {
    try {
      const { result } = await send("Runtime.evaluate", { expression: READ, returnByValue: true });
      if (typeof result?.value !== "string") return;
      const { origin, items } = JSON.parse(result.value);
      // An empty storage removes the entry, so that clearing it in the page sticks.
      save(origin, Object.keys(items).length ? JSON.stringify(items) : null);
    } catch { /* the page is gone or loading */ }
  }, EVERY);
  return () => clearInterval(timer);
}

type Browser = (method: string, params?: object) => Promise<Data>;

/** Puts the saved cookies back into a browser that has just started. */
export async function restoreCookies(snapshots: Snapshots, browser: Browser) {
  try {
    const cookies = JSON.parse(snapshots[COOKIES] ?? "[]");
    if (cookies.length) await browser("Storage.setCookies", { cookies });
  } catch { /* nothing to restore */ }
}

/** Saves the browser's cookies when they change, until the browser closes. Returns the stopper. */
export function watchCookies(browser: Browser): () => void {
  const timer = setInterval(async () => {
    try {
      const { cookies } = await browser("Storage.getCookies");
      // Session cookies have no expiry: Chrome keeps them for this run, we keep them across runs.
      save(COOKIES, cookies.length ? JSON.stringify(cookies) : null);
    } catch { /* the browser is gone */ }
  }, EVERY);
  return () => clearInterval(timer);
}
