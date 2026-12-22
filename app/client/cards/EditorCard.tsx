import { ask } from "../dialog";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { ArchiveView } from "../archive/ArchiveView";
import { isArchive } from "../archive/tree";
import { archiveIsZip, readBytes, readFile, recoveryClear, recoverySave, writeFile } from "../backend";
import { projectBusy } from "../jobs";
import { buffers } from "../editor/buffers";
import { formatEditor } from "../editor/format";
import { createEditor } from "../editor/setup";
import { SymbolPopups } from "../editor/SymbolPopups";
import * as git from "../git/api";
import { EditorError } from "./EditorError";
import { originalText } from "../git/original";
import { ContextMenu, type MenuAt } from "../git/popups";
import { EnvironmentBar } from "../http/EnvironmentBar";
import { isHttpFile } from "../http/parse";
import { asCurl, runRequest, update } from "../http/store";
import { closeTypes, type SymbolPopup } from "../editor/typescript";
import { imageType } from "../images";
import { MarkdownPreview } from "../markdown/MarkdownPreview";
import { ModeBar, useMode, type Mode } from "../markdown/modes";
import { isMarkdown } from "../markdown/render";
import { baseName, loading, pin, useProject, type Position } from "../project";
import { isWorkflow } from "../workflows";
import { WorkflowHistory } from "./WorkflowHistory";
import { within } from "../rename";
import type { Flush } from "../temp";
import { onSettings, setting } from "../settings/store";
import { K, isMod } from "../keys";
import { savedFile } from "../lsp/session";
import { placesOf } from "../navigation";

type Params = { path: string; cursor?: number; goto?: Position; preview?: boolean };

