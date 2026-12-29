/** Which plugin would do more with a file, and which ones a project asks for in its brisa.json. No UI and no disk here. */
import { parse } from "jsonc-parser";
import { byId } from "./list";

const FILES: [RegExp, string, string][] = [
  [/\.http$/i, "http", "sends the requests of this file"],
  [/(^|[\\/])(docker-)?compose(\.[^\\/]+)?\.ya?ml$/i, "docker", "starts the services of this file"],
  [/[\\/]\.github[\\/]workflows[\\/][^\\/]+\.ya?ml$/i, "workflows", "runs this workflow on this computer"],
  [/\.(md|markdown)$/i, "markdown", "shows this file as a page"],
  [/\.[cm]?[jt]sx?$/i, "typescript", "finds errors and completes code in this file"],
  [/\.rs$/i, "rust", "finds errors and completes code in this file"],
  [/\.php$/i, "php", "finds errors and completes code in this file"],
  [/\.lua$/i, "lua", "finds errors and completes code in this file"],
  [/\.pyi?$/i, "python", "finds errors and completes code in this file"],
];

/** The plugin for a file, and what it does with it. */
export function pluginFor(path: string) {
  const found = FILES.find(([files]) => files.test(path));
  return found && { id: found[1], does: found[2] };
}

export type Asked = { id: string; /** Of a Git repository, for one that is not in the list. */ address?: string };
/** The plugins that `"plugins"` of a brisa.json names. */
export function askedBy(source: string): Asked[] {
  const asked = parse(source, [], { allowTrailingComma: true })?.plugins;
  if (!asked || typeof asked !== "object") return [];
  const pairs: [unknown, any][] = Array.isArray(asked) ? asked.map((name) => [name, undefined]) : Object.entries(asked);
  return pairs.flatMap(([id, about]) => (typeof id === "string" ? [{ id, address: typeof about?.from === "string" ? about.from : undefined }] : []));
}
/** Those of them that come with Brisa. */
export const asksOf = (source: string) => askedBy(source).map(({ id }) => id).filter((id) => !!byId(id));
