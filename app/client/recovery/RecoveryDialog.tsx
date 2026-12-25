/** After a crash: the edits that never reached the disk, to put back or let go. */
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { recoveryDrop, recoveryList, writeFile, type Recovered } from "../backend";
import { ask, message } from "../dialog";
import { buffers } from "../editor/buffers";
import { DiffView } from "../git/DiffView";
import { changed } from "../git/repo";
import { fileIcon } from "../icons";
import { baseName, useProject } from "../project";
import { changedLines } from "./lines";
import "./recovery.css";

const files = (count: number) => (count === 1 ? "1 file" : `${count} files`);

export function RecoveryDialog({ root }: { root: string }) {
  const { openFile } = useProject();
  const [found, setFound] = useState<Recovered[]>([]);
  const [shown, setShown] = useState("");
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    recoveryList(root).then((list) => {
      setFound(list);
      setShown(list[0]?.path ?? "");
    }, console.error);
  }, [root]);
  const file = found.find((it) => it.path === shown);
  const diff = useMemo(() => file && changedLines(file.disk ?? "", file.text), [file]);
  if (!found.length) return null;

  const chosen = found.filter((it) => !left.has(it.path));
  const close = () => setFound([]);
  const drop = () => recoveryDrop(found.map((it) => it.path));
  const restore = async () => {
    close();
    try {
      for (const { path, text } of chosen) {
        // An open editor takes it as an edit, so Undo goes back to what the disk had.
        const open = buffers.get(path);
        if (open) await open.apply(text);
        else await writeFile(path, text);
      }
      await drop();
      changed(root);
      openFile(chosen[0].path);
    } catch (e) {
      await message(String(e), { title: "Could not restore", kind: "error" });
    }
  };
  const discard = async () => {
    const sure = await ask(`The edits in ${files(found.length)} are deleted. This cannot be undone.`, { title: "Discard recovered edits?", kind: "warning", okLabel: "Discard" });
    if (!sure) return;
    close();
    await drop();
  };

  return createPortal(
    <div className="scrim">
      <div className="dialog wide recovery" role="dialog" aria-modal="true" onKeyDown={(e) => e.key === "Escape" && close()} tabIndex={-1}>
        <strong>Brisa closed before {files(found.length)} reached the disk</strong>
        <div className="hint">Your edits were kept in a recovery copy. Files left unticked stay as they are on disk.</div>
        <div className="recovery-files" role="listbox" aria-label="Recovered files">
          {found.map(({ path, at, changed, disk }) => {
            const name = baseName(path);
            return (
              <div key={path} role="option" aria-selected={path === shown} className={path === shown ? "recovery-file on" : "recovery-file"} onClick={() => setShown(path)}>
                <input
                  type="checkbox"
                  aria-label={`Restore ${name}`}
                  checked={!left.has(path)}
                  onChange={(e) => {
                    const next = new Set(left);
                    if (e.target.checked) next.delete(path);
                    else next.add(path);
                    setLeft(next);
                  }}
                />
                {fileIcon(name)}
                <span>{name}</span>
                <span className="hint">{path.slice(root.length + 1, -name.length - 1)}</span>
                {(changed || disk === null) && <span className="recovery-changed">{disk === null ? "Deleted since" : "Changed on disk since"}</span>}
                <span className="hint recovery-time">copied at {new Date(at).toLocaleTimeString()}</span>
              </div>
            );
          })}
        </div>
        <div className="recovery-diff">
          <DiffView title="On disk → recovered" diff={diff} path={file?.path} text={async () => file!.text} />
        </div>
        <div className="buttons">
          <button onClick={() => void discard()}>Discard</button>
          <button onClick={close} title="Asks again the next time the project opens">Later</button>
          <button className="primary" autoFocus disabled={!chosen.length} onClick={() => void restore()}>Restore {files(chosen.length)}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
