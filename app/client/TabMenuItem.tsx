/** An item of a tab's menu with its key at the right edge, like in the other menus. */
import type { IContextMenuItemComponentProps } from "dockview-react";

type Item = { label: string; hint: string; disabled: boolean; action: () => void };

export function TabMenuItem({ close, componentProps }: IContextMenuItemComponentProps) {
  const { label, hint, disabled, action } = componentProps as Item;
  return (
    <div
      role="menuitem"
      aria-disabled={disabled}
      className={disabled ? "dv-context-menu-item dv-context-menu-item--disabled" : "dv-context-menu-item"}
      onClick={disabled ? undefined : () => (action(), close())}
    >
      <span>{label}</span>
      <span className="hint">{hint}</span>
    </div>
  );
}
