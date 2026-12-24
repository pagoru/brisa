/**
 * The plugins that come with Brisa and draw its panels. Their code is in plugins/brisa, built with Brisa, and
 * host.ts runs them like any other. See docs/plugins/moving.md.
 */
import type { Plugin } from "../api/brisa";

const FOLDER = /plugins\/brisa\/([^/]+)\/(.*)$/;
const partOf = (path: string) => FOLDER.exec(path)!.slice(1) as [id: string, path: string];

const mains = import.meta.glob<{ default: Plugin }>("../../../../plugins/brisa/*/src/main.tsx", { eager: true });
const abouts = import.meta.glob<string>("../../../../plugins/brisa/*/plugin.json", { eager: true, query: "?raw", import: "default" });
/** Read only when somebody edits one. */
const sources = import.meta.glob<string>(["../../../../plugins/brisa/*/**/*.{ts,tsx,css,js,json,svg}", "!**/*.test.ts"], { query: "?raw", import: "default" });

export const officials = Object.entries(mains).map(([path, { default: plugin }]) => {
  const [id] = partOf(path);
  return { id, plugin, about: abouts[path.replace("src/main.tsx", "plugin.json")] };
});

/** The files of one, to copy them. */
export async function sourceOf(id: string): Promise<Record<string, string>> {
  const mine = Object.entries(sources).filter(([path]) => partOf(path)[0] === id);
  return Object.fromEntries(await Promise.all(mine.map(async ([path, read]) => [partOf(path)[1], await read()])));
}
