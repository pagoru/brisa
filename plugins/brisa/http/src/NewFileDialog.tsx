/** Asks for a new request file's name and which of the project's folders it goes in. */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { folderIcon } from "@brisa/parts/icons";

type Props = {
  /** Every file of the project, relative to it. The folders come from here. */
  files: string[];
  /** The folder picked at first, relative to the project; "" is the project's own. */
  folder: string;
  project: string;
  create: (folder: string, name: string) => Promise<void>;
  onClose: () => void;
};

export function NewFileDialog({ files, folder: first, project, create, onClose }: Props) {
  const [name, setName] = useState("requests.http");
  const [filter, setFilter] = useState("");
  const [folder, setFolder] = useState(first);
  const [error, setError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const folders = useMemo(() => {
    const all = new Set(["", first]);
    for (const file of files) for (let at = file.indexOf("/"); at > 0; at = file.indexOf("/", at + 1)) all.add(file.slice(0, at));
    // Slashes sort first, so a folder's own ones come right after it.
    return [...all].sort((a, b) => (a.replaceAll("/", "\0") < b.replaceAll("/", "\0") ? -1 : 1));
  }, [files]);
  const wanted = filter.trim().toLowerCase();
  const shown = folders.filter((f) => f.toLowerCase().includes(wanted));
  const full = /\.(http|rest)$/i.test(name) ? name : `${name}.http`;
  const path = folder ? `${folder}/${full}` : full;
  const taken = files.includes(path);

  useEffect(() => void list.current?.querySelector(".selected")?.scrollIntoView({ block: "nearest" }), [folder]);

  const step = (by: number) => {
    const at = shown.indexOf(folder);
    if (shown.length) setFolder(shown[Math.min(shown.length - 1, Math.max(0, at < 0 ? 0 : at + by))]);
  };

  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="dialog req-new"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          else if (e.key === "ArrowDown" || e.key === "ArrowUp") step(e.key === "ArrowDown" ? 1 : -1);
          else return;
          e.preventDefault();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !taken) create(folder, full).then(onClose, (x) => setError(String(x)));
        }}
      >
        <strong>New request file</strong>
        <input autoFocus aria-label="Name" value={name} spellCheck={false} autoCapitalize="off" autoCorrect="off"
          onFocus={(e) => e.target.setSelectionRange(0, name.replace(/\.(http|rest)$/i, "").length)} onChange={(e) => setName(e.target.value.replace(/[\\/]/g, ""))} />
        <input aria-label="Filter folders" placeholder="Filter folders" value={filter} spellCheck={false} autoCapitalize="off" autoCorrect="off"
          onChange={(e) => {
            const next = e.target.value, found = folders.filter((f) => f.toLowerCase().includes(next.trim().toLowerCase()));
            setFilter(next);
            if (next.trim() && found.length && !found.includes(folder)) setFolder(found[0]);
          }} />
        <div className="req-folders" ref={list}>
          {shown.map((f) => (
            <div key={f} className={f === folder ? "row selected" : "row"} style={{ paddingLeft: 8 + (wanted || !f ? 0 : f.split("/").length) * 16 }} onClick={() => setFolder(f)}>
              {folderIcon(false)}
              <span>{f ? (wanted ? f : f.slice(f.lastIndexOf("/") + 1)) : project}</span>
            </div>
          ))}
          {!shown.length && <div className="req-note">No folder has that name</div>}
        </div>
        <span className={taken || error ? "error" : "hint"}>{error || (taken ? `${path} already exists` : `Creates ${path}`)}</span>
        <div className="buttons">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!name.trim() || taken}>Create</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
