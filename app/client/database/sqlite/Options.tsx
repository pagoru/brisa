/** The settings of one database: where it is, where its code is, how it is opened, what may change it and its backups. Each is saved as it changes. */
import { useEffect, useState, type ReactNode } from "react";
import { ask as confirm } from "../../dialog";
import { NameDialog, type Question } from "../../git/popups";
import { showSettings, useProject } from "../../project";
import { useSettings } from "../../settings/store";
import { backupsOf, changed, folderOf, liteDefault, liteEmpty, liteForget, liteMove, litePaths, liteRemoveFile, liteSet, liteThere, queryFile, type LiteOptions, type LitePaths, type LiteProject } from "./api";
import { fail } from "./use";

type Props = { id: string; project: LiteProject; onChoose: (id: string) => void };

export function Options({ id, project, onChoose }: Props) {
  const { openFile, root } = useProject();
  const { values } = useSettings();
  const { options: o, paths } = project;
  const [question, setQuestion] = useState<Question>();
  const none = !project.database;
  const act = (work: Promise<unknown>) => void work.then(() => changed(id), fail);
  const set = (part: Partial<LiteOptions>) => act(liteSet(id, part));
  const go = async (part: Partial<LitePaths>) => {
    const [[key, to]] = Object.entries(part) as [keyof LitePaths, string][];
    if (!to || to === paths[key]) return;
    if (!await liteThere(root, to) && !await confirm(`${to} does not exist. Move ${paths[key]} there? The imports that Brisa wrote change with it.`, { title: "Database", okLabel: "Move" })) return changed(id);
    act(litePaths(id, part));
  };
  const remove = async () => {
    if (await confirm(`Delete ${project.database}? Its backups stay in ${backupsOf(project)}.`, { title: "Database", kind: "warning", okLabel: "Delete" })) void liteRemoveFile(id).then(() => (changed(id), onChoose("")), fail);
  };
  const empty = async () => {
    if (await confirm(`Delete every row of ${project.database}? The tables stay. It is backed up first.`, { title: "Database", kind: "warning", okLabel: "Empty" })) act(liteEmpty(id));
  };
  /** Its own, or as Settings > Databases says. */
  const choice = (label: string, key: "confirm" | "before" | "daily", general: boolean, hint: string) => (
    <Line label={label} hint={hint}>
      <select aria-label={label} value={o[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">As in Settings ({general ? "on" : "off"})</option>
        <option value="on">On</option>
        <option value="off">Off</option>
      </select>
    </Line>
  );
  return (
    <div className="kp-page ko">
      {!none && (
        <Part title="Database" scope="Only on this computer">
          <Line label="Name" hint="In the list, in place of its file."><Text label="Name" value={o.name} placeholder={project.database} onDone={(name) => set({ name })} /></Line>
          <Line label="File" hint={project.loose ? undefined : "Git ignores it."}>
            <code>{project.database}</code>
            {!project.loose && <button className="db-button" onClick={() => setQuestion({ title: "Move the database", initial: project.database, placeholder: project.database, spaces: true, ok: "Move", run: (path) => act(liteMove(id, path.trim())) })}>Move…</button>}
          </Line>
          {!project.loose && (
            <Line label="The app" hint={`What ${paths.app} opens. It is shared with the project.`}>
              {project.main ? <span>Uses this database</span> : <button className="db-button" onClick={() => act(liteDefault(id))}>Use This Database</button>}
            </Line>
          )}
        </Part>
      )}
      {!project.loose && (
        <Part title="Code" scope="Shared with the project, in brisa.json">
          <Line label="Migrations" hint={`A folder with a .sql file for each one. It has ${project.migrations.length}.`}>
            <Text label="Migrations" value={paths.migrations} onDone={(to) => void go({ migrations: to.replace(/\/+$/, "") })} />
          </Line>
          <Line label="Opened by" hint={`What your app imports. It opens the database and runs its migrations. Queries are next to it, in ${folderOf(queryFile(paths, ""))}.`}>
            <Text label="Opened by" value={paths.app} onDone={(app) => void go({ app })} />
            <button className="db-button" onClick={() => openFile(`${root}/${paths.app}`)}>Open</button>
          </Line>
        </Part>
      )}
      {!none && (
        <>
          <Part title="Connection" scope="Only on this computer">
            <Line label="Relations" hint="SQLite only checks them when each connection asks for it. Your app has to turn them on too, as db/mod.ts does.">
              <label className="db-check"><input type="checkbox" aria-label="Check relations" checked={o.foreignKeys} onChange={(e) => set({ foreignKeys: e.target.checked })} /> Check them in Brisa</label>
            </Line>
            <Line label="Journal" hint={o.journal === "wal" ? "Your app can write while Brisa reads. It adds two files next to the database." : "One file, and whoever writes makes the others wait."}>
              <select aria-label="Journal" value={o.journal} onChange={(e) => set({ journal: e.target.value as LiteOptions["journal"] })}>
                <option value="wal">Write ahead (WAL)</option>
                <option value="delete">Rollback (DELETE)</option>
              </select>
            </Line>
            <Line label="Wait when busy" hint="How long to wait while another program writes."><input type="number" aria-label="Wait when busy" min={0} max={60} value={o.wait / 1000} onChange={(e) => set({ wait: Math.min(60, Math.max(0, Number(e.target.value) || 0)) * 1000 })} /> <span>seconds</span></Line>
          </Part>
          <Part title="Changes" scope="Only on this computer">
            <Line label="Read only" hint="Nothing in Brisa changes it: no rows, tables, queries or migrations.">
              <input type="checkbox" aria-label="Read only" checked={o.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} />
            </Line>
            {choice("Ask before a query changes it", "confirm", values["database.sqlite.confirmWrites"], "Off runs it at once.")}
          </Part>
          <Part title="Backups" scope="Only on this computer">
              {choice("Before a migration", "before", values["database.sqlite.backupBeforeMigration"], "Off also takes away the Undo of the last change of tables.")}
              {choice("Once a day", "daily", values["database.sqlite.dailyBackup"], "If it changed since the last one.")}
              <Line label="Keep" hint="The ones made by hand are not counted.">
                <Text label="Keep" value={o.keep === null ? "" : String(o.keep)} placeholder={`${values["database.sqlite.keepBackups"]}, as in Settings`} onDone={(n) => set({ keep: Number(n) > 0 ? Math.min(100, Math.round(Number(n))) : null })} />
              </Line>
          </Part>
          <Part title="Remove">
            <Line label="From the list" hint="Its file stays where it is."><button className="db-button" disabled={project.main} onClick={() => void liteForget(id).then(() => (changed(id), onChoose("")), fail)}>Remove</button></Line>
            {!project.loose && (
              <>
                <Line label="Rows" hint="Every row, not the tables."><button className="db-button" disabled={o.readOnly} onClick={() => void empty()}>Empty…</button></Line>
                <Line label="Database" hint={project.main ? "The app uses it. Choose another one for the app first." : "The whole file."}><button className="db-button" disabled={project.main || o.readOnly} onClick={() => void remove()}>Delete…</button></Line>
              </>
            )}
          </Part>
        </>
      )}
      <p className="hint">What is the same for every SQLite database is in <button className="krv-link kd-inline" onClick={() => showSettings("database")}>Settings &gt; Databases</button>.</p>
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

const Part = ({ title, scope, children }: { title: string; scope?: string; children: ReactNode }) => (
  <section>
    <h4>{title}{scope && <span className="hint">{scope}</span>}</h4>
    {children}
  </section>
);

const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="ko-line">
    <span>{label}</span>
    <div>
      <div className="ko-value">{children}</div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  </div>
);

/** Saved with Enter, or when it is left. */
function Text({ label, value, placeholder, onDone }: { label: string; value: string; placeholder?: string; onDone: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const done = () => { if (text.trim() !== value) onDone(text.trim()), setText(value); };
  return <input aria-label={label} value={text} placeholder={placeholder} spellCheck={false} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), done())} />;
}
