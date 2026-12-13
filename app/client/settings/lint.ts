/** Marks mistakes in settings.json, settings.local.json and in the `settings` of brisa.json, while editing them. */
import { linter } from "@codemirror/lint";
import { parse } from "./parse";
import { getSettings } from "./store";

/** Files `settingsLint` checks. */
export const isSettingsFile = (path: string) =>
  path === getSettings().path || path === getSettings().localPath || path.endsWith("/brisa.json");

export function settingsLint(path: string) {
  const own = path === getSettings().path || path === getSettings().localPath;
  if (!isSettingsFile(path)) return [];
  return linter(
    (view) => {
      const end = view.state.doc.length;
      return parse(view.state.doc.toString(), own ? undefined : "settings").problems.map((p) => ({
        from: Math.min(p.from, end),
        to: Math.min(Math.max(p.to, p.from + 1), end),
        severity: "error" as const,
        message: p.message,
      }));
    },
    { delay: 300 },
  );
}
