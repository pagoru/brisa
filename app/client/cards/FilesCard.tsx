import { useEffect, useState } from "react";
import { gitStatus, readDir, type Entry, type GitStatus } from "../backend";
import { chevron, fileIcon, folderIcon } from "../icons";
import { baseName, shortPath, useProject } from "../project";
import { setting, useSettings } from "../settings/store";

/** Folders that hold installed or generated files, shown apart when git ignores them. */
const GENERATED = ["node_modules", "dist", "build", "out", "target", "coverage", "vendor", ".next", ".cache"];

export function FilesCard() {
  const { root } = useProject();
  const [selected, setSelected] = useState("");
  const [version, setVersion] = useState(0);
  // Not drawn until known, so ignored files never flash by.
  const [status, setStatus] = useState<GitStatus>();

  useEffect(() => {
    const refresh = () => setVersion((v) => v + 1);
    window.addEventListener("brisa:fs", refresh);
    return () => window.removeEventListener("brisa:fs", refresh);
  }, []);

  useEffect(() => {
    gitStatus(root).then((found) => setStatus(found ?? {}), () => setStatus({}));
  }, [root, version]);

  return (
    <div className="tree">
      <div className="row">
        {folderIcon(false)}
        <strong>{baseName(root)}</strong>
        <span className="hint">{shortPath(root)}</span>
      </div>
      {status && <Folder
        path={root}
        depth={1}
        version={version}
        status={status}
        ignored={false}
        selected={selected}
        onSelect={setSelected}
      />}
    </div>
  );
}

type Props = {
  path: string;
  depth: number;
  version: number;
  status: GitStatus;
  /** Inside an ignored folder. */
  ignored: boolean;
  selected: string;
  onSelect: (path: string) => void;
};

function Folder(props: Props) {
  const [entries, setEntries] = useState<Entry[]>([]);

  useEffect(() => {
    readDir(props.path).then(setEntries, () => setEntries([]));
  }, [props.path, props.version]);

  const all = useSettings().values["files.showIgnored"];
  const shown = all ? entries : entries.filter((entry) => props.status[entry.path] !== "ignored");

  return shown.map((entry) => <Node key={entry.path} entry={entry} {...props} />);
}

function Node({ entry, ...props }: Props & { entry: Entry }) {
  const { expanded, persist, openFile } = useProject();
  const [open, setOpen] = useState(() => expanded.has(entry.path));
  const ignored = props.ignored || props.status[entry.path] === "ignored";
  const excluded = entry.dir && GENERATED.includes(entry.name) && (ignored || entry.name === "node_modules");
  const status = ignored || excluded ? "ignored" : props.status[entry.path];

  const click = () => {
    props.onSelect(entry.path);
    if (!entry.dir) return openFile(entry.path, undefined, setting("editor.previewTabs"));
    if (open) expanded.delete(entry.path);
    else expanded.add(entry.path);
    setOpen(!open);
    persist();
  };

  const classes = ["row", status, excluded && "excluded", props.selected === entry.path && "selected"];

  return (
    <>
      <div
        className={classes.filter(Boolean).join(" ")}
        style={{ paddingLeft: 4 + props.depth * 14 }}
        onClick={click}
        onDoubleClick={() => !entry.dir && openFile(entry.path)}
      >
        <span className="chevron">{entry.dir && chevron(open)}</span>
        {entry.dir ? folderIcon(excluded) : fileIcon(entry.name)}
        <span className="name">{entry.name}</span>
      </div>
      {entry.dir && open && <Folder {...props} ignored={ignored} path={entry.path} depth={props.depth + 1} />}
    </>
  );
}
