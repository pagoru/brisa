import { findInFiles, readBytes, readFile, revealPath, trashPath, writeFile } from "../../../backend";
import { buffers } from "../../../editor/buffers";
import { changed } from "../../../git/repo";
import type { FileInfo, Files } from "../../api/brisa";
import { allFiles, fileInfo, folderOf, makeFolder, moveFile, toBase64, writeBytes, type Info } from "../core";
import { shortOf } from "../editor";
import { asked, problem } from "../errors";
import { matchesGlob } from "../glob";
import { through } from "../hooks";
import { openers, owned, reportError } from "../registry";
import type { Context } from "./context";

const isWhole = (path: string) => /^([a-z]:)?\//i.test(path.replaceAll("\\", "/"));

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

/** Files changed on the disk. The watcher says it too, some time later. */
const refresh = (root: string): void => void changed(root);

export function createFiles({ run, need }: Context, dataFolder: string): Files {
  const { root } = run;
  /** The whole path of what a plugin names. */
  const full = (path: string, mode: "read" | "write") => {
    if (path.startsWith("data:/")) {
      const inside = plainPath(path.slice("data:/".length));
      if (inside === undefined) throw problem("not-allowed", `${path} is outside the data of the plugin`);
      return `${dataFolder}/${inside}`;
    }
    const inside = isWhole(path) ? undefined : plainPath(path);
    if (inside === undefined) {
      const whole = path.replaceAll("\\", "/");
      const own = whole.startsWith(`${root}/`) && !whole.includes("/../");
      need("files", own ? mode : "anywhere");
      if (!isWhole(path)) throw problem("not-found", `${path} is outside the project: use the whole path`);
      return whole;
    }
    need("files", mode);
    return inside ? `${root}/${inside}` : root;
  };
  const shown = ({ path, ...rest }: Info): FileInfo => ({ ...rest, path: path.startsWith(`${dataFolder}/`) ? `data:/${path.slice(dataFolder.length + 1)}` : shortOf(root, path) });

  const readText = (path: string) => {
    const at = full(path, "read");
    return through(root, "files.read", () => asked(readFile(at)), path);
  };
  const write: Files["write"] = async (path, data) => {
    const at = full(path, "write");
    if (typeof data !== "string") {
      await asked(writeBytes(at, toBase64(data)));
      return refresh(root);
    }
    await through(root, "files.write", async (_, text) => {
      const open = buffers.get(at);
      if (open) return open.apply(text);
      await asked(makeFolder(at.slice(0, at.lastIndexOf("/"))));
      await asked(writeFile(at, text));
    }, path, data);
    refresh(root);
  };
  const move = async (from: string, to: string, copy: boolean) => {
    const [a, b] = [full(from, copy ? "read" : "write"), full(to, "write")];
    const go = () => asked(moveFile(a, b, copy));
    await (copy ? go() : through(root, "files.rename", go, from, to));
    refresh(root);
  };
  const info: Files["info"] = async (path) => {
    const found = await fileInfo(full(path, "read"));
    if (!found) throw problem("not-found", `${path} is not there`);
    return shown(found);
  };

  return {
    readText,
    readBytes: async (path) => new Uint8Array(await asked(readBytes(full(path, "read")))),
    write,
    current: async (path) => buffers.get(full(path, "read"))?.view().state.doc.toString() ?? readText(path),
    exists: async (path) => !!(await fileInfo(full(path, "read"))),
    info,
    list: async (pattern = "**", { ignored = false, limit = Infinity } = {}) => {
      need("files", "read");
      const all = (await allFiles(root, ignored)).map(shown);
      return all.filter(({ path }) => matchesGlob(path, pattern)).slice(0, limit);
    },
    folder: async (path) => (await asked(folderOf(full(path, "read")))).map(shown),
    makeFolder: async (path) => {
      await asked(makeFolder(full(path, "write")));
      refresh(root);
    },
    rename: (from, to) => move(from, to, false),
    copy: (from, to) => move(from, to, true),
    trash: async (path) => {
      const at = full(path, "write");
      await through(root, "files.trash", () => asked(trashPath(root, at)), path);
      refresh(root);
    },
    reveal: (path) => asked(revealPath(full(path, "read"))),
    onChange: (heard, pattern) => {
      need("files", "read");
      let last: Map<string, number> | undefined, turn = 0;
      /** What is different from the last time, by when each file changed. */
      const look = async (tell: boolean) => {
        const mine = ++turn;
        const now = new Map((await allFiles(root, false)).map((it) => [it.path, it.changed]));
        if (mine !== turn) return;
        const before = last;
        last = now;
        if (!tell || !before) return;
        const paths = [...new Set([...now.keys(), ...before.keys()])]
          .filter((path) => now.get(path) !== before.get(path))
          .map((path) => shortOf(root, path))
          .filter((path) => !pattern || matchesGlob(path, pattern));
        if (paths.length) heard(paths);
      };
      const listen = (e: Event) => (e as CustomEvent).detail === root && void look(true).catch((error) => reportError(run, error));
      void look(false).catch((error) => reportError(run, error));
      window.addEventListener("brisa:fs", listen);
      return owned(run, () => window.removeEventListener("brisa:fs", listen));
    },
    find: async (text, { regex = false, case: exact = false, word = false, in: folder = "", limit = 1000 } = {}) => {
      need("files", "read");
      const { matches } = await asked(findInFiles(root, text, { regexp: regex, caseSensitive: exact, wholeWord: word }, folder));
      return matches.slice(0, limit).map((it) => ({ path: it.path, line: it.line, column: it.column + 1, text: it.before + it.found + it.after }));
    },
    openWith: (pattern, panel) => openers.add(run, { pattern, panel }),
  };
}
