import type { CSSProperties, ReactNode } from "react";
import { fileIcon } from "@brisa/parts/icons";
import { baseName } from "@brisa/parts/project";
import type { Change } from "@brisa/parts/git/api";
import { RowEnd, rowIcon, type RowLook } from "@brisa/parts/plugins/host/rows";

type Props = {
  change: Change;
  /** What plugins change in it. */
  look?: RowLook;
  selected: boolean;
  style?: CSSProperties;
  onSelect: () => void;
  onOpen?: () => void;
  onMenu?: (x: number, y: number) => void;
  /** Goes before the icon. */
  children?: ReactNode;
  /** Goes after the name, in place of the folder. */
  actions?: ReactNode;
};

/** A changed file, colored by what happened to it. */
export function FileRow({ change, look, style, selected, onSelect, onOpen, onMenu, children, actions }: Props) {
  const name = baseName(change.path);
  const kind = change.kind === "renamed" ? "modified" : change.kind;
  return (
    <div
      className={["row", kind, selected && "selected"].filter(Boolean).join(" ")}
      style={style}
      title={change.old ? `${change.old} → ${change.path}` : change.path}
      onClick={onSelect}
      onDoubleClick={() => change.kind !== "deleted" && onOpen?.()}
      onContextMenu={onMenu && ((e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      })}
    >
      {children}
      {rowIcon(look, fileIcon(name))}
      <span className="name" style={look?.style}>{look?.label ?? name}</span>
      <RowEnd look={look} />
      {change.staged && <span className="staged" title="Staged">staged</span>}
      {actions ?? <span className="hint">{change.path.slice(0, -name.length - 1)}</span>}
    </div>
  );
}
