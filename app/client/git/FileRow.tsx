import type { ReactNode } from "react";
import { fileIcon } from "../icons";
import { baseName } from "../project";
import type { Change } from "./api";

type Props = {
  change: Change;
  selected: boolean;
  onSelect: () => void;
  onOpen?: () => void;
  onMenu?: (x: number, y: number) => void;
  /** Goes before the icon. */
  children?: ReactNode;
  /** Goes after the name, in place of the folder. */
  actions?: ReactNode;
};

/** A changed file, colored by what happened to it. */
export function FileRow({ change, selected, onSelect, onOpen, onMenu, children, actions }: Props) {
  const name = baseName(change.path);
  const kind = change.kind === "renamed" ? "modified" : change.kind;
  return (
    <div
      className={["row", kind, selected && "selected"].filter(Boolean).join(" ")}
      title={change.old ? `${change.old} → ${change.path}` : change.path}
      onClick={onSelect}
      onDoubleClick={() => change.kind !== "deleted" && onOpen?.()}
      onContextMenu={onMenu && ((e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      })}
    >
      {children}
      {fileIcon(name)}
      <span className="name">{name}</span>
      {change.staged && <span className="staged" title="Staged">staged</span>}
      {actions ?? <span className="hint">{change.path.slice(0, -name.length - 1)}</span>}
    </div>
  );
}
