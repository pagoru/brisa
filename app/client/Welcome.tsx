/** Shown with no project open: the history, and a way to open another folder. */
import { openWindow } from "./backend";
import { icons, logo } from "./icons";
import { baseName, shortPath } from "./project";
import { SharedProjects } from "./sync/SharedProjects";
import { forget, togglePin, useRecent } from "./recent";
import { withShortcut } from "./keymap";

type Props = { onShow: (root: string) => void; onOpen: () => void; onNewTemp: () => void; onNewProject: () => void };

export function Welcome({ onShow, onOpen, onNewTemp, onNewProject }: Props) {
  const recent = useRecent();
  return (
    <div className="center" data-tauri-drag-region="deep">
      {logo}
      <h1>Brisa</h1>
      <button className="primary" onClick={onOpen}>
        {withShortcut("Open Folder", "OpenFile")}
      </button>
      <button onClick={onNewProject}>New Project…</button>
      <button onClick={onNewTemp}>{withShortcut("New Temp Project", "Brisa.NewTempProject")}</button>
      <SharedProjects onlyMissing />
      {recent.length > 0 && (
        <div className="history" data-tauri-drag-region="false">
          {recent.map(({ path, pinned, missing }) => (
            <div key={path} className={missing ? "row missing" : "row"} onClick={(e) => !missing && ((e.metaKey || e.ctrlKey) ? void openWindow(path).catch(() => {}) : onShow(path))}>
              <strong>{baseName(path)}</strong>
              <span className="hint">{missing ? `${shortPath(path)} (missing)` : shortPath(path)}</span>
              {!missing && (
                <button title="Open in new window" onClick={(e) => (e.stopPropagation(), void openWindow(path).catch(() => {}))}>
                  {icons.newWindow}
                </button>
              )}
              <button title={pinned ? "Unpin" : "Pin"} onClick={(e) => (e.stopPropagation(), togglePin(path))}>
                {pinned ? icons.starFilled : icons.star}
              </button>
              <button title="Remove from history" onClick={(e) => (e.stopPropagation(), forget(path))}>
                {icons.close}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
