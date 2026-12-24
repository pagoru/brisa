/** The rules of Search Everywhere that need no screen: its tabs and what each one searches. */
import { matchWords } from "../search";

/** The last kind is a tab of a plugin. */
export type Tab = "all" | "files" | "actions" | "text" | `plugin:${string}`;

export const tabs: { id: Tab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "files", label: "Files" },
  { id: "actions", label: "Actions" },
  { id: "text", label: "Text" },
];

export const nextTab = (tab: Tab, step: 1 | -1, added: { id: Tab }[] = []) => nextOf([...tabs, ...added], tab, step);
const nextOf = (tabs: { id: Tab }[], tab: Tab, step: 1 | -1) =>
  tabs[(tabs.findIndex((t) => t.id === tab) + step + tabs.length) % tabs.length].id;

export type Action = { label: string; keys?: string; run: () => void };

/** Best first; as listed while there is no query. */
export function searchActions(actions: Action[], query: string) {
  return actions
    .flatMap((action) => {
      const match = matchWords(action.label, query);
      return match ? [{ action, ...match }] : [];
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * What to look for inside files, or "" for nothing. All waits for three letters and
 * leaves `name:12` to the file names.
 */
export function textQuery(query: string, tab: Tab) {
  if (tab === "text") return query.length >= 2 ? query : "";
  if (tab !== "all" || query.trim().length < 3 || /^\S+?:\d*(:\d*)?$/.test(query)) return "";
  return query;
}

/** The selected text that starts a search, as in WebStorm: one line of it, or nothing. */
export const selectionQuery = (selected: string | undefined) =>
  selected && selected.trim() && !selected.includes("\n") ? selected : "";
