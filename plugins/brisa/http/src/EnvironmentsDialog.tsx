/** The variables of each environment as a table, over the two environment files of a folder. */
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { gitStatus, readDir, readFile, writeFile } from "@brisa/parts/backend";
import { relativePath } from "@brisa/parts/copyPath";
import { ask } from "@brisa/parts/dialog";
import { buffers } from "@brisa/parts/editor/buffers";
import { changed } from "@brisa/parts/git/repo";
import { ContextMenu, NameDialog, type MenuAt, type Question } from "@brisa/parts/git/popups";
import { chooseEnvironment, chosenEnvironment } from "@brisa/parts/http/store";
import { icons } from "@brisa/parts/icons";
import { baseName } from "@brisa/parts/project";
import { addEnvironment, addVariable, broken, names, PRIVATE, PUBLIC, removeEnvironment, removeVariable, renameEnvironment, renameVariable, rows, setSecret, settle, setValue, SHARED, type Row, type Texts } from "./environments";
import { Field } from "./Field";

/** The text of a file, "" if there is none. One that is there and cannot be read is an error: saved as if it was empty, all it had would be lost. */
const text = async (path: string) => {
  const open = buffers.get(path)?.text();
  if (open !== undefined) return open;
  try {
    return await readFile(path);
  } catch (e) {
    const at = path.lastIndexOf("/");
    if ((await readDir(path.slice(0, at))).some((entry) => entry.name === path.slice(at + 1))) throw e;
    return "";
  }
};
const save = async (path: string, next: string) => {
  const buffer = buffers.get(path);
  await (buffer ? buffer.apply(next) : writeFile(path, next));
};

/** Writes a moment after the last change, and in order. Leaving the dialog writes at once. */
function useSaving(root: string, failed: (e: unknown) => void) {
  const texts = useRef(new Map<string, string>());
  const timer = useRef(0);
  const queue = useRef(Promise.resolve());
  const flush = () => {
    clearTimeout(timer.current);
    const now = [...texts.current];
    texts.current.clear();
    if (!now.length) return queue.current;
    return queue.current = queue.current.then(async () => {
      for (const [path, next] of now) await save(path, next);
      changed(root);
    }).catch(failed);
  };
  useEffect(() => () => void flush(), []);
  const soon = (path: string, next: string) => {
    texts.current.set(path, next);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 300);
  };
  return { soon, flush };
}

/** Kept on this computer: two files have no order between them. */
const orderKey = (folder: string) => `brisa.httpEnvironmentOrder:${folder}`;
const none: Texts["order"] = { variables: [], environments: [] };
const orderOf = (folder: string): Texts["order"] => JSON.parse(localStorage.getItem(orderKey(folder)) ?? "null") ?? none;

type Props = { root: string; /** The request file whose environments these are. */ path: string; openFile: (path: string) => void; onClose: () => void };

