import type { Formatted, Request } from "../lsp/format";
import { serverFor } from "../lsp/servers";
import { setting } from "../settings/store";
import { formatWith, hasFormatter } from "./host/providers";
import { allowed, isOn } from "./store";

/** The plugin of a language with a formatter of its own. The other files are Prettier's. */
const languageOf = (path: string) => serverFor(path)?.id;

/** Which plugins that format the file are on. */
export function formattersOn(path: string) {
  const language = languageOf(path);
  return { prettier: isOn("prettier"), language: !!language && isOn(language) };
}

const formats = (root: string, path: string) => {
  const on = formattersOn(path);
  return on.prettier || on.language || hasFormatter(root, path);
};

/** Formats with the formatter of a plugin that was added, or else with `brisa`, what Brisa does. Only that formats a part. */
export const formatAny = (request: Request, brisa: (request: Request) => Promise<Formatted>) =>
  request.range ? brisa(request) : formatWith(request.root, request.path, request.text, (text) => brisa({ ...request, text }));

export const formatsOnSave = (root: string, path: string) => setting("editor.formatOnSave") && formats(root, path);

/** Runs `then` when a plugin that may format the file is on, and offers the one that does when none is. */
export function whenFormats(root: string, path: string, then: () => void) {
  if (formats(root, path) || allowed(languageOf(path) ?? "prettier", then)) then();
}
