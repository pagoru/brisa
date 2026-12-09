/**
 * Side by side, with the editor's own setup on the right: colors, completion, diagnostics, shortcuts.
 * The left side is the last commit, rebuilt from the diff so that only the file has to be read.
 */
import { ask } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { formatText, readFile, writeFile } from "../backend";
import { createEditor } from "../editor/setup";
import { SymbolPopups } from "../editor/SymbolPopups";
import type { SymbolPopup } from "../editor/typescript";
import { baseName, useProject } from "../project";
import { onSettings, setting } from "../settings/store";
import * as git from "./api";
import { originalText } from "./original";

type Props = {
  root: string;
  /** Relative to the repository. */
  path: string;
  /** Absolute. */
  file: string;
  /** Called when the diff cannot be drawn this way. */
  onUnsupported: () => void;
};

const NO_REQUESTS = { run: () => {}, menu: () => {} };

export function EditableDiff({ root, path, file, onUnsupported }: Props) {
  const { openFile, openPreview, setEnvironment } = useProject();
  const host = useRef<HTMLDivElement>(null);
  const focus = useRef<() => void>(() => {});
  const [error, setError] = useState("");
  const [symbol, setSymbol] = useState<SymbolPopup>();

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    Promise.all([readFile(file), git.workingDiff(root, path)]).then(([content, diff]) => {
      if (disposed) return;
      if (diff.binary || diff.truncated) return onUnsupported();
      let saved = content;
      const draftKey = `brisa.draft:${file}`;
      const draft = JSON.parse(localStorage.getItem(draftKey) ?? "null") as { base: string; text: string } | null;
      if (draft) saved = draft.base;
      let timer: number | undefined;
      let queue = Promise.resolve();
      let conflict = false;
      const dirty = () => editor.text() !== saved;
      const keepDraft = () => {
        try {
          if (dirty() && setting("files.autoSave") === "off") {
            localStorage.setItem(draftKey, JSON.stringify({ base: saved, text: editor.text() }));
          } else if (!dirty()) localStorage.removeItem(draftKey);
        } catch {
          setError("This file is too large to keep unsaved. Save it with ⌘S.");
        }
      };
      const format = async (asked: boolean) => {
        const before = editor.text();
        try {
          const after = await formatText(root, file, before);
          if (after === null) {
            if (asked) setError("Prettier is not pinned in brisa.json, or does not support this file type.");
            return;
          }
          if (after !== before && editor.text() === before) editor.edit(after);
          setError("");
        } catch (e) {
          setError(String(e));
        }
      };
      const write = async (explicit: boolean) => {
        clearTimeout(timer);
        if (explicit && setting("editor.formatOnSave")) await format(false);
        const text = editor.text();
        if (text === saved) return;
        const disk = await readFile(file).catch(() => null);
        if (disk === null && !explicit) return;
        if (disk !== null && disk !== saved && disk !== text) {
          if (conflict && !explicit) return;
          conflict = true;
          const overwrite = await ask(`${baseName(file)} changed on disk. Overwrite it with your version?`, { kind: "warning" });
          if (!overwrite) return;
        }
        await writeFile(file, text);
        saved = text;
        conflict = false;
        setError("");
        keepDraft();
      };
      const save = (explicit = false) => {
        if (!explicit && setting("files.autoSave") === "off") return;
        queue = queue.then(() => write(explicit)).catch((e) => setError(String(e)));
      };
      const schedule = () => {
        clearTimeout(timer);
        if (setting("files.autoSave") === "afterDelay") timer = window.setTimeout(save, setting("files.autoSaveDelay"));
      };

      const editor = createEditor(host.current!, {
        root,
        path: file,
        content,
        original: originalText(content, diff.hunks),
        requests: NO_REQUESTS,
        onSave: () => save(true),
        onFormat: () => void queue.then(() => format(true)),
        onChange: () => {
          keepDraft();
          schedule();
        },
        onBlur: () => save(),
        onCursor: () => {},
        onNavigate: ({ path: target, line, column, length }) => openFile(target, { line, column, length }),
        onSymbol: setSymbol,
        onEnvironment: (env) => setEnvironment(file, env),
        onLink: openPreview,
      });
      focus.current = () => editor.focus();
      if (draft) editor.edit(draft.text);

      const reload = async () => {
        const disk = await readFile(file).catch(() => null);
        if (disk === null || disk === saved || dirty()) return;
        saved = disk;
        editor.replace(disk);
      };
      const unfollow = onSettings(() => {
        if (dirty()) schedule();
        keepDraft();
      });
      const onBlur = () => save();
      window.addEventListener("brisa:fs", reload);
      window.addEventListener("blur", onBlur);
      cleanup = () => {
        window.removeEventListener("brisa:fs", reload);
        window.removeEventListener("blur", onBlur);
        unfollow();
        save();
        editor.destroy();
      };
    }, (e) => setError(String(e)));
    return () => {
      disposed = true;
      try {
        cleanup();
      } catch (e) {
        console.error(e);
      }
    };
  }, [root, path, file]);

  return (
    <>
      {error && <div className="center error">{error}</div>}
      <div ref={host} className="diff-editor" />
      {symbol && (
        <SymbolPopups
          root={root}
          popup={symbol}
          onOpen={openFile}
          onClose={() => {
            setSymbol(undefined);
            focus.current();
          }}
        />
      )}
    </>
  );
}