export function EnvironmentsDialog({ root, path, openFile, onClose }: Props) {
  /** From the request file's folder up to the project's, nearest first. */
  const folders = [path.slice(0, path.lastIndexOf("/"))];
  while (folders.at(-1) !== root && folders.at(-1)!.startsWith(`${root}/`)) folders.push(folders.at(-1)!.replace(/\/[^/]*$/, ""));
  const [all, setAll] = useState<Record<string, Texts>>();
  const [folder, setFolder] = useState("");
  /** Why a file that is there could not be read, by its path. */
  const [failed, setFailed] = useState<Record<string, string>>({});
  /** Whether git would commit the private file. */
  const [exposed, setExposed] = useState(false);
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();
  const [error, setError] = useState("");
  const { soon, flush } = useSaving(root, (e) => setError(String(e)));

  useEffect(() => {
    void (async () => {
      const bad: Record<string, string> = {};
      const load = (path: string) => text(path).catch((e) => (bad[path] = String(e), ""));
      const found = await Promise.all(folders.map(async (f) => [f, settle({ open: await load(`${f}/${PUBLIC}`), secret: await load(`${f}/${PRIVATE}`), order: orderOf(f) })] as const));
      setFailed(bad);
      setAll(Object.fromEntries(found));
      setFolder(found.find(([, t]) => t.open || t.secret)?.[0] ?? root);
    })();
  }, []);

  useEffect(() => {
    if (!folder) return;
    const check = () => gitStatus(root).then((status) => setExposed(["untracked", "added"].includes(status[`${folder}/${PRIVATE}`])), () => {});
    void check();
    window.addEventListener("brisa:fs", check);
    return () => window.removeEventListener("brisa:fs", check);
  }, [folder]);

  if (!all || !folder) return null;
  const now = all[folder];
  const unreadable = [[PUBLIC, now.open], [PRIVATE, now.secret]].filter(([, t]) => broken(t)).map(([file]) => file);
  const unread = [PUBLIC, PRIVATE].filter((file) => failed[`${folder}/${file}`]);
  const locked = unreadable.length + unread.length > 0;
  const envs = names(now);
  const table = rows(now);
  const chosen = chosenEnvironment(root, envs);

  const change = (edited: Texts) => {
    const next = settle(edited);
    localStorage.setItem(orderKey(folder), JSON.stringify(next.order));
    setAll({ ...all, [folder]: next });
    if (next.open !== now.open) soon(`${folder}/${PUBLIC}`, next.open);
    if (next.secret !== now.secret) soon(`${folder}/${PRIVATE}`, next.secret);
  };
  const name = (title: string, initial: string, ok: string, run: (name: string) => void) =>
    setQuestion({ title, initial, placeholder: "Name", ok, run: (n) => (n === initial ? undefined : envs.includes(n) || n === SHARED ? setError(`There is already an environment ${n}`) : (setError(""), run(n))) });
  const onEnvironment = (e: MouseEvent, env: string) => {
    const at = e.currentTarget.getBoundingClientRect();
    setMenu({ x: at.left, y: at.bottom + 4, items: [
      { label: "Use This Environment", disabled: env === chosen, run: () => (chooseEnvironment(root, env), setAll({ ...all })) },
      { label: "Rename…", run: () => name("Rename environment", env, "Rename", (to) => { change(renameEnvironment(now, env, to)); if (env === chosen) chooseEnvironment(root, to); }) },
      { label: "Delete…", run: async () => { if (await ask(`Delete the environment ${env} and its values?`, { title: "Environments", kind: "warning" })) change(removeEnvironment(now, env)); } },
    ] });
  };
  const rename = (row: Row | undefined, to: string) => {
    if (!to || to === row?.name) return;
    if (table.some((r) => r.name === to)) return setError(`There is already a variable ${to}`);
    setError("");
    change(row ? renameVariable(now, row.name, to) : addVariable(now, to));
  };
  const columns = [SHARED, ...envs];

  return createPortal(
    <div className="scrim req-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog req-envs" role="dialog" aria-label="Environments" onKeyDown={(e) => e.key === "Escape" && !menu && !question && onClose()}>
        <div className="req-envs-top">
          <strong>Environments</strong>
          <label title="They apply to the request files in this folder and the ones inside it">
            <span className="hint">Kept in</span>
            <select value={folder} onChange={(e) => (setError(""), setFolder(e.target.value))}>
              {folders.map((f) => <option key={f} value={f}>{f === root ? `${baseName(root)} (whole project)` : relativePath(root, f)}{all[f].open || all[f].secret ? "" : ", none yet"}</option>)}
            </select>
          </label>
          <button disabled={locked} onClick={() => name("New environment", "", "Create", (n) => change(addEnvironment(now, n)))}>{icons.plus} Environment</button>
        </div>
        {unread.map((file) => <span key={file} className="error">{file} cannot be read: {failed[`${folder}/${file}`]}</span>)}
        {unreadable.length > 0 && <span className="error">{unreadable.join(" and ")} cannot be read as JSON. Open it to fix it.</span>}
        {!locked && <div className="req-envs-table">
          <table style={{ minWidth: `calc(${250 + columns.length * 120}px * var(--ui-scale))` }}>
            <colgroup><col style={{ width: "calc(150px * var(--ui-scale))" }} />{columns.map((c) => <col key={c} />)}<col style={{ width: "calc(58px * var(--ui-scale))" }} /><col style={{ width: "calc(34px * var(--ui-scale))" }} /></colgroup>
            <thead>
              <tr>
                <th>Variable</th>
                <th title="Used where an environment has no value of its own">All</th>
                {envs.map((env) => <th key={env}><button className={env === chosen ? "chosen" : ""} title={env === chosen ? "In use" : undefined} onClick={(e) => onEnvironment(e, env)}>{env}</button></th>)}
                <th title={`Kept in ${PRIVATE}, out of git`}>Private</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...table, undefined].map((row, i) => (
                <tr key={i}>
                  <td><Name key={row?.name ?? table.length} text={row?.name ?? ""} set={(to) => rename(row, to)} /></td>
                  {columns.map((env) => (
                    <td key={env}>
                      {row && <Field label={`${row.name} in ${env === SHARED ? "all" : env}`} text={row.values[env] ?? ""} hint={env === SHARED ? "" : row.values[SHARED]} value={() => ""} onChange={(v) => change(setValue(now, row, env, v))} />}
                    </td>
                  ))}
                  <td className="mark">{row && <input type="checkbox" aria-label={`${row.name} is private`} checked={row.secret} onChange={(e) => change(setSecret(now, row, e.target.checked))} />}</td>
                  <td className="mark">{row && <button className="req-x" title="Remove" onClick={async () => { if (!row.secret || await ask(`Remove ${row.name} and its values? They are private, so git does not have them.`, { title: "Environments", kind: "warning" })) change(removeVariable(now, row.name)); }}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        {error && <span className="error">{error}</span>}
        {exposed && (
          <div className="req-envs-note">
            <span>{PRIVATE} is not in .gitignore, so its values could be committed.</span>
            <button onClick={async () => {
              try {
                const before = await text(`${root}/.gitignore`), end = before.includes("\r\n") ? "\r\n" : "\n";
                await save(`${root}/.gitignore`, `${before}${before && !before.endsWith("\n") ? end : ""}${PRIVATE}${end}`);
                changed(root);
              } catch (e) {
                setError(String(e));
              }
            }}>Add to .gitignore</button>
          </div>
        )}
        <div className="buttons">
          {[[PUBLIC, now.open], [PRIVATE, now.secret]].map(([file, has]) => has && <button key={file} className="req-place" onClick={() => void flush().then(() => (onClose(), openFile(`${folder}/${file}`)))}>Open {file}</button>)}
          <button className="primary" onClick={onClose}>Done</button>
        </div>
        {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
        {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
      </div>
    </div>,
    document.body,
  );
}

/** Written when it is left or with Enter: half a name is not one. */
function Name({ text, set }: { text: string; set: (name: string) => void }) {
  const [draft, setDraft] = useState(text);
  const done = () => (draft ? set(draft) : setDraft(text));
  return (
    <div className="req-field">
      <input className="plain" aria-label="Variable" placeholder="New variable" value={draft} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        onChange={(e) => setDraft(e.target.value.replace(/[^\w.-]/g, ""))} onBlur={done} onKeyDown={(e) => e.key === "Enter" && done()} />
    </div>
  );
}