export function EditorCard(props: IDockviewPanelProps<Params>) {
  const { persist } = useProject();
  const type = imageType(props.params.path);
  const shown = type && type !== "image/svg+xml";
  // A zip can have any name, so a file that is not known as an archive is checked by its first bytes.
  const sniff = !isArchive(props.params.path) && !shown;
  const [zip, setZip] = useState<boolean>();
  useEffect(() => {
    if (sniff) archiveIsZip(props.params.path).then(setZip, () => setZip(false));
  }, [props.params.path]);
  // SVG is edited as text; other image types are shown.
  const view = sniff && zip === undefined
    ? null
    : isArchive(props.params.path) || zip
    ? <ArchiveView path={props.params.path} />
    : type && type !== "image/svg+xml"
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
  const { root, setEnvironment, persist, openFile, openPreview, showResponses } = useProject();
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  /** Why there is no editor at all. */
  const [unreadable, setUnreadable] = useState("");
  const [symbol, setSymbol] = useState<SymbolPopup>();
  const [menu, setMenu] = useState<MenuAt>();
  const markdown = isMarkdown(params.path);
  const { mode, choose, setMode } = useMode(params.path);
  const shownMode = useRef(mode);
  shownMode.current = markdown ? mode : "edit";
  /** The editor's text, as the Markdown preview draws it. */
  const [source, setSource] = useState("");
  // Written straight into the badge: a state would draw this whole card again on every key.
  const badge = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLButtonElement>(null);
  const actions = useRef<{ focus: () => void; save: (explicit?: boolean) => void }>(null);

  useEffect(() => {
    const path = params.path;
    let disposed = false;
    let cleanup = () => {};
    setError("");
    setUnreadable("");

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
      let changed: number | undefined;
      let moved: number | undefined;
      let shown = 0;
      /** When what is only in memory goes to disk; unset while the disk has it all. */
      let due: number | undefined;
      let ticking: number | undefined;
      let copying: number | undefined;

      // Says where the text is, once a second while the disk is behind. Off the typing path.
      const showPlace = (written = false) => {
        clearTimeout(ticking);
        const it = place.current;
        if (!it) return;
        const mode = setting("files.autoSave");
        const left = due === undefined ? 0 : Math.max(0, Math.ceil((due - Date.now()) / 1000));
        const when = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} min` : `${left} s`;
        it.hidden = due === undefined && !written;
        it.textContent = due === undefined
          ? "On disk"
          : mode === "off"
          ? K("In memory · ⌘S writes it")
          : mode === "onFocusChange"
          ? "In memory · disk when you leave"
          : left > 0
          ? `In memory · disk in ${when}`
          : "In memory · disk at the next pause";
        if (due !== undefined) ticking = window.setTimeout(showPlace, 1000);
        else if (written) ticking = window.setTimeout(showPlace, 1500);
      };
      // The recovery copy follows the first edit after the last copy by a fixed time, so typing on does not put it off.
      const copySoon = () => {
        copying ??= window.setTimeout(() => {
          copying = undefined;
          if (dirty()) recoverySave(root, path, saved, editor.text()).catch((e) => setError(String(e)));
        }, Number(setting("files.recoveryDelay")) * 1000);
      };
      const onDisk = () => {
        clearTimeout(copying);
        copying = undefined;
        if (due === undefined) return;
        due = undefined;
        recoveryClear(root, path).catch(() => {});
        showPlace(true);
      };

      const dirty = () => editor.text() !== saved;
      const retitle = () => api.setTitle(dirty() ? `${baseName(path)} •` : baseName(path));
      const keepDraft = () => {
        try {
          if (dirty() && setting("files.autoSave") === "off") {
            localStorage.setItem(draftKey, JSON.stringify({ base: saved, text: editor.text() }));
          } else if (!dirty()) localStorage.removeItem(draftKey);
        } catch {
          setError(K("This file is too large to keep unsaved. Save it with ⌘S."));
        }
      };

      // Replaces the text with Prettier's. A failure is shown, never skipped.
      const format = async (asked: boolean) => {
        const error = await formatEditor(editor, root, path, asked);
        if (error !== undefined) setError(error);
      };

      const write = async (explicit: boolean) => {
        clearTimeout(timer);
        if (explicit && setting("editor.formatOnSave")) await format(false);
        const text = editor.text();
        if (text === saved) return onDisk();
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
        savedFile(root, path);
        saved = text;
        // What was typed during the write is still only in memory.
        if (!dirty()) onDisk();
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

      /** A pause in typing: the edit stays in memory until it is due, or goes to disk now for a running task. */
      const settle = () => {
        const held = Number(setting("files.writeDelay")) > 0 && !(setting("files.writeForTasks") && projectBusy(root));
        const wait = held ? (due ?? 0) - Date.now() : 0;
        if (wait <= 0) save();
        else timer = window.setTimeout(save, wait);
      };

      const schedule = () => {
        clearTimeout(timer);
        if (setting("files.autoSave") === "afterDelay") timer = window.setTimeout(settle, setting("files.autoSaveDelay"));
      };

      const run = (line: number) => {
        showResponses();
        runRequest(root, path, editor.text(), line);
      };
      const copyCurl = (line: number) =>
        asCurl(root, path, editor.text(), line).then(
          (command) => navigator.clipboard.writeText(command),
          (e) => {
            showResponses();
            update(root, { error: String(e.message ?? e), shown: undefined, tab: "body" });
          },
        );

      const editor = createEditor(host.current!, {
        requests: {
          run,
          menu: (x, y, line) =>
            setMenu({
              x,
              y,
              items: [
                { label: "Run Request", hint: K("⌘⏎"), run: () => run(line) },
                { label: "Copy as cURL", run: () => void copyCurl(line) },
              ],
            }),
        },
        root,
        path,
        content,
        cursor: params.cursor,
        onSave: () => save(true),
        onFormat: () => void queue.then(() => format(true)),
        // Each of these turns the whole document into a string, so they wait for a short pause in the typing.
        onChange: () => {
          clearTimeout(changed);
          changed = window.setTimeout(() => {
            if (markdown) setSource(editor.text());
            // A reload from disk also changes the text, and leaves a preview as it is.
            if (dirty() && pin(containerApi.getPanel(api.id))) persist();
            retitle();
            keepDraft();
            if (dirty()) {
              const first = due === undefined;
              due ??= Date.now() + Math.max(setting("files.autoSaveDelay"), Number(setting("files.writeDelay")) * 1000);
              copySoon();
              if (first) showPlace();
            } else onDisk();
          }, 150);
          schedule();
        },
        onBlur: () => save(),
        onNavigate: ({ path: target, line, column, length }) => openFile(target, { line, column, length }),
        onSymbol: setSymbol,
        onEnvironment: (env) => setEnvironment(path, env),
        onLink: openPreview,
        // Every arrow key reports here: the badge and the saved position follow one frame or a pause later.
        onCursor: (line, column, offset, selected) => {
          placesOf(root).visit({ path, line, column });
          cancelAnimationFrame(shown);
          shown = requestAnimationFrame(() => {
            if (badge.current) badge.current.textContent = selected ? `${line}:${column} (${selected} selected)` : `${line}:${column}`;
          });
          clearTimeout(moved);
          moved = window.setTimeout(() => {
            api.updateParameters({ path, cursor: offset });
            persist();
          }, 300);
        },
      });

      const reload = async () => {
        const disk = await readFile(path).catch(() => null);
        if (disk === null || disk === saved || dirty()) return;
        saved = disk;
        editor.replace(disk);
        if (markdown) setSource(editor.text());
        retitle();
      };
      // The gutter markers compare with git HEAD. HEAD's text is the file on disk with the diff taken back out,
      // so no new command is needed; it is read again whenever files change.
      let marking = 0;
      const refreshBase = async () => {
        const turn = ++marking;
        try {
          const found = await git.overview(root);
          const prefix = found ? found.top.replace(/\/$/, "") + "/" : "";
          if (!found || !path.startsWith(prefix)) return editor.setBase(null);
          const [disk, diff] = await Promise.all([readFile(path), git.workingDiff(root, path.slice(prefix.length))]);
          if (turn !== marking) return;
          editor.setBase(diff.binary || diff.truncated ? null : originalText(disk, diff.hunks));
        } catch {
          if (turn === marking) editor.setBase(null);
        }
      };
      void refreshBase();
      window.addEventListener("brisa:fs", refreshBase);
      if (draft) editor.edit(draft.text);
      if (markdown) setSource(editor.text());
      if (place.current) place.current.onclick = () => save(true);
      actions.current = { focus: () => editor.focus(), save };
      buffers.set(path, {
        root,
        text: () => editor.text(),
        apply: async (text) => {
          // Text left unsaved on purpose stays unsaved.
          const keep = dirty() && setting("files.autoSave") === "off";
          editor.edit(text);
          if (!keep) save(true);
          await queue;
        },
      });
      const unfollow = onSettings(() => {
        if (dirty()) schedule();
        keepDraft();
      });
      const onBlur = () => save();
      // Save now and report back, before the project folder moves.
      const onFlush = (e: Event) => {
        const { root: flushed, writes, moving, quitting } = (e as CustomEvent<Flush>).detail;
        if (!quitting && flushed !== root) return;
        if (moving !== undefined && !within(path, moving)) return;
        if (moving !== undefined || quitting) {
          // The draft moves with the file and outlives the app, so nothing has to be written.
          if (setting("files.autoSave") === "off") {
            if (dirty() && !localStorage.getItem(draftKey)) {
              writes.push(Promise.reject(new Error(K(`Save ${baseName(path)} with ⌘S first`))));
            }
            return;
          }
        }
        // Quitting never brings back a deleted file or overwrites one after you said no.
        save(!quitting);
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
      const active = api.onDidActiveChange((e) => {
        if (!e.isActive) return;
        // While a view loads, many cards are active for a moment. Reading the layout or focusing now
        // forces it again each time (it was most of a switch), so it waits for the final state.
        if (loading.on) {
          focusSoon();
          requestAnimationFrame(() => editor.restoreScroll());
          return;
        }
        editor.restoreScroll();
        editor.focus();
        focusSoon();
        // The card may only be laid out a frame later.
        requestAnimationFrame(() => editor.restoreScroll());
      });
      const visible = api.onDidVisibilityChange((e) => e.isVisible && requestAnimationFrame(() => editor.restoreScroll()));
      if (api.isActive) editor.focus();
      // Go to definition and the searches: a position to jump to, on open or on an already open file.
      const goTo = ({ line, column, length }: Position) => {
        const jumpThere = () => {
          editor.goTo(line, column, length);
          focusSoon();
        };
        if (shownMode.current !== "preview") return jumpThere();
        // A place in the text needs the text in sight, this once.
        setMode("edit");
        frame = requestAnimationFrame(() => (frame = requestAnimationFrame(jumpThere)));
      };
      if (params.goto) goTo(params.goto);
      // A preview from the tree leaves the focus there.
      else if (api.isActive && !params.preview) focusSoon();
      const jump = api.onDidParametersChange((p: Partial<Params>) => p.goto && goTo(p.goto));

      cleanup = () => {
        window.removeEventListener("brisa:fs", reload);
        window.removeEventListener("brisa:fs", refreshBase);
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("brisa:flush", onFlush);
        unfollow();
        active.dispose();
        visible.dispose();
        jump.dispose();
        cancelAnimationFrame(frame);
        cancelAnimationFrame(shown);
        clearTimeout(moved);
        clearTimeout(ticking);
        clearTimeout(copying);
        // The draft of the last keys still has to be kept.
        if (changed !== undefined) {
          clearTimeout(changed);
          keepDraft();
        }
        buffers.delete(path);
        closeTypes(root, path);
        save();
        editor.destroy();
      };
    }, (e) => {
      if (!disposed) setUnreadable(String(e));
    });

    return () => {
      disposed = true;
      try {
        cleanup();
      } catch (e) {
        console.error(e);
      }
    };
  }, [params.path]);

  const switchMode = (next: Mode) => {
    // A hidden editor must not keep taking the keys.
    if (next === "preview") {
      (document.activeElement as HTMLElement | null)?.blur();
      actions.current?.save();
    }
    choose(next);
    if (next !== "preview") requestAnimationFrame(() => actions.current?.focus());
  };

  const missing = unreadable && <div className="center error">{unreadable}</div>;
  const failure = missing || (error && <EditorError text={error} onClose={() => setError("")} />);
  const popups = symbol && (
    <SymbolPopups
      root={root}
      popup={symbol}
      onOpen={openFile}
      onClose={() => {
        setSymbol(undefined);
        actions.current?.focus();
      }}
    />
  );
  if (isHttpFile(params.path)) {
    return (
      <div className="fill http-file">
        {failure}
        <EnvironmentBar root={root} path={params.path} />
        <div ref={host} className="http-source" />
        {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      </div>
    );
  }
  if (!markdown) {
    const editor = (
      <div className="fill editor-wrap">
        {!missing && failure}
        <div ref={host} className="fill" />
        <div className="editor-status">
          <button ref={place} className="editor-place" title={K("Edits not on disk yet. Click to write them now (⌘S).")} hidden />
          <div ref={badge} className="editor-position" />
        </div>
      </div>
    );
    // A workflow file shares its card with the history of its runs.
    return (
      <>
        {missing}
        {isWorkflow(root, params.path)
          ? (
            <div className="fill wf-split">
              {editor}
              <WorkflowHistory root={root} path={params.path} dock={containerApi} />
            </div>
          )
          : editor}
        {popups}
      </>
    );
  }
  return (
    <div
      className="fill markdown"
      onKeyDown={(e) => {
        // The editor handles its own ⌘S; this one is for the preview.
        if (!e.defaultPrevented && isMod(e) && e.key === "s") {
          e.preventDefault();
          actions.current?.save(true);
        }
      }}
    >
      {failure}
      {popups}
      <ModeBar mode={mode} onChange={switchMode} />
      {/* Not the mode as a class: `.preview` is the Web Preview card. */}
      <div className={mode === "split" ? "markdown-panes split" : "markdown-panes"}>
        <div ref={host} hidden={mode === "preview"} />
        {mode !== "edit" && <MarkdownPreview path={params.path} source={source} />}
      </div>
    </div>
  );
}
