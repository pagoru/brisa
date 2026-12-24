/** The page that Web Preview shows in each project, for plugins. With several screens it is the one that came last. */
import type { Page } from "./cdp";

const pages = new Map<string, Page[]>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

export function keepPage(root: string, page: Page) {
  pages.set(root, [...(pages.get(root) ?? []), page]);
  tell();
  return () => {
    pages.set(root, (pages.get(root) ?? []).filter((it) => it !== page));
    tell();
  };
}
export const pageOf = (root: string) => pages.get(root)?.at(-1);
export function onPages(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
