import { ask } from "@tauri-apps/plugin-dialog";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { readBytes, readFile, writeFile } from "../backend";
import { createEditor } from "../editor/setup";
import { closeTypes } from "../editor/typescript";
import { baseName, pin, useProject, type Position } from "../project";
import type { Flush } from "../temp";
import { onSettings, setting } from "../settings/store";

type Params = { path: string; cursor?: number; goto?: Position; preview?: boolean };

const IMAGES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
};

export function EditorCard(props: IDockviewPanelProps<Params>) {
  const { persist } = useProject();
  const type = IMAGES[props.params.path.split(".").pop()!.toLowerCase()];
  // SVG is edited as text; other image types are shown.
  const view = type && type !== "image/svg+xml"
    ? <ImageView path={props.params.path} type={type} />
    : <TextEditor {...props} />;
  // Clicking into a preview keeps it.
  return <div className="fill" onPointerDownCapture={() => pin(props.containerApi.getPanel(props.api.id)) && persist()}>{view}</div>;
}

function ImageView({ path, type }: { path: string; type: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let created = "";
    readBytes(path).then((bytes) => setUrl((created = URL.createObjectURL(new Blob([bytes], { type })))));
    return () => URL.revokeObjectURL(created);
  }, [path, type]);
  return <div className="image">{url && <img src={url} alt={baseName(path)} />}</div>;
}

/**
 * Saves like WebStorm: ⌘S, and automatically after a pause or on focus loss.
 * A file changed on disk is reloaded if untouched here, and never overwritten without asking.
 */
function TextEditor({ api, containerApi, params }: IDockviewPanelProps<Params>) {
  const { root, setCursor, setEnvironment, persist, openFile, openPreview } = useProject();
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const path = params.path;
    let disposed = false;
    let cleanup = () => {};

    readFile(path).then((content) => {
      if (disposed) return;
      let saved = content;
      // With auto save off, unsaved text outlives the tab and the app.
      const draftKey = `brisa.draft:${path}`;
      const draft = JSON.parse(localStorage.getItem(draftKey) ?? "null") as { base: string; text: string } | null;
      // If the file changed meanwhile, saving the draft asks before overwriting it.
      if (draft) saved = draft.base;
      let conflict = false;
      let timer: number | undefined;
      let queue = Promise.resolve();

      const dirty = () => editor.text() !== saved;
      const retitle = () => api.setTitle(dirty() ? `${baseName(path)} •` : baseName(path));
      const keepDraft = () => {
        try {
          if (dirty() && setting("files.autoSave") === "off") {
            localStorage.setItem(draftKey, JSON.stringify({ base: saved, text: editor.text() }));
          } else if (!dirty()) localStorage.removeItem(draftKey);
        } catch {
          setError("This file is too large to keep unsaved. Save it with ⌘S.");
        }
      };

      const write = async (explicit: boolean) => {
        clearTimeout(timer);
        const text = editor.text();
        if (text === saved) return;
        const disk = await readFile(path).catch(() => null);
        // A deleted file comes back only when asked to with ⌘S, never by itself.
        if (disk === null && !explicit) return;
        if (disk !== null && disk !== saved && disk !== text) {
          // Autosave stays quiet after a refused overwrite; ⌘S asks again.
          if (conflict && !explicit) return;
          conflict = true;
          const overwrite = await ask(`${baseName(path)} changed on disk. Overwrite it with your version?`, {
            kind: "warning",
          });
          if (!overwrite) return;
        }
        await writeFile(path, text);
        saved = text;
        conflict = false;
        setError("");
        retitle();
        keepDraft();
      };
      // One save at a time, so two triggers cannot race.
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
        path,
        content,
        cursor: params.cursor,
        onSave: () => save(true),
        onChange: () => {
          // A reload from disk also changes the text, and leaves a preview as it is.
          if (dirty() && pin(containerApi.getPanel(api.id))) persist();
          retitle();
          keepDraft();
          schedule();
        },
        onBlur: () => save(),
        onNavigate: ({ path: target, line, column }) => openFile(target, { line, column }),
        onEnvironment: (env) => setEnvironment(path, env),
        onLink: openPreview,
        onCursor: (line, column, offset) => {
          setCursor(path, `${line}:${column}`);
          api.updateParameters({ path, cursor: offset });
          persist();
        },
      });

      const reload = async () => {
        const disk = await readFile(path).catch(() => null);
        if (disk === null || disk === saved || dirty()) return;
        saved = disk;
        editor.replace(disk);
        retitle();
      };
      if (draft) editor.edit(draft.text);
      const unfollow = onSettings(() => {
        if (dirty()) schedule();
        keepDraft();
      });
      const onBlur = () => save();
      // Save now and report back, before the project folder moves.
      const onFlush = (e: Event) => {
        const { root: flushed, writes } = (e as CustomEvent<Flush>).detail;
        if (flushed !== root) return;
        save(true);
        const written = queue.then(() => {
          if (dirty()) throw new Error(`${baseName(path)} is not saved`);
        });
        writes.push(written);
      };
      window.addEventListener("brisa:flush", onFlush);
      window.addEventListener("brisa:fs", reload);
      window.addEventListener("blur", onBlur);
      // A card that is just coming to the front is still hidden, where focus does not stick.
      let frame = 0;
      const focusSoon = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => api.isActive && editor.focus());
        });
      };
      const active = api.onDidActiveChange((e) => e.isActive && (editor.focus(), focusSoon()));
      if (api.isActive) editor.focus();
      // Go to definition and the searches: a position to jump to, on open or on an already open file.
      const goTo = ({ line, column, length }: Position) => {
        editor.goTo(line, column, length);
        focusSoon();
      };
      if (params.goto) goTo(params.goto);
      // A preview from the tree leaves the focus there.
      else if (api.isActive && !params.preview) focusSoon();
      const jump = api.onDidParametersChange((p: Partial<Params>) => p.goto && goTo(p.goto));

      cleanup = () => {
        window.removeEventListener("brisa:fs", reload);
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("brisa:flush", onFlush);
        unfollow();
        active.dispose();
        jump.dispose();
        cancelAnimationFrame(frame);
        closeTypes(root, path);
        save();
        editor.destroy();
      };
    }, (e) => setError(String(e)));

    return () => {
      disposed = true;
      cleanup();
    };
  }, [params.path]);

  return (
    <>
      {error && <div className="center error">{error}</div>}
      <div ref={host} className="fill" />
    </>
  );
}
