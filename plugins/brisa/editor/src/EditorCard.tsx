import { ask } from "@brisa/parts/dialog";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ArchiveView } from "@brisa/parts/archive/ArchiveView";
import { isArchive } from "@brisa/parts/archive/tree";
import { isZip, markZip } from "@brisa/parts/archive/zip";
import { ZipCard } from "@brisa/parts/archive/ZipCard";
import { archiveIsZip, readBytes, readFile, recoveryClear, recoveryHold, writeFile } from "@brisa/parts/backend";
import { projectBusy } from "@brisa/parts/jobs";
import { later } from "@brisa/parts/later";
import { bufferChanged, buffers } from "@brisa/parts/editor/buffers";
import { cachedText, forgetText, keepText } from "@brisa/parts/editor/fileCache";
import { formatEditor } from "@brisa/parts/editor/formatters";
import { createEditor } from "@brisa/parts/editor/setup";
import { SymbolPopups } from "@brisa/parts/editor/SymbolPopups";
import { EditorError } from "@brisa/parts/cards/EditorError";
import { Unreadable } from "./Unreadable";
import { headText } from "@brisa/parts/git/base";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { EnvironmentBar } from "@brisa/parts/http/EnvironmentBar";
import { isHttpFile } from "@brisa/parts/http/parse";
import { asCurl, runRequest, update } from "@brisa/parts/http/store";
import { closeTypes, type Location, type SymbolPopup } from "@brisa/parts/editor/typescript";
import { imageType } from "@brisa/parts/images";
import { MarkdownPreview } from "@brisa/parts/markdown/MarkdownPreview";
import { ModeBar, useMode, type Mode } from "@brisa/parts/markdown/modes";
import { isMarkdown } from "@brisa/parts/markdown/render";
import { baseName, loading, pin, useProject, type Position } from "@brisa/parts/project";
import { isWorkflow } from "@brisa/parts/workflows";
import { WorkflowHistory } from "@brisa/parts/cards/WorkflowHistory";
import { within } from "@brisa/parts/rename";
import type { Flush } from "@brisa/parts/temp";
import { useOffer } from "@brisa/parts/plugins/Offer";
import { shortOf, tellEditors, tellSaved } from "@brisa/parts/plugins/host/editor";
import { through } from "@brisa/parts/plugins/host/hooks";
import { SlotOf } from "@brisa/parts/plugins/host/kit";
import { formatsOnSave, whenFormats } from "@brisa/parts/plugins/format";
import { useSlotted } from "@brisa/parts/plugins/host/window";
import { isOn, onPlugin, turnOn, useOn } from "@brisa/parts/plugins/store";
import { onSettings, setting } from "@brisa/parts/settings/store";
import { K, isMod } from "@brisa/parts/keys";
import { savedFile } from "@brisa/parts/lsp/session";
import { placesOf } from "@brisa/parts/navigation";

type Params = { path: string; cursor?: number; goto?: Position; preview?: boolean; split?: boolean; splitCursor?: number };

/**
 * An editor costs 50 to 100 ms to build, and a project comes back with all its tabs. Those behind another tab are
 * built when they are shown, or one by one once the project is on screen. Unsaved text and archives do not wait.
 */
export function EditorCard(props: IDockviewPanelProps<Params>) {
  const { api, params } = props;
  const [ready, setReady] = useState(() => api.isVisible || !!params.goto || isArchive(params.path) || localStorage.getItem(`brisa.draft:${params.path}`) !== null);
  useEffect(() => {
    if (ready) return;
    const show = () => setReady(true);
    if (api.isVisible) return show();
    const cancel = later(show);
    const shown = api.onDidVisibilityChange((e) => e.isVisible && show());
    const asked = api.onDidParametersChange((p: Partial<Params>) => p.goto && show());
    return () => {
      cancel();
      shown.dispose();
      asked.dispose();
    };
  }, [ready, api]);
  return ready ? <FileCard {...props} /> : <div className="fill" />;
}

