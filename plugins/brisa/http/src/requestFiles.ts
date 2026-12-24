/** The texts of the project's request files, as the panel edits them. Lines end in `\n` here, whatever the file has. */
import type { DockviewPanelApi } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { listFiles, readFile, writeFile } from "@brisa/parts/backend";
import { baseName } from "@brisa/parts/project";
import { buffers, onBuffer } from "@brisa/parts/editor/buffers";
import { isGitOnly } from "@brisa/parts/git/repo";
import type { Flush } from "@brisa/parts/temp";
import { within } from "@brisa/parts/rename";
import { isHttpFile } from "@brisa/parts/http/parse";

export const plain = (text: string) => text.replace(/\r\n/g, "\n");
/** `text` with the line endings `like` has. */
export const endingsOf = (like: string, text: string) => (like.includes("\r\n") ? plain(text).replace(/\n/g, "\r\n") : text);

/** An edit on its way to a file that no editor has open. */
type Waiting = { text: string; timer: number };

export function useRequestFiles(root: string, api: DockviewPanelApi) {
  const [files, setFiles] = useState<Record<string, string>>();
  const [note, setNote] = useState("");
  /** What each file had on the disk when it was last read or written here. */
  const disk = useRef<Record<string, string>>({});
  const waiting = useRef(new Map<string, Waiting>());
  const queue = useRef(Promise.resolve());

  const save = async (path: string) => {
    const edit = waiting.current.get(path);
    if (!edit) return;
    clearTimeout(edit.timer);
    // It counts as waiting until it is written, unless the next edit took its place.
    const done = () => void (waiting.current.get(path) === edit && waiting.current.delete(path));
    const now = await readFile(path).catch(() => null);
    // Another program wrote it meanwhile, or it is gone: its version stays, and the form shows it.
    if (now === null || now !== disk.current[path]) {
      setNote(`${baseName(path)} changed on disk, so the last edit was not saved`);
      done();
      if (now !== null) {
        disk.current[path] = now;
        setFiles((all) => ({ ...all, [path]: plain(now) }));
      }
      return;
    }
    const text = endingsOf(now, edit.text);
    await writeFile(path, text).finally(done);
    disk.current[path] = text;
    setNote("");
  };
  /** Writes what waits. One write at a time, so two edits cannot pass each other. */
  const flush = (only?: (path: string) => boolean) => {
    for (const path of [...waiting.current.keys()]) {
      if (!only || only(path)) queue.current = queue.current.then(() => save(path)).catch((e) => setNote(String(e)));
    }
    return queue.current;
  };

  useEffect(() => {
    let turn = 0;
    let stale = false;
    const load = async () => {
      if (!api.isVisible) return void (stale = true);
      stale = false;
      const mine = ++turn;
      try {
        const paths = (await listFiles(root)).filter(isHttpFile).sort().map((path) => `${root}/${path}`);
        const texts = await Promise.all(paths.map((path) => readFile(path).catch(() => null)));
        if (mine !== turn) return;
        setFiles((before) => {
          const found: Record<string, string> = {};
          paths.forEach((path, i) => {
            const text = texts[i];
            if (text === null) return;
            const edit = waiting.current.get(path);
            if (!edit) disk.current[path] = text;
            found[path] = edit?.text ?? plain(buffers.get(path)?.text() ?? text);
          });
          const same = before && Object.keys(before).length === Object.keys(found).length && Object.entries(found).every(([path, text]) => before[path] === text);
          return same ? before : found;
        });
      } catch (e) {
        setFiles((before) => before ?? {});
        setNote(String(e));
      }
    };
    void load();
    const onFiles = (e: Event) => {
      // Events without a project are for all of them.
      if (((e as CustomEvent).detail ?? root) === root && !isGitOnly(e)) void load();
    };
    window.addEventListener("brisa:fs", onFiles);
    const visible = api.onDidVisibilityChange((e) => e.isVisible && stale && void load());
    // What is typed in an open file shows here before it is saved.
    const unfollow = onBuffer((path) => {
      const text = isHttpFile(path) ? buffers.get(path)?.text() : undefined;
      if (text === undefined) return;
      setFiles((all) => (all?.[path] === undefined || all[path] === plain(text) ? all : { ...all, [path]: plain(text) }));
    });
    const onFlush = (e: Event) => {
      const { root: asked, writes, moving, quitting } = (e as CustomEvent<Flush>).detail;
      if (quitting || asked === root) writes.push(flush((path) => moving === undefined || within(path, moving)));
    };
    window.addEventListener("brisa:flush", onFlush);
    return () => {
      turn++;
      window.removeEventListener("brisa:fs", onFiles);
      visible.dispose();
      unfollow();
      window.removeEventListener("brisa:flush", onFlush);
      void flush();
    };
  }, [root]);

  /** An open editor takes the edit, so its undo has it. Otherwise it goes to the disk after a pause. */
  const write = (path: string, text: string) => {
    setFiles((all) => ({ ...all, [path]: text }));
    const open = buffers.get(path);
    if (open) return open.edit(endingsOf(open.text(), text));
    clearTimeout(waiting.current.get(path)?.timer);
    waiting.current.set(path, { text, timer: window.setTimeout(() => void flush((p) => p === path), 400) });
  };

  /** A file just made with this text. */
  const add = (path: string, text: string) => {
    disk.current[path] = text;
    setFiles((all) => ({ ...all, [path]: text }));
  };

  return { files, write, flush, add, note };
}
