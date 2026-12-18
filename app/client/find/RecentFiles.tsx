/** Recent Files, as in IntelliJ: the project's files opened last, to jump back to one. */
import { useEffect, useRef, useState } from "react";
import { listFiles, readBytes } from "../backend";
import { fileIcon } from "../icons";
import { baseName, type Position } from "../project";
import { filterRecent, firstChoice, recentFiles, relative } from "../recentFiles";
import "./find.css";

type Props = {
  root: string;
  /** The editor in front, or empty. */
  file: string;
  onOpen: (path: string, goto?: Position) => void;
  onClose: () => void;
};

export function RecentFiles({ root, file, onOpen, onClose }: Props) {
  const current = relative(root, file);
  const [files, setFiles] = useState(() => recentFiles(root));
  const [query, setQuery] = useState("");
  /** The row chosen with the arrows or the mouse; unset for the first choice. */
  const [picked, setPicked] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const [before] = useState(() => document.activeElement as HTMLElement | null);

  // Files deleted since then are left out. The list has no ignored files, so those are looked for one by one.
  useEffect(() => {
    let stale = false;
    const check = async () => {
      const listed = new Set(await listFiles(root).catch(() => []));
      const there = await Promise.all(
        files.map((path) => listed.has(path) || readBytes(`${root}/${path}`).then(() => true, () => false)),
      );
      if (!stale) setFiles(files.filter((_, i) => there[i]));
    };
    void check();
    return () => void (stale = true);
  }, []);

  const rows = filterRecent(files, query);
  const at = rows.findIndex((row) => row.path === picked);
  const index = at >= 0 ? at : firstChoice(rows.map((row) => row.path), current, query);
  const active = rows[index];

  useEffect(() => {
    list.current?.querySelector(".match.active")?.scrollIntoView({ block: "nearest" });
  }, [active?.path]);

  const choose = ({ path, line, column }: (typeof rows)[number]) => {
    onClose();
    onOpen(`${root}/${path}`, line === undefined ? undefined : { line, column });
  };
  const dismiss = () => {
    onClose();
    before?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step) setPicked(rows[(index + step + rows.length) % (rows.length || 1)]?.path);
    else if (e.key === "Enter") {
      if (active) choose(active);
    } else if (e.key === "Escape") dismiss();
    else if (e.key !== "Tab") return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="find-backdrop" onMouseDown={(e) => e.target === e.currentTarget && dismiss()}>
      <div className="find-files everywhere" role="dialog" aria-label="Recent files" onKeyDown={onKeyDown}>
        <header>
          <div className="section">Recent Files</div>
        </header>
        <div className="query">
          <input
            autoFocus
            value={query}
            placeholder="File name"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setPicked(undefined);
            }}
          />
        </div>
        <div className="results" ref={list}>
          {rows.map((row) => {
            const name = baseName(row.path);
            return (
              <div
                key={row.path}
                className={row === active ? "match active" : "match"}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => setPicked(row.path)}
                onClick={() => choose(row)}
              >
                {fileIcon(name)}
                <span className="name">
                  {[...name].map((letter, i) => (row.marks.includes(i) ? <b key={i}>{letter}</b> : letter))}
                </span>
                <span className="folder">{row.path.slice(0, -name.length - 1)}</span>
              </div>
            );
          })}
          {!rows.length && <div className="nothing">{files.length ? "No matches" : "No files opened yet"}</div>}
        </div>
      </div>
    </div>
  );
}
