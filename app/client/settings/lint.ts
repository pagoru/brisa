/** Marks mistakes in settings.json, settings.local.json, color schemes and in the `settings` of brisa.json, while editing them. */
import { linter } from "@codemirror/lint";
import { check, schemeId } from "../schemes/store";
import { parse } from "./parse";
import { getSettings } from "./store";

/** Files `settingsLint` checks. */
export const isSettingsFile = (path: string) =>
  path === getSettings().path || path === getSettings().localPath || path.endsWith("/brisa.json") || schemeId(path) !== undefined;

export function settingsLint(path: string) {
  const own = path === getSettings().path || path === getSettings().localPath;
  const scheme = schemeId(path);
  if (!isSettingsFile(path)) return [];
  return linter(
    (view) => {
      const end = view.state.doc.length;
      const text = view.state.doc.toString();
      const { problems } = scheme === undefined ? parse(text, own ? undefined : "settings") : check(text, scheme);
      return problems.map((p) => ({
        from: Math.min(p.from, end),
        to: Math.min(Math.max(p.to, p.from + 1), end),
        severity: "note" in p && p.note ? "info" as const : "error" as const,
        message: p.message,
      }));
    },
    { delay: 300 },
  );
}