function FileCard(props: IDockviewPanelProps<Params>) {
  const { root, persist } = useProject();
  const type = imageType(props.params.path);
  const shown = type && type !== "image/svg+xml";
  // A zip can have any name, so a file that is not known as an archive is checked by its first bytes.
  const sniff = !isArchive(props.params.path) && !shown;
  const [zip, setZip] = useState<boolean>();
  useEffect(() => {
    if (sniff) archiveIsZip(props.params.path).then((yes) => (yes && markZip(props.params.path), setZip(yes)), () => setZip(false));
  }, [props.params.path]);
  const offer = useOffer(props.params.path);
  const archives = useOn("archives");
  // What reads the file is part of its editor, so a new one is made when that goes on or off.
  const readers = [useOn("typescript"), useOn("css-classes"), useOn("http"), useOn("markdown")].join();
  // SVG is edited as text; other image types are shown.
  const view = sniff && zip === undefined
    ? null
    : !archives && (zip || isArchive(props.params.path))
    ? <div className="center no-panels">Zip and Tar is turned off<button className="primary" onClick={() => turnOn("archives")}>Turn It On</button></div>
    : isZip(root) && isArchive(props.params.path)
    ? <div className="center">An archive inside a zip is not opened</div>
    : isZip(props.params.path) || zip
    ? <ZipCard path={props.params.path} api={props.api} />
    : isArchive(props.params.path)
    ? <ArchiveView path={props.params.path} />
    : type && type !== "image/svg+xml"
    ? <ImageView path={props.params.path} type={type} />
    : <TextEditor key={readers} {...props} />;
  // Clicking into a preview keeps it.
  return (
    <div className={offer ? "fill offered" : "fill"} onPointerDownCapture={() => pin(props.containerApi.getPanel(props.api.id)) && persist()}>
      {offer}
      {view}
    </div>
  );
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
  const http = useOn("http");
  const { root, setEnvironment, persist, openFile, openPreview, showResponses } = useProject();
  /** Saving a file of a zip only keeps it in memory, so that needs no asking: each pause in typing is a step to undo. */
  const inZip = isZip(root);
  const host = useRef<HTMLDivElement>(null);
  const secondHost = useRef<HTMLDivElement>(null);
  const secondBadge = useRef<HTMLDivElement>(null);
  /** Opens the second pane of a split view next to the editor; returns what closes it. Unset until there is an editor. */
  const [openSecond, setOpenSecond] = useState<() => () => void>();
  const [error, setError] = useState("");
  /** Why there is no editor at all. */
  const [unreadable, setUnreadable] = useState("");
  const [symbol, setSymbol] = useState<SymbolPopup>();
  const [menu, setMenu] = useState<MenuAt>();
  const markdown = useOn("markdown") && isMarkdown(params.path);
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

    // A file opened before shows at once, and is compared with the disk below.
    const known = isZip(root) ? undefined : cachedText(path);
    (known === undefined ? readFile(path) : Promise.resolve(known)).then((content) => {
      if (disposed) return;
      let saved = content;
      if (!inZip) keepText(path, content);
      // With auto save off, unsaved text outlives the tab and the app.
      const draftKey = `brisa.draft:${path}`;
      const draft = JSON.parse(localStorage.getItem(draftKey) ?? "null") as { base: string; text: string } | null;
      // If the file changed meanwhile, saving the draft asks before overwriting it.
      if (draft) saved = draft.base;
      let conflict = false;
      let timer: number | undefined;
      let queue = Promise.resolve();
      let changed: number | undefined;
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
      let holding = Promise.resolve();
      /** Hands the text to the core, which writes it if Brisa quits. With `copy` a crash does not lose it either. */
      const hold = (copy: boolean) => {
        // With auto save off the draft already does this. A zip keeps its own drafts.
        if (inZip || setting("files.autoSave") === "off" || due === undefined) return;
        const text = editor.text();
        if (text === saved) return;
        const base = saved;
        holding = holding.then(() => recoveryHold(root, path, base, text, copy)).catch((e) => setError(`Could not keep a recovery copy: ${e}`));
      };
      // A fixed time after the first edit since the last copy, so typing on does not put it off.
      const copySoon = () => {
        copying ??= window.setTimeout(() => {
          copying = undefined;
          hold(true);
        }, Number(setting("files.recoveryDelay")) * 1000);
      };
      const onDisk = () => {
        clearTimeout(copying);
        copying = undefined;
        if (due === undefined) return;
        due = undefined;
        // After the copies still on their way.
        holding = holding.then(() => recoveryClear(path)).catch(() => {});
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

      // Replaces the text with the formatted one. A failure is shown, never skipped.
      const format = async (asked: boolean, target = editor) => {
        const error = await formatEditor(target, root, path, asked);
        if (error !== undefined) setError(error);
      };

      const write = async (explicit: boolean) => {
        clearTimeout(timer);
        if (explicit && !inZip && formatsOnSave(root, path)) await format(false);
        let text = editor.text();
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
        const typed = text;
        await through(root, "files.write", (_, given) => writeFile(path, (text = given)), shortOf(root, path), text);
        // A plugin wrote something else, which the editor then shows.
        if (text !== typed && editor.text() === typed) editor.edit(text, true);
        savedFile(root, path);
        tellSaved(root, path);
        saved = text;
        if (!inZip) keepText(path, text);
        // What was typed during the write is still only in memory.
        if (!dirty()) onDisk();
        conflict = false;
        setError("");
        retitle();
        keepDraft();
      };
      // One save at a time, so two triggers cannot race.
      const save = (explicit = false) => {
        if (!explicit && !inZip && setting("files.autoSave") === "off") return;
        queue = queue.then(() => write(explicit)).catch((e) => setError(String(e)));
      };

      /** A pause in typing: the edit stays in memory until it is due, or goes to disk now for a running task. */
      const settle = () => {
        const held = Number(setting("files.writeDelay")) > 0 && !(setting("files.writeForTasks") && projectBusy(root));
        const wait = held ? (due ?? 0) - Date.now() : 0;
        if (wait <= 0) save();
        else {
          hold(false);
          timer = window.setTimeout(save, wait);
        }
      };

      const schedule = () => {
        clearTimeout(timer);
        if (inZip) timer = window.setTimeout(save, 500);
        else if (setting("files.autoSave") === "afterDelay") timer = window.setTimeout(settle, setting("files.autoSaveDelay"));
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

      let second: ReturnType<typeof createEditor> | undefined;
      /** The pane that had the focus last: jumps, Reformat and the focus go there. */
      let inSecond = false;
      const current = () => (inSecond && second ? second : editor);

      // Both panes of a split view are made with these.
      const options = {
        requests: {
          run,
          menu: (x: number, y: number, line: number) =>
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
        onSave: () => save(true),
        onFormat: () => {
          whenFormats(root, path, () => void queue.then(() => format(true, current())));
        },
        // Each of these turns the whole document into a string, so they wait for a short pause in the typing.
        onChange: () => {
          clearTimeout(changed);
          changed = window.setTimeout(() => {
            bufferChanged(path);
            if (markdown) setSource(editor.text());
            // A reload from disk also changes the text, and leaves a preview as it is.
            if (dirty() && pin(containerApi.getPanel(api.id))) persist();
            retitle();
            keepDraft();
            if (inZip) return;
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
        onNavigate: ({ path: target, line, column, length }: Location) => openFile(target, { line, column, length }),
        onSymbol: setSymbol,
        onEnvironment: (env: string) => setEnvironment(path, env),
        onLink: openPreview,
      };
      /** Every arrow key reports here: the badge and the saved position follow one frame or a pause later. */
      const follow = (where: RefObject<HTMLDivElement | null>, name: "cursor" | "splitCursor") => {
        const timers = { shown: 0, moved: 0 };
        const onCursor = (line: number, column: number, offset: number, selected: number) => {
          // An edit in the other pane also moves this caret, which is not a place someone went to.
          if (inSecond === (name === "splitCursor")) placesOf(root).visit({ path, line, column });
          cancelAnimationFrame(timers.shown);
          timers.shown = requestAnimationFrame(() => {
            if (where.current) where.current.textContent = selected ? `${line}:${column} (${selected} selected)` : `${line}:${column}`;
          });
          clearTimeout(timers.moved);
          timers.moved = window.setTimeout(() => {
            api.updateParameters({ path, [name]: offset });
            persist();
          }, 300);
        };
        const stop = () => {
          cancelAnimationFrame(timers.shown);
          clearTimeout(timers.moved);
        };
        return { onCursor, stop };
      };
      const first = follow(badge, "cursor");
      const editor = createEditor(host.current!, { ...options, cursor: params.cursor, onCursor: first.onCursor });
      editor.view.dom.addEventListener("focusin", () => (inSecond = false));

      // The second pane of a split view: the same editor on the same text. Saving, the buffer and the
      // undo history stay with the first one, which gets every edit made here.
      const showSecond = () => {
        const saved = api.getParameters<Params>().splitCursor;
        const { onCursor, stop } = follow(secondBadge, "splitCursor");
        const opened = createEditor(secondHost.current!, {
          ...options,
          content: editor.text(),
          cursor: saved ?? editor.view.state.selection.main.head,
          onChange: () => {},
          onCursor,
          owner: editor.view,
        });
        // Just split: it starts at the same place.
        if (saved === undefined) opened.view.dispatch({ effects: editor.view.scrollSnapshot() });
        opened.view.dom.addEventListener("focusin", () => (inSecond = true));
        if (base !== undefined) opened.setBase(base);
        second = opened;
        return () => {
          const focused = inSecond;
          second = undefined;
          inSecond = false;
          stop();
          opened.destroy();
          if (focused && api.isActive && !disposed) editor.focus();
        };
      };
      setOpenSecond(() => showSecond);

      const reload = async () => {
        const disk = await readFile(path).catch(() => null);
        if (disk === null || disk === saved || dirty()) return;
        saved = disk;
        if (!inZip) keepText(path, disk);
        editor.replace(disk);
        second?.setEndings(disk);
        if (markdown) setSource(editor.text());
        retitle();
      };
      if (known !== undefined) {
        readFile(path).then(reload, (e) => {
          forgetText(path);
          if (!disposed && !dirty()) setUnreadable(String(e));
        });
      }
      // The gutter markers compare with git HEAD. HEAD's text is the file on disk with the diff taken back out,
      // so no new command is needed; it is read again whenever files change.
      let marking = 0;
      let base: string | null | undefined;
      const setBase = (text: string | null) => {
        base = text;
        editor.setBase(text);
        second?.setBase(text);
      };
      /** Files changed while this tab was hidden: it asks git once it shows. */
      let stale = false;
      const refreshBase = async (event?: Event) => {
        if (inZip) return;
        if (!isOn("git")) return setBase(null);
        // Every open tab reading its file and diff after every save kept the machine busy just as the next words were typed.
        if (!api.isVisible) return void (stale = true);
        stale = false;
        const turn = ++marking;
        const text = await headText(root, path, event).catch(() => null);
        if (turn === marking) setBase(text);
      };
      void refreshBase();
      window.addEventListener("brisa:fs", refreshBase);
      if (draft) editor.edit(draft.text);
      if (markdown) setSource(editor.text());
      // The layout may come back with the mark of edits that were still unsaved then.
      retitle();
      if (place.current) place.current.onclick = () => save(true);
      actions.current = { focus: () => current().focus(), save };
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
        edit: (text) => editor.edit(text),
        view: () => current().view,
        dirty,
        save: async () => {
          save(true);
          await queue;
        },
        format: () => format(true, current()),
        settled: () => queue,
        reload: async () => {
          clearTimeout(timer);
          // A write under way would come after, and put the old text back.
          await queue;
          const disk = await readFile(path);
          if (disposed) return;
          saved = disk;
          conflict = false;
          if (!inZip) keepText(path, disk);
          editor.replace(disk);
          second?.setEndings(disk);
          if (markdown) setSource(editor.text());
          clearTimeout(timer);
          onDisk();
          setError("");
          retitle();
          keepDraft();
        },
      });
      if (!inZip) tellEditors({ root, path, kind: "open" });
      const unfollow = onSettings(() => {
        if (dirty()) schedule();
        keepDraft();
      });
      const unfollowGit = onPlugin("git", () => void refreshBase());
      const onBlur = () => save();
      // Save now and report back, before the project folder moves.
      const onFlush = (e: Event) => {
        const { root: flushed, writes, moving, quitting, quiet } = (e as CustomEvent<Flush>).detail;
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
        // Only what auto save would write, and nothing waits for an answer.
        if (quiet) {
          save();
          writes.push(queue);
          return;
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
          frame = requestAnimationFrame(() => api.isActive && current().focus());
        });
      };
      const restoreScroll = () => {
        editor.restoreScroll();
        second?.restoreScroll();
      };
      let restoring = 0;
      const restoreSoon = () => {
        cancelAnimationFrame(restoring);
        restoring = requestAnimationFrame(restoreScroll);
      };
      const active = api.onDidActiveChange((e) => {
        if (!e.isActive) return;
        // While a view loads, many cards are active for a moment. Reading the layout or focusing now
        // forces it again each time (it was most of a switch), so it waits for the final state.
        if (loading.on) {
          focusSoon();
          restoreSoon();
          return;
        }
        restoreScroll();
        current().focus();
        focusSoon();
        // The card may only be laid out a frame later.
        restoreSoon();
      });
      const visible = api.onDidVisibilityChange((e) => {
        if (!e.isVisible) return;
        restoreSoon();
        if (stale) void refreshBase();
      });
      if (api.isActive) current().focus();
      // Go to definition and the searches: a position to jump to, on open or on an already open file.
      const goTo = ({ line, column, length }: Position) => {
        const jumpThere = () => {
          // The card was just brought up, and putting its old position back would undo the jump.
          cancelAnimationFrame(restoring);
          current().goTo(line, column, length);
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
        unfollowGit();
        active.dispose();
        visible.dispose();
        jump.dispose();
        cancelAnimationFrame(frame);
        cancelAnimationFrame(restoring);
        clearTimeout(ticking);
        clearTimeout(copying);
        first.stop();
        // The draft of the last keys still has to be kept.
        if (changed !== undefined) {
          clearTimeout(changed);
          keepDraft();
        }
        buffers.delete(path);
        if (!inZip) tellEditors({ root, path, kind: "close" });
        closeTypes(root, path);
        save();
        editor.destroy();
        setOpenSecond(undefined);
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

  // Splitting leaves the first editor alone, so its scroll, folds and undo history stay.
  useEffect(() => {
    if (params.split && openSecond) return openSecond();
  }, [params.split, openSecond]);

  const switchMode = (next: Mode) => {
    // A hidden editor must not keep taking the keys.
    if (next === "preview") {
      (document.activeElement as HTMLElement | null)?.blur();
      actions.current?.save();
    }
    choose(next);
    if (next !== "preview") requestAnimationFrame(() => actions.current?.focus());
  };

  const slotted = useSlotted(root, "editor.top", "editor.bottom");
  const about = useMemo(() => ({ path: shortOf(root, params.path) }), [root, params.path]);
  const missing = unreadable && <Unreadable reason={unreadable} path={params.path} inZip={inZip} />;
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
        {http && <EnvironmentBar root={root} path={params.path} />}
        <div ref={host} className="http-source" />
        {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      </div>
    );
  }
  if (!markdown) {
    const editor = (
      <div className={slotted ? "fill editor-wrap slotted" : "fill editor-wrap"}>
        {!missing && failure}
        <SlotOf root={root} name="editor.top" data={about} />
        <div className={params.split ? "fill split-panes" : "fill"}>
          <div className={params.split ? "split-pane" : "fill editor-pane"}>
            <div ref={host} className="fill" />
            <div className="editor-status">
              <button ref={place} className="editor-place" title={K("Edits not on disk yet. Click to write them now (⌘S).")} hidden />
              <div ref={badge} className="editor-position" />
            </div>
          </div>
          {params.split && (
            <div className="split-pane split-second">
              <div ref={secondHost} className="fill" />
              <div className="editor-status">
                <div ref={secondBadge} className="editor-position" />
              </div>
            </div>
          )}
        </div>
        <SlotOf root={root} name="editor.bottom" data={about} />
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
