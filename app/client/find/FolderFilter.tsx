/** The folder limit of both searches: shows it, and picks or clears it from the project's folders. */
import { useMemo, useState } from "react";
import { cleanFolder, foldersOf } from "./folder";

type Props = {
  folder: string;
  /** Project paths, relative; the folders to pick from come from them. */
  files: string[];
  onChange: (folder: string) => void;
};

export function FolderFilter({ folder, files, onChange }: Props) {
  const [picking, setPicking] = useState(false);
  const [typed, setTyped] = useState("");
  const folders = useMemo(() => (picking ? foldersOf(files) : []), [files, picking]);
  const shown = useMemo(() => {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    return folders.filter((f) => words.every((w) => f.toLowerCase().includes(w))).slice(0, 50);
  }, [folders, typed]);

  const choose = (next: string) => {
    onChange(next);
    setPicking(false);
    setTyped("");
  };

  return (
    <div className={folder ? "folder-filter active" : "folder-filter"} onKeyDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        title="Only show items inside a folder"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setPicking(!picking)}
      >
        Folder: {folder || "whole project"}
      </button>
      {folder && (
        <button type="button" className="clear" title="Show the whole project" onMouseDown={(e) => e.preventDefault()} onClick={() => choose("")}>
          ✕
        </button>
      )}
      {picking && (
        <div className="folder-picker">
          <input
            autoFocus
            value={typed}
            placeholder="Type to filter folders, Enter to pick"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") choose(shown[0] ?? cleanFolder(typed));
              else if (e.key === "Escape") setPicking(false);
              else return;
              e.preventDefault();
            }}
          />
          <div className="folder-list">
            <div className="match" onMouseDown={(e) => e.preventDefault()} onClick={() => choose("")}>
              <span className="name">Whole project</span>
            </div>
            {shown.map((f) => (
              <div key={f} className={f === folder ? "match active" : "match"} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(f)}>
                <span className="name">{f}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
