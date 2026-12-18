/** Over the editor: the right-click menu, who uses a symbol, and what renaming it would change. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Spot } from "../../core/types/usages.ts";
import "../find/find.css";
import { ContextMenu } from "../git/popups";
import { fileIcon } from "../icons";
import { baseName, type Position } from "../project";
import { isName as isScriptName, rename } from "./rename";
import type { SymbolPopup } from "./typescript";

type Props = {
  root: string;
  popup: SymbolPopup;
  onClose: () => void;
  onOpen: (path: string, goto: Position) => void;
};

export function SymbolPopups({ root, popup, onClose, onOpen }: Props) {
  if (popup.kind === "menu") return <ContextMenu at={popup} onClose={onClose} />;
  const open = ({ path, line, column, length }: Spot) => {
    onClose();
    onOpen(path, { line, column, length });
  };
  if (popup.kind === "rename") return <Rename root={root} {...popup} onClose={onClose} />;
  if (popup.kind === "message") {
    return <Popup title="Symbol" onClose={onClose}><div className="results"><div className="nothing">{popup.text}</div></div></Popup>;
  }
  return <UsageList root={root} found={popup.found} title={popup.title} onClose={onClose} onOpen={open} />;
}

function Popup(props: { title: string; status?: string; children: ReactNode; onClose: () => void; onKey?: (key: string) => boolean }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!dialog.current!.contains(document.activeElement)) dialog.current!.focus();
  }, []);
  return createPortal(
    <div className="find-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div
        ref={dialog}
        tabIndex={-1}
        className="find-files symbol"
        data-find=""
        role="dialog"
        aria-label={props.title}
        onKeyDown={(e) => {
          if (e.key === "Escape") props.onClose();
          else if (!props.onKey?.(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <header>
          <strong>{props.title}</strong>
          <span className="status">{props.status}</span>
        </header>
        {props.children}
      </div>
    </div>,
    document.body,
  );
}

const counted = (spots: Spot[], one: string) => {
  const files = new Set(spots.map((s) => s.path)).size;
  return `${spots.length} ${spots.length === 1 ? one : `${one}s`} in ${files} ${files === 1 ? "file" : "files"}`;
};

/** Lines grouped under their file, with the name marked. */
function Spots({ root, spots, active, onOpen }: { root: string; spots: Spot[]; active?: number; onOpen?: (spot: Spot) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector(".match.active")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <div className="results" ref={list}>
      {spots.map((spot, i) => {
        const name = baseName(spot.path);
        const folder = spot.path.slice(root.length + 1, -name.length - 1);
        const indent = spot.text.length - spot.text.trimStart().length;
        return (
          <div key={`${spot.path}:${spot.line}:${spot.column}`}>
            {spot.path !== spots[i - 1]?.path && (
              <div className="file-heading">
                {fileIcon(name)}
                <span>{name}</span>
                <span className="folder">{folder}</span>
              </div>
            )}
            <div className={i === active ? "match active" : "match"} onClick={() => onOpen?.(spot)}>
              <span className="line">{spot.line}</span>
              <code>
                {spot.text.slice(indent, spot.column)}
                <mark>{spot.text.slice(spot.column, spot.column + spot.length)}</mark>
                {spot.text.slice(spot.column + spot.length)}
              </code>
            </div>
          </div>
        );
      })}
    </div>
  );
}

type ListProps = {
  root: string;
  found?: Extract<SymbolPopup, { kind: "usages" }>["found"];
  title?: string;
  onClose: () => void;
  onOpen: (spot: Spot) => void;
};

function UsageList({ root, found, title, onClose, onOpen }: ListProps) {
  const [index, setIndex] = useState(0);
  const spots = found?.usages ?? [];
  const onKey = (key: string) => {
    const step = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (step) setIndex((index + step + spots.length) % (spots.length || 1));
    else if (key === "Enter" && spots[index]) onOpen(spots[index]);
    else return false;
    return true;
  };
  return (
    <Popup
      title={title ?? (found ? `Usages of ${found.name}` : "Usages")}
      status={!found ? "Searching…" : spots.length ? counted(spots, title ? "rule" : "usage") : ""}
      onClose={onClose}
      onKey={onKey}
    >
      {found && !spots.length
        ? <div className="results"><div className="nothing">No usages in this project</div></div>
        : <Spots root={root} spots={spots} active={index} onOpen={onOpen} />}
    </Popup>
  );
}

type RenameProps = Extract<SymbolPopup, { kind: "rename" }> & { root: string; onClose: () => void };

/** The new name is typed right at the symbol. Below it, every change with a checkbox: unchecked ones stay as they are. */
export function Rename({ root, name, plan, x, y, isName = isScriptName, onClose }: RenameProps) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const field = useRef<HTMLInputElement>(null);
  const key = (e: Spot) => `${e.path}:${e.line}:${e.column}`;
  const chosen = plan.edits.filter((e) => !skipped.has(key(e)));
  const ready = !busy && value !== name && isName(value) && chosen.length > 0;

  useEffect(() => field.current!.select(), []);

  const apply = () => {
    if (!ready) return;
    setBusy(true);
    // Skipped places keep the old name.
    rename(root, chosen, plan.name, value).then(onClose, (failure) => {
      setError(String(failure));
      setBusy(false);
    });
  };
  const toggle = (edits: Spot[], on: boolean) =>
    setSkipped((now) => {
      const next = new Set(now);
      for (const e of edits) on ? next.delete(key(e)) : next.add(key(e));
      return next;
    });
  const files = [...new Set(plan.edits.map((e) => e.path))];

  return createPortal(
    <div className="find-backdrop clear" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="rename-inline"
        data-find=""
        role="dialog"
        aria-label={`Rename ${name}`}
        style={{ left: Math.max(8, Math.min(x, window.innerWidth - 520)), top: Math.min(y + 4, window.innerHeight - 120) }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          else if (e.key === "Enter") apply();
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="rename-field">
          <input
            ref={field}
            autoFocus
            aria-label="New name"
            value={value}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => setValue(e.target.value)}
          />
          <span className="status">{counted(chosen, "change")}</span>
          <button className="on" disabled={!ready} onClick={apply}>Rename</button>
        </div>
        {(error || (value && !isName(value))) && <div className="problem">{error || `${value} is not a valid name`}</div>}
        <div className="results rename-preview">
          {files.map((path) => {
            const edits = plan.edits.filter((e) => e.path === path);
            const base = baseName(path);
            return (
              <div key={path}>
                <label className="file-heading">
                  <input
                    type="checkbox"
                    checked={edits.every((e) => !skipped.has(key(e)))}
                    onChange={(e) => toggle(edits, e.target.checked)}
                  />
                  {fileIcon(base)}
                  <span>{base}</span>
                  <span className="folder">{path.slice(root.length + 1, -base.length - 1)}</span>
                </label>
                {edits.map((edit) => {
                  const indent = edit.text.length - edit.text.trimStart().length;
                  const head = edit.text.slice(indent, edit.column);
                  const tail = edit.text.slice(edit.column + edit.length);
                  return (
                    <label className="match" key={key(edit)}>
                      <input type="checkbox" checked={!skipped.has(key(edit))} onChange={(e) => toggle([edit], e.target.checked)} />
                      <span className="line">{edit.line}</span>
                      <code>
                        {head}
                        <del>{plan.name}</del>
                        <ins>{edit.prefix + value + edit.suffix}</ins>
                        {tail}
                      </code>
                    </label>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
