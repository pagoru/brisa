import { ask, message } from "@tauri-apps/plugin-dialog";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { gitStatus, readDir, renamePath, trashPath, type Entry, type GitStatus } from "../backend";
import { ContextMenu, type MenuAt } from "../git/popups";
import { chevron, fileIcon, folderIcon } from "../icons";
import { baseName, shortPath, showHistory, useProject } from "../project";
import { renameExpanded, renameStored, renameTabs, type Renamed } from "../rename";
import { setting, useSettings } from "../settings/store";
import { flushEditors } from "../temp";
import { isWorkflow, runWorkflow } from "../workflows";

/** Folders that hold installed or generated files, shown apart when git ignores them. */
const GENERATED = ["node_modules", "dist", "build", "out", "target", "coverage", "vendor", ".next", ".cache"];

export function FilesCard({ containerApi }: IDockviewPanelProps) {
  const { root, expanded, persist } = useProject();
  const tree = useRef<HTMLDivElement>(null);
  /** The path whose name is being typed. */
  const [renaming, setRenaming] = useState("");
  const [menu, setMenu] = useState<MenuAt>();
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

  const remove = async ({ name, path, dir }: Entry) => {
    const sure = await ask(
      dir ? `Move the folder ${name} and everything in it to the Trash?` : `Move ${name} to the Trash?`,
      { title: "Delete", kind: "warning", okLabel: "Move to Trash" },
    );
    if (!sure) return;
    try {
      await trashPath(root, path);
    } catch (e) {
      await message(String(e), { title: `Could not delete ${name}`, kind: "error" });
      return;
    }
    // Its editors close with it.
    for (const panel of [...containerApi.panels]) {
      const open: string | undefined = panel.params?.path;
      if (open !== path && !open?.startsWith(`${path}/`)) continue;
      localStorage.removeItem(`brisa.draft:${open}`);
      panel.api.close();
    }
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
  };

  /** `name` is null when cancelled. */
  const rename = async (path: string, name: string | null, refocus: boolean) => {
    setRenaming("");
    if (refocus) tree.current?.focus();
    if (name === null || name === baseName(path)) return;
    let to: string;
    try {
      await flushEditors(root, path);
      to = await renamePath(root, path, name);
    } catch (e) {
      await message(String(e), { title: `Could not rename ${baseName(path)}`, kind: "error" });
      return;
    }
    // Before the new tabs and rows, which read these.
    renameStored(path, to);
    renameExpanded(expanded, path, to);
    renameTabs(containerApi, path, to);
    window.dispatchEvent(new CustomEvent<Renamed>("brisa:renamed", { detail: { root, from: path, to } }));
    setSelected(to);
    persist();
    window.dispatchEvent(new CustomEvent("brisa:fs", { detail: root }));
  };

  const openMenu = (entry: Entry, x: number, y: number) => {
    setSelected(entry.path);
    const history = { label: "Show History", run: () => showHistory(containerApi, entry.path) };
    const trash = { label: "Move to Trash…", run: () => void remove(entry) };
    const change = [{ label: "Rename…  ⇧F6", run: () => setRenaming(entry.path) }, trash];
    const run = { label: "Run Workflow", run: () => void runWorkflow(containerApi, root, entry.path) };
    const first = isWorkflow(root, entry.path) ? [run, "separator" as const] : [];
    setMenu({ x, y, items: entry.dir ? change : [...first, history, "separator", ...change] });
  };

  return (
    <div
      ref={tree}
      className="tree"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== "F6" || !e.shiftKey || !selected) return;
        e.preventDefault();
        setRenaming(selected);
      }}
    >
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
        onMenu={openMenu}
        renaming={renaming}
        onRename={rename}
      />}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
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
  onMenu: (entry: Entry, x: number, y: number) => void;
  renaming: string;
  onRename: (path: string, name: string | null, refocus: boolean) => void;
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
        onContextMenu={(e) => {
          e.preventDefault();
          props.onMenu(entry, e.clientX, e.clientY);
        }}
      >
        <span className="chevron">{entry.dir && chevron(open)}</span>
        {entry.dir ? folderIcon(excluded) : fileIcon(entry.name)}
        {props.renaming === entry.path
          ? <NameInput entry={entry} onDone={(name, refocus) => props.onRename(entry.path, name, refocus)} />
          : <span className="name">{entry.name}</span>}
      </div>
      {entry.dir && open && <Folder {...props} ignored={ignored} path={entry.path} depth={props.depth + 1} />}
    </>
  );
}

/** The name, edited in its row. Enter renames; Escape or clicking elsewhere does not. */
function NameInput({ entry, onDone }: { entry: Entry; onDone: (name: string | null, refocus: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (name: string | null, refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(name, refocus);
  };

  useEffect(() => {
    // As in WebStorm, the extension is left out of the selection.
    const dot = entry.dir ? -1 : entry.name.lastIndexOf(".");
    input.current!.focus();
    input.current!.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
  }, []);

  return (
    <input
      ref={input}
      className="rename"
      aria-label={`New name for ${entry.name}`}
      defaultValue={entry.name}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onBlur={() => finish(null, false)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") finish(e.currentTarget.value.trim() || null, true);
        else if (e.key === "Escape") finish(null, true);
      }}
    />
  );
}
