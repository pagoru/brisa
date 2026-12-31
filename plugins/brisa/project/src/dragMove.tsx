/** Moving files and folders in the Project card by dragging them onto a folder, with undo. */
import { ask, message } from "@brisa/parts/dialog";
import type { DockviewApi } from "dockview-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { copyPaths, movePaths, planCopy, planMove, readDir, trashOutside } from "@brisa/parts/backend";
import { copied, copyName, dragSet, inverse, named, refusal, type Move } from "@brisa/parts/move";
import { baseName } from "@brisa/parts/project";
import { renameExpanded, renameStored, renameTabs, within, type Renamed } from "@brisa/parts/rename";
import { renameFolder } from "@brisa/parts/find/folder";
import { flushEditors } from "@brisa/parts/temp";
import { isOpen, setOpen } from "./treeKeys";
import { isZip } from "@brisa/parts/archive/zip";

/** Rows of closed folders, to draw again once one is opened from outside. Filled by the folder rows. */
export const redraws = new Map<string, () => void>();

type Answer = "replace" | "keep" | "skip" | "cancel";
type Conflict = { name: string; more: boolean; resolve: (answer: { answer: Answer; all: boolean }) => void };

type Options = {
  root: string;
  /** The folder in the first row, where a drop on empty space goes. */
  top: string;
  expanded: Set<string>;
  persist: () => void;
  containerApi: DockviewApi;
  tree: RefObject<HTMLDivElement | null>;
  selection: Set<string>;
  select: (paths: string[]) => void;
};

/** A moved folder with more files than this is confirmed first. */
const BIG = 200;
const HOVER_OPENS = 700;

/** The name of a file from anywhere: outside the project, Windows writes paths with backslashes. */
export const nameOf = (path: string) => baseName(path.replaceAll("\\", "/"));
const dirname = (path: string) => path.slice(0, path.lastIndexOf("/"));

