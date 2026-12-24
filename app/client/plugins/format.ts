import { formatText } from "../backend";
import { setting } from "../settings/store";
import { formatWith, hasFormatter } from "./host/providers";
import { allowed, isOn } from "./store";

/** Formats with the formatter of a plugin, or else with Prettier while its plugin is on. Only Prettier formats a part. */
export const formatAny: typeof formatText = (root, path, text, range) =>
  range ? formatText(root, path, text, range) : formatWith(root, path, text, () => (isOn("prettier") ? formatText(root, path, text) : Promise.resolve(null)));

export const formatsOnSave = (root: string, path: string) => (isOn("prettier") || hasFormatter(root, path)) && setting("editor.formatOnSave");

/** Runs `then` when something can format the file, and offers Prettier when nothing can. */
export function whenFormats(root: string, path: string, then: () => void) {
  if (hasFormatter(root, path) || allowed("prettier", then)) then();
}
