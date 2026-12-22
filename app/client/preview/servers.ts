/** Local web addresses printed by this project's terminals, newest first. */

const COLORS = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g;
const LOCAL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?(?:\/[^\s"'`<>()\x1b]*)?/g;

/** Where the local addresses are in a line, each with the URL a browser can open. */
export function linksIn(line: string) {
  return [...line.matchAll(LOCAL)].map((match) => {
    const text = match[0].replace(/[.,;:]+$/, "");
    return { start: match.index, text, url: text.replace(/\/\/(0\.0\.0\.0|\[::\])/, "//localhost") };
  });
}

/** The addresses in a piece of terminal output. */
export const findServers = (output: string) => linksIn(output.replace(COLORS, "")).map((link) => link.url);

/** `source` is its terminal, `port` tells that nothing printed it, and `at` is when it was last printed. */
export type Server = { url: string; source?: string; port?: boolean; at?: number };
const found = new Map<string, Server[]>();
const CHANGED = "brisa:servers";
const ANNOUNCED = "brisa:announced";

export const servers = (root: string) => (found.get(root) ?? []).map((entry) => entry.url);

/** A terminal printed an address: its process has just started or restarted. */
type Announce = { root: string; source: string; url: string };

/** What tells one local server from another: its port. `localhost` and `127.0.0.1` are the same. */
const keyOf = (url: string) => {
  try {
    const { protocol, port } = new URL(url);
    return `${protocol}${port}`;
  } catch {
    return "";
  }
};

/** Whether two addresses are the same server: same scheme and port, whatever the host spelling or path. */
export const sameServer = (a?: string, b?: string) => !!a && !!b && keyOf(a) !== "" && keyOf(a) === keyOf(b);

/** `page` moved to the server at `to`, keeping its path. */
export const moveTo = (page: string, to: string) => {
  try {
    const next = new URL(page);
    const target = new URL(to);
    next.protocol = target.protocol;
    next.host = target.host;
    return next.href;
  } catch {
    return to;
  }
};

/** Reads one terminal's output. Lines are searched once they are whole. `source` names the terminal, so its restarts are noticed. */
export function watchOutput(root: string, source?: string) {
  const decoder = new TextDecoder();
  let rest = "";
  return (data: Uint8Array) => {
    const text = rest + decoder.decode(data, { stream: true });
    const end = text.lastIndexOf("\n") + 1;
    // A line that never ends, such as a progress bar, is not kept forever.
    rest = text.slice(end).slice(-2000);
    for (const url of findServers(text.slice(0, end))) {
      const list = found.get(root) ?? [];
      const at = Date.now();
      if (list[0]?.url !== url) {
        found.set(root, [{ url, source, at }, ...list.filter((other) => other.url !== url)].slice(0, 5));
        window.dispatchEvent(new Event(CHANGED));
      } else {
        list[0].at = at;
        if (source) list[0].source = source;
      }
      if (source) window.dispatchEvent(new CustomEvent<Announce>(ANNOUNCED, { detail: { root, source, url } }));
    }
  };
}

/**
 * Ports that a terminal's processes listen on. A port nothing printed is offered as `localhost`,
 * after the addresses that were printed. Ports that stop listening are dropped.
 */
export function setPorts(root: string, source: string, ports: number[]) {
  const list = found.get(root) ?? [];
  const open = new Set(ports.map((port) => `http:${port}`));
  const keep = list.filter((entry) => !entry.port || entry.source !== source || open.has(keyOf(entry.url)));
  const known = new Set(keep.map((entry) => keyOf(entry.url)));
  const added = ports
    .filter((port) => !known.has(`http:${port}`) && !known.has(`https:${port}`))
    .map((port): Server => ({ url: `http://localhost:${port}`, source, port: true }));
  if (!added.length && keep.length === list.length) return;
  found.set(root, [...keep, ...added].slice(0, 5));
  window.dispatchEvent(new Event(CHANGED));
}

/** How long a start may take to print all its addresses before a port change is believed. */
export const SETTLE = 1500;
/** Addresses printed again this soon after a reload are the same start. */
const QUIET = 500;

/**
 * Keeps a page that came from a terminal's process on that process. When the terminal prints
 * the page's address again the process restarted on the same port: `reload`. When it prints
 * another port and the page's own is not printed again, the process moved: `move` to the new one.
 */
export function followRestarts(root: string, current: () => string | undefined, act: { reload: () => void; move: (url: string) => void }) {
  let at = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let moved: string | undefined;
  const handler = (e: Event) => {
    const { root: where, source: from, url } = (e as CustomEvent<Announce>).detail;
    const page = current();
    if (where !== root || !page) return;
    const same = keyOf(url) === keyOf(page);
    // The page belongs to the terminal that last served its address.
    const owner = found.get(root)?.find((entry) => keyOf(entry.url) === keyOf(page))?.source;
    if (from !== owner) return;
    if (same) {
      clearTimeout(timer);
      moved = undefined;
      if (Date.now() - at > QUIET) act.reload();
      at = Date.now();
    } else if (moved === undefined) {
      moved = url;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const target = moved;
        moved = undefined;
        if (target) act.move(target);
      }, SETTLE);
    }
  };
  window.addEventListener(ANNOUNCED, handler);
  return () => {
    clearTimeout(timer);
    window.removeEventListener(ANNOUNCED, handler);
  };
}

export function onServers(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}

/** What was typed in the address bar, as a URL. Empty when it is not a web address. */
export function toUrl(typed: string) {
  let text = typed.trim();
  if (!text) return "";
  if (/^:?\d+(\/.*)?$/.test(text)) text = `localhost:${text.replace(/^:/, "")}`;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `http://${text}`;
  try {
    const url = new URL(text);
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

/** Every project with servers, for sharing them with its preview window. */
export const allServers = (): ReadonlyMap<string, Server[]> => found;

/** Calls `listener` when a server is found, printed again or gone. */
export function onAnnounced(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener(ANNOUNCED, listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener(ANNOUNCED, listener);
  };
}

/** Takes over the servers another window found: what it printed since counts as printed here. */
export function adoptServers(root: string, next: Server[]) {
  const before = found.get(root) ?? [];
  const last = Math.max(0, ...before.map((entry) => entry.at ?? 0));
  if (JSON.stringify(before) === JSON.stringify(next)) return;
  found.set(root, next);
  window.dispatchEvent(new Event(CHANGED));
  // The first list tells what runs, not that it has just started.
  if (!before.length) return;
  for (const { url, source, at = 0 } of next) {
    if (source && at > last) window.dispatchEvent(new CustomEvent<Announce>(ANNOUNCED, { detail: { root, source, url } }));
  }
}

/** The port of a local address, also when it is the scheme's own. */
export function portOf(url: string) {
  const { port, protocol } = new URL(url);
  return Number(port) || (protocol === "https:" ? 443 : 80);
}
