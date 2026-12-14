/**
 * Our own copy of the previewed sites' localStorage and cookies. Chrome writes its profile lazily,
 * so a hard kill of Brisa and Chrome loses the last seconds, or more. We save what the pages hold
 * every moment and put it back when a page opens with nothing. See docs/preview-chrome.md.
 */
import { isTyping } from "../typing";
import { invoke } from "@tauri-apps/api/core";
import type { Send } from "./cdp";
import { READ, siteKey, type Snapshots } from "./script";

export { restoreScript } from "./script";

// deno-lint-ignore no-explicit-any
type Data = any;
export type { Snapshots };

const COOKIES = "cookies";
const EVERY = 1500;
/** What was last written for each key, so that only changes are written. */
const saved = new Map<string, string | null>();

/** Origins this browser run has restored and watched. Cleared when the browser starts. */
export const seen = new Set<string>();

export const loadSnapshots = (): Promise<Snapshots> => invoke<Snapshots>("preview_store_get").catch(() => ({}));

/** What the Settings > Preview "Storage debug" line shows about saving. */
export const status = { saves: 0, lastSave: 0, lastError: "", lastOrigin: "" };

function save(key: string, value: string | null) {
  if (saved.get(key) === value) return;
  saved.set(key, value);
  invoke("preview_store_set", { key, value }).then(
    () => {
      status.saves++;
      status.lastSave = Date.now();
    },
    (error) => {
      saved.delete(key);
      status.lastError = `${new Date().toLocaleTimeString()} ${String(error)}`;
    },
  );
}

/** Saves the page's localStorage when it changes, until `stop`. `scope` is the project. */
export function watchStorage(send: Send, scope: string, onFirst: () => void = () => {}): () => void {
  const timer = setInterval(async () => {
    if (isTyping()) return;
    try {
      const { result } = await send("Runtime.evaluate", { expression: READ, returnByValue: true });
      if (typeof result?.value !== "string") return;
      const { origin, items } = JSON.parse(result.value);
      if (!seen.has(origin)) {
        seen.add(origin);
        onFirst();
      }
      // An empty storage removes the entry, so that clearing it in the page sticks.
      const has = Object.keys(items).length > 0;
      save(origin, has ? JSON.stringify(items) : null);
      // Also the project's last copy for this host, for when the dev server comes back on another port.
      save(siteKey(scope, new URL(origin).hostname), has ? JSON.stringify(items) : null);
      status.lastOrigin = origin;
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
    if (isTyping()) return;
    try {
      const { cookies } = await browser("Storage.getCookies");
      // Session cookies have no expiry: Chrome keeps them for this run, we keep them across runs.
      save(COOKIES, cookies.length ? JSON.stringify(cookies) : null);
    } catch { /* the browser is gone */ }
  }, EVERY);
  return () => clearInterval(timer);
}
