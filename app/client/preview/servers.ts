/** Local web addresses printed by this project's terminals, newest first. */

const COLORS = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g;
const LOCAL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?(?:\/[^\s"'`<>()\x1b]*)?/g;

/** The addresses in a piece of terminal output, as a browser can open them. */
export function findServers(output: string) {
  return (output.replace(COLORS, "").match(LOCAL) ?? []).map((url) =>
    url.replace(/\/\/(0\.0\.0\.0|\[::\])/, "//localhost").replace(/[.,;:]+$/, ""),
  );
}

const found = new Map<string, string[]>();
const CHANGED = "brisa:servers";

export const servers = (root: string) => found.get(root) ?? [];

/** Reads one terminal's output. Lines are searched once they are whole. */
export function watchOutput(root: string) {
  const decoder = new TextDecoder();
  let rest = "";
  return (data: Uint8Array) => {
    const text = rest + decoder.decode(data, { stream: true });
    const end = text.lastIndexOf("\n") + 1;
    // A line that never ends, such as a progress bar, is not kept forever.
    rest = text.slice(end).slice(-2000);
    for (const url of findServers(text.slice(0, end))) {
      if (servers(root)[0] === url) continue;
      found.set(root, [url, ...servers(root).filter((other) => other !== url)].slice(0, 5));
      window.dispatchEvent(new Event(CHANGED));
    }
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
