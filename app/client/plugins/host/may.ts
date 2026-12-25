/** The rules for what a plugin may do with a file or a command line. No UI and no disk here. See docs/plugins/permissions.md. */
import { allows, type PermissionMap } from "./manifest";

export const isWhole = (path: string) => /^([a-z]:)?[\\/]/i.test(path);

/** `src/../a//b` as `a/b`. Undefined when it leaves the project. */
export function plainPath(path: string) {
  const parts: string[] = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** The same for a whole path. One that climbs over the top stays as it is, and is in no folder. */
export function plainWhole(path: string) {
  const plain = plainPath(path);
  return plain === undefined ? path : (/^[a-z]:/i.test(path) ? "" : "/") + plain;
}

/** Where a file is: in what the plugin keeps, in the project, in Git's own folder there, or anywhere else. */
export type Where = "own" | "project" | "git" | "outside";
export type Folders = { root: string; own?: string };

/** `.git`, also in the other ways that Windows and macOS take it. */
const isGit = (name: string) => /^(\.git([. ]*|:.*)|git~\d+)$/i.test(name);

export function whereIs(path: string, { root, own }: Folders): Where {
  const whole = plainWhole(path);
  const inside = (folder: string) => whole === folder || whole.startsWith(`${folder.replace(/\/$/, "")}/`);
  if (own && inside(plainWhole(own))) return "own";
  const top = plainWhole(root);
  if (!inside(top)) return "outside";
  return whole.slice(top.length).split("/").some(isGit) ? "git" : "project";
}

/** The permission that a file still needs, or undefined. What is in `.git` can run programs, so writing there is as writing anywhere. */
export function missingFor(permissions: PermissionMap, where: Where, mode: "read" | "write"): [name: "files" | "git", value: string] | undefined {
  if (where === "own" || allows(permissions, "files", "anywhere")) return;
  if (where === "outside" || (where === "git" && mode === "write")) return ["files", "anywhere"];
  if (!allows(permissions, "files", mode)) return ["files", mode];
  if (where === "git" && !allows(permissions, "git", "read")) return ["git", "read"];
}

/** What a shell reads as more than one program and its words: other commands, files, values to look up, and keys. */
// deno-lint-ignore no-control-regex
const SHELL = /[;&|<>`$()!%\u0000-\u001f\u007f]/;
/** The program that a command line runs, for the permission `run`: "any" when it can run others. */
export function programIn(line: string) {
  const plain = line.trim();
  return !plain || SHELL.test(plain) ? "any" : plain.split(/\s+/)[0];
}

/** A branch, a commit or the like, which git must not take for an option. */
export const isRevision = (text: unknown): text is string => typeof text === "string" && !!text && !text.startsWith("-") && !/[\n\r\0]/.test(text);
