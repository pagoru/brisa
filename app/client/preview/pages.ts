/** Pages of the project itself, which Brisa serves to the Web Preview: `docs/a b.html` is `<origin>/docs/a%20b.html`. */

export const isPage = (path: string) => /\.html?$/i.test(path);

export const pageUrl = (origin: string, page: string) => `${origin}/${page.split("/").map(encodeURIComponent).join("/")}`;

/** The page an address stands for, when it is one of the project's own. Keeps no query. */
export function pageAt(origin: string | undefined, url: string): string | undefined {
  if (!origin) return undefined;
  try {
    const { pathname, port, hostname } = new URL(url);
    const own = new URL(origin);
    if (port !== own.port || !["127.0.0.1", "localhost"].includes(hostname)) return undefined;
    return decodeURIComponent(pathname.slice(1)) || "index.html";
  } catch {
    return undefined;
  }
}