export function useMoveFiles(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const [conflict, setConflict] = useState<Conflict>();
  const [toast, setToast] = useState<{ text: string; undo: boolean }>();
  const toastTimer = useRef<number>(0);
  const history = useRef<Move[][]>([]);

  const say = (text: string, undo = false) => {
    setToast({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(undefined), 8000);
  };

  /** What follows moved files: tabs, saved views, open folders and drafts. */
  const follow = (moves: Move[]) => {
    const { root, expanded, containerApi } = latest.current;
    for (const { from, to } of moves) {
      renameStored(from, to);
      renameFolder(from, to);
      renameExpanded(expanded, from, to);
      renameTabs(containerApi, from, to);
      window.dispatchEvent(new CustomEvent<Renamed>("brisa:renamed", { detail: { root, from, to } }));
    }
    latest.current.persist();
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
  };

  const choose = (name: string, more: boolean) =>
    new Promise<{ answer: Answer; all: boolean }>((resolve) => setConflict({ name, more, resolve }));

  /** `move` moves inside the project; `copy` copies from anywhere; `cut` copies from outside, then trashes the originals. */
  const run = async (items: string[], folder: string, mode: "move" | "copy" | "cut" = "move", name?: string) => {
    const { root, top, expanded, persist, select } = latest.current;
    const verb = mode === "copy" ? "Copy" : "Move";
    try {
      const plan = await (mode === "move" ? planMove : planCopy)(root, items, folder);
      // Under its own name a folder still merges with one that is there. Under another, it goes as a whole.
      if (name && (name !== nameOf(items[0]) || dirname(items[0]) === folder)) {
        const move = named(items[0], folder, name, new Set((await readDir(folder)).map((e) => e.name)), mode !== "move");
        plan.moves = move ? [move] : [];
        plan.merged = [];
      }
      if (!plan.moves.length) return;
      if (plan.files > BIG) {
        const names = items.map(baseName).join(", ");
        const sure = await ask(`${verb} ${plan.files.toLocaleString("en-US")} files? ${names} goes into ${baseName(folder)}.`, {
          title: verb,
          kind: "warning",
          okLabel: verb,
        });
        if (!sure) return;
      }
      const listed = new Map<string, Set<string>>();
      const final: Move[] = [];
      let all: Answer | undefined;
      let left = plan.moves.filter((m) => m.exists).length;
      const skips: string[] = [];
      let replaced = 0;
      for (const m of plan.moves) {
        if (!m.exists) {
          final.push(m);
          continue;
        }
        left--;
        let answer = all;
        if (!answer) {
          const picked = await choose(baseName(m.to), left > 0);
          if (picked.answer === "cancel") return;
          answer = picked.answer;
          if (picked.all) all = answer;
        }
        if (answer === "skip") skips.push(m.from);
        else if (answer === "replace") {
          replaced++;
          final.push({ ...m, replace: true });
        } else {
          const dir = dirname(m.to);
          const names = listed.get(dir) ?? new Set((await readDir(dir)).map((e) => e.name));
          listed.set(dir, names);
          const name = copyName(baseName(m.to), names);
          names.add(name);
          final.push({ from: m.from, to: `${dir}/${name}` });
        }
      }
      if (!final.length) return;
      try {
        if (mode === "move") {
          for (const item of items) await flushEditors(root, item);
          await movePaths(root, final, plan.merged);
        } else {
          // What was typed last may not be on disk yet.
          for (const item of items) if (within(item, root)) await flushEditors(root, item);
          await copyPaths(root, final);
          if (mode === "cut") await trashOutside(copied(items, final.map((m) => m.from), skips));
        }
      } finally {
        window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
      }
      if (mode === "move") follow(final);
      if (folder !== root || top === root) setOpen(expanded, top, folder, true);
      persist();
      const made = final.map((m) => m.to).filter((to) => dirname(to) === folder);
      select(made.length ? made : items.map((item) => `${folder}/${baseName(item)}`));
      if (mode === "move") history.current.push(inverse(final));
      const what = items.length === 1 ? baseName(items[0]) : `${items.length} items`;
      const extra = [skips.length > 0 && `${skips.length} skipped`, replaced && "replaced files are in the Trash"].filter(Boolean);
      say(`${mode === "copy" ? "Copied" : "Moved"} ${what} to ${folder === root ? baseName(root) : baseName(folder)}${extra.length ? `, ${extra.join(", ")}` : ""}`, mode === "move" && !isZip(root));
    } catch (e) {
      await message(String(e), { title: `Could not ${verb.toLowerCase()}`, kind: "error" });
    }
  };

  const undo = async () => {
    const back = history.current.pop();
    if (!back) return;
    const { root } = latest.current;
    try {
      await flushEditors(root);
      try {
        await movePaths(root, back, []);
      } finally {
        window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
      }
      follow(back);
      say("Move undone");
    } catch (e) {
      history.current.push(back);
      await message(String(e), { title: "Could not undo the move", kind: "error" });
    }
  };

  const dragging = useRef<{ stop: () => void }>(null);
  useEffect(() => () => dragging.current?.stop(), []);

  const pointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const { tree } = latest.current;
    const el = tree.current;
    const row = (e.target as Element).closest<HTMLElement>("[data-path]");
    if (e.button !== 0 || !el || !row || (e.target as Element).closest("input")) return;
    const path = row.dataset.path!;
    if (path === latest.current.top) return;
    const start = { x: e.clientX, y: e.clientY };
    let state: { items: string[]; ghost: HTMLElement; folder: string; bad: string | null; timer: number } | undefined;

    const paint = () => {
      if (!state) return;
      const { items, folder, bad } = state;
      for (const r of el.querySelectorAll<HTMLElement>("[data-path]")) {
        const p = r.dataset.path!;
        r.classList.toggle("dragging", items.some((i) => within(p, i)));
        r.classList.toggle("drop-into", !bad && !!folder && p === folder);
        r.classList.toggle("drop-bad", !!bad && !!folder && p === folder);
      }
    };

    const move = (ev: globalThis.PointerEvent) => {
      if (!state) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
        const { selection, select } = latest.current;
        const items = dragSet(selection.has(path) ? [...selection] : [path]);
        if (!selection.has(path)) select([path]);
        const ghost = document.createElement("div");
        ghost.className = "drag-ghost";
        document.body.append(ghost);
        state = { items, ghost, folder: "", bad: null, timer: 0 };
        try {
          el.setPointerCapture(ev.pointerId);
        } catch { /* the pointer is gone */ }
        el.classList.add("moving");
      }
      const s = state;
      s.ghost.style.left = `${ev.clientX + 12}px`;
      s.ghost.style.top = `${ev.clientY + 8}px`;
      const box = el.getBoundingClientRect();
      if (ev.clientY < box.top + 24) el.scrollTop -= 12;
      else if (ev.clientY > box.bottom - 24) el.scrollTop += 12;
      clearTimeout(s.timer);
      const at = document.elementFromPoint(ev.clientX, ev.clientY);
      const over = at?.closest<HTMLElement>("[data-path]");
      const { top, expanded, persist } = latest.current;
      let folder = "";
      if (over) folder = over.dataset.dir ? over.dataset.path! : dirname(over.dataset.path!);
      else if (at && el.contains(at)) folder = top;
      s.folder = folder;
      s.bad = folder ? refusal(s.items, folder) : null;
      const label = s.items.length > 1 ? `${baseName(path)} +${s.items.length - 1}` : baseName(path);
      s.ghost.textContent = s.bad ? `${label} · ${s.bad}` : label;
      s.ghost.classList.toggle("bad", !!s.bad);
      el.style.cursor = s.bad ? "not-allowed" : "grabbing";
      if (over?.dataset.dir && !s.bad && folder === over.dataset.path && !isOpen(expanded, top, folder)) {
        s.timer = window.setTimeout(() => {
          setOpen(expanded, top, folder, true);
          persist();
          redraws.get(folder)?.();
          for (const wait of [80, 250, 600]) setTimeout(paint, wait);
        }, HOVER_OPENS);
      }
      paint();
    };

    const stop = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", cancel);
      removeEventListener("keydown", key, true);
      dragging.current = null;
      if (!state) return;
      clearTimeout(state.timer);
      state.ghost.remove();
      el.classList.remove("moving");
      el.style.cursor = "";
      for (const r of el.querySelectorAll(".dragging, .drop-into, .drop-bad")) r.classList.remove("dragging", "drop-into", "drop-bad");
      // The click that follows a drop must not open or select what is under the pointer.
      const swallow = (c: Event) => c.stopPropagation();
      el.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => el.removeEventListener("click", swallow, true), 0);
    };
    const up = () => {
      const done = state;
      stop();
      if (done?.folder && !done.bad) {
        el.focus();
        void run(done.items, done.folder);
      }
    };
    const cancel = () => stop();
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      stop();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", cancel);
    addEventListener("keydown", key, true);
    dragging.current = { stop };
  };

  const ui: ReactNode = (
    <>
      {conflict && <ConflictDialog conflict={conflict} onDone={(answer) => { conflict.resolve(answer); setConflict(undefined); }} />}
      {toast && createPortal(
        <div className="toast move-toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button onClick={() => { setToast(undefined); void undo(); }}>Undo</button>}
        </div>,
        document.body,
      )}
    </>
  );

  return { pointerDown, undo, run, ui };
}

function ConflictDialog({ conflict, onDone }: { conflict: Conflict; onDone: (a: { answer: Answer; all: boolean }) => void }) {
  const [all, setAll] = useState(false);
  const go = (answer: Answer) => onDone({ answer, all });
  return createPortal(
    <div className="scrim">
      <div className="dialog" onKeyDown={(e) => e.key === "Escape" && go("cancel")}>
        <strong>{conflict.name} already exists</strong>
        <div className="hint">Replace it moves the old one to the Trash. Keep both adds "copy" to the name.</div>
        {conflict.more && (
          <label className="choice">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            <span>Do this for all conflicts</span>
          </label>
        )}
        <div className="buttons">
          <button onClick={() => go("cancel")}>Cancel</button>
          <button onClick={() => go("skip")}>Skip</button>
          <button onClick={() => go("keep")}>Keep both</button>
          <button className="primary" onClick={() => go("replace")} autoFocus>Replace</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
