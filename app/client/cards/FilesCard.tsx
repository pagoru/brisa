import { useEffect, useState } from "react";
import { readDir, type Entry } from "../backend";
import { useProject } from "../project";

export function FilesCard() {
  const { root } = useProject();
  const [selected, setSelected] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener("brisa:fs", refresh);
    return () => window.removeEventListener("brisa:fs", refresh);
  }, []);

  return (
    <div className="tree">
      <Folder path={root} depth={0} version={version} selected={selected} onSelect={setSelected} />
    </div>
  );
}

type Props = { path: string; depth: number; version: number; selected: string; onSelect: (path: string) => void };

function Folder(props: Props) {
  const [entries, setEntries] = useState<Entry[]>([]);

  useEffect(() => {
    readDir(props.path).then(setEntries, () => setEntries([]));
  }, [props.path, props.version]);

  return entries.map((entry) => <Node key={entry.path} entry={entry} {...props} />);
}

function Node({ entry, ...props }: Props & { entry: Entry }) {
  const { expanded, persist, openFile } = useProject();
  const [open, setOpen] = useState(() => expanded.has(entry.path));

  const click = () => {
    props.onSelect(entry.path);
    if (!entry.dir) return openFile(entry.path);
    if (open) expanded.delete(entry.path);
    else expanded.add(entry.path);
    setOpen(!open);
    persist();
  };

  return (
    <>
      <div
        className={props.selected === entry.path ? "row selected" : "row"}
        style={{ paddingLeft: 4 + props.depth * 14 }}
        onClick={click}
      >
        <span className="chevron">{entry.dir ? (open ? "▾" : "▸") : ""}</span>
        {entry.name}
      </div>
      {entry.dir && open && <Folder {...props} path={entry.path} depth={props.depth + 1} />}
    </>
  );
}
