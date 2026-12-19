/** Which files the background problems check skips: what git ignores, plus generated and vendored folders. */
import { execFileSync } from "node:child_process";
import { join } from "node:path";

/** Folders nobody wants checked, also outside git (where no `.gitignore` may tell). */
export const NOISE = /\/(node_modules|\.git|\.brisa|\.idea|\.deno-types|\.yarn|\.vite|\.next|\.svelte-kit|vendor|dist|build|out|coverage|target)\//;

/** Absolute paths of the files git would list: tracked, plus untracked ones no ignore rule hides (`.gitignore`s, `.git/info/exclude`, global excludes). */
export function listedByGit(root: string): Set<string> | undefined {
  try {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return new Set(out.split("\0").filter(Boolean).map((p) => join(root, p)));
  } catch {
    return undefined; // Not a git folder, or git is missing.
  }
}

/** The files to check: without ignored ones, unless `include` says otherwise. Outside git only the noise folders go. */
export function checkable(root: string, files: string[], include = false): string[] {
  const kept = files.filter((f) => !NOISE.test(f.slice(root.length)));
  if (include) return kept;
  const listed = listedByGit(root);
  return listed ? kept.filter((f) => listed.has(f)) : kept;
}
