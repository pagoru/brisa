/** Over the editor: the right-click menu, who uses a symbol, and what renaming it would change. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Spot } from "../../core/types/usages.ts";
import "../find/find.css";
import { ContextMenu } from "../git/popups";
import { fileIcon } from "../icons";
import { baseName, type Position } from "../project";
import { isName, rename } from "./rename";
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
  return <UsageList root={root} found={popup.found} onClose={onClose} onOpen={open} />;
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
  onClose: () => void;
  onOpen: (spot: Spot) => void;
};

function UsageList({ root, found, onClose, onOpen }: ListProps) {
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
      title={found ? `Usages of ${found.name}` : "Usages"}
      status={!found ? "Searching…" : spots.length ? counted(spots, "usage") : ""}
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

function Rename({ root, name, plan, onClose }: RenameProps) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const ready = !busy && value !== name && isName(value);

  useEffect(() => field.current!.select(), []);

  return (
    <Popup title={`Rename ${name}`} status={counted(plan.edits, "change")} onClose={onClose}>
      <form
        className="query"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          setBusy(true);
          rename(root, plan.edits, plan.name, value).then(onClose, (failure) => {
            setError(String(failure));
            setBusy(false);
          });
        }}
      >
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
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="on" disabled={!ready}>Rename</button>
      </form>
      {(error || (value && !isName(value))) && <div className="problem">{error || `${value} is not a valid name`}</div>}
      <Spots root={root} spots={plan.edits} />
    </Popup>
  );
}
