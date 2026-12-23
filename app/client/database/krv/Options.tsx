/** The settings of one database: where it is, where its code is, its secrets, what may change it and its backups. Each is saved as it changes. */
import { useEffect, useState, type ReactNode } from "react";
import { ask as confirm } from "../../dialog";
import { NameDialog, type Question } from "../../git/popups";
import { showSettings, useProject } from "../../project";
import { useSettings } from "../../settings/store";
import { KeepSelect, useNoKeychain } from "../Keep";
import type { Keep } from "../api";
import { backupsOf, callFile, changed, folderOf, krvDefault, krvEmpty, krvForget, krvMove, krvPaths, krvRemoveFile, krvSet, krvThere, type KrvOptions, type KrvPaths, type KrvProject } from "./api";
import { fail } from "./use";

type Props = { id: string; project: KrvProject; onChoose: (id: string) => void };

export function Options({ id, project, onChoose }: Props) {
  const { openFile, root } = useProject();
  const { values } = useSettings();
  const { options: o, paths } = project;
  const [question, setQuestion] = useState<Question>();
  const [keep, setKeep] = useState<Keep>("keychain");
  const noKeychain = useNoKeychain();
  const none = !project.database;
  const act = (work: Promise<unknown>) => void work.then(() => changed(id), fail);
  const set = (part: Partial<KrvOptions>) => act(krvSet(id, part));
  const go = async (part: Partial<KrvPaths>) => {
    const [[key, to]] = Object.entries(part) as [keyof KrvPaths, string][];
    if (!to || to === paths[key]) return;
    if (!await krvThere(root, to) && !await confirm(`${to} does not exist. Move ${paths[key]} there? The imports that Brisa wrote change with it.`, { title: "Database", okLabel: "Move" })) return changed(id);
    act(krvPaths(id, part));
  };
  const remove = async () => {
    if (await confirm(`Delete ${project.database}, with its secrets? Its backups stay in ${backupsOf(project)}.`, { title: "Database", kind: "warning", okLabel: "Delete" })) void krvRemoveFile(id).then(() => (changed(id), onChoose("")), fail);
  };
  const empty = async () => {
    if (await confirm(`Delete every row of ${project.database}? The tables stay. It is backed up first.`, { title: "Database", kind: "warning", okLabel: "Empty" })) act(krvEmpty(id));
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
          <Line label={project.remote ? "Address" : "File"} hint={project.remote ? "Remote, such as Deno Deploy." : "Git ignores it."}>
            <code>{project.database}</code>
            {!project.remote && !project.loose && <button className="db-button" onClick={() => setQuestion({ title: "Move the database", initial: project.database, placeholder: project.database, spaces: true, ok: "Move", run: (path) => act(krvMove(id, path.trim())) })}>Move…</button>}
          </Line>
          {!project.loose && !project.remote && (
            <Line label="The app" hint={`What ${paths.app} opens. It is shared with the project.`}>
              {project.main ? <span>Uses this database</span> : <button className="db-button" onClick={() => act(krvDefault(id))}>Use This Database</button>}
            </Line>
          )}
        </Part>
      )}
      {!project.loose && (
        <Part title="Code" scope="Shared with the project, in brisa.json">
          <Line label="Tables" hint="The file with defineKRV. The diagram reads it and writes it.">
            <Text label="Tables" value={paths.tables} onDone={(tables) => void go({ tables })} />
            <button className="db-button" onClick={() => openFile(`${root}/${paths.tables}`)}>Open</button>
          </Line>
          <Line label="Migrations" hint={`A folder with a file for each one. It has ${project.migrations.length}.`}>
            <Text label="Migrations" value={paths.migrations} onDone={(to) => void go({ migrations: to.replace(/\/+$/, "") })} />
          </Line>
          <Line label="Opened by" hint={`The file with openKRV, which your app imports. Calls are next to it, in ${folderOf(callFile(paths, ""))}.`}>
            <Text label="Opened by" value={paths.app} onDone={(app) => void go({ app })} />
            <button className="db-button" onClick={() => openFile(`${root}/${paths.app}`)}>Open</button>
          </Line>
        </Part>
      )}
      {!none && (
        <>
          <Part title="Secrets" scope="Only on this computer">
            <Line label="Key and pepper" hint="They open encrypted fields and check passwords. Without the right ones those fields cannot be read.">
              <select aria-label="Key and pepper" value={o.secrets} onChange={(e) => set({ secrets: e.target.value as KrvOptions["secrets"] })}>
                {!project.remote && <option value="file">From {project.database}.secrets</option>}
                <option value="env">From variables of .env</option>
                <option value="typed">Typed here</option>
              </select>
            </Line>
            {o.secrets === "env" && (
              <Line label="Variables">
                <Text label="Variable of the key" value={o.keyName} onDone={(keyName) => set({ keyName })} />
                <Text label="Variable of the pepper" value={o.pepperName} onDone={(pepperName) => set({ pepperName })} />
              </Line>
            )}
            {o.secrets === "typed" && (
              <>
                <Line label="Key"><input type="password" aria-label="Key" autoComplete="off" /></Line>
                <Line label="Pepper"><input type="password" aria-label="Pepper" autoComplete="off" /></Line>
                <Line label="Save them"><KeepSelect value={keep} noKeychain={noKeychain} onChange={setKeep} /></Line>
              </>
            )}
            {project.remote && <Line label="Access token" hint="Of Deno Deploy."><input type="password" aria-label="Access token" autoComplete="off" placeholder="Unchanged" /></Line>}
          </Part>
          <Part title="Changes" scope="Only on this computer">
            <Line label="Read only" hint="Nothing in Brisa changes it: no rows, tables, calls or migrations. Good for production.">
              <input type="checkbox" aria-label="Read only" checked={o.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} />
            </Line>
            {project.remote
              ? <Line label="Ask before a call changes rows"><span>Always, as it is remote</span></Line>
              : choice("Ask before a call changes rows", "confirm", values["database.krv.confirmWrites"], "Off runs it at once.")}
          </Part>
          {!project.remote && (
            <Part title="Backups" scope="Only on this computer">
              {choice("Before a migration", "before", values["database.krv.backupBeforeMigration"], "Off also takes away the Undo of the last change of tables.")}
              {choice("Once a day", "daily", values["database.krv.dailyBackup"], "If it changed since the last one.")}
              <Line label="Keep" hint="The ones made by hand are not counted.">
                <Text label="Keep" value={o.keep === null ? "" : String(o.keep)} placeholder={`${values["database.krv.keepBackups"]}, as in Settings`} onDone={(n) => set({ keep: Number(n) > 0 ? Math.min(100, Math.round(Number(n))) : null })} />
              </Line>
            </Part>
          )}
          <Part title="Remove">
            <Line label="From the list" hint="Its file stays where it is."><button className="db-button" disabled={project.main} onClick={() => void krvForget(id).then(() => (changed(id), onChoose("")), fail)}>Remove</button></Line>
            {!project.remote && !project.loose && (
              <>
                <Line label="Rows" hint="Every row, not the tables."><button className="db-button" disabled={o.readOnly} onClick={() => void empty()}>Empty…</button></Line>
                <Line label="Database" hint={project.main ? "The app uses it. Choose another one for the app first." : "The file and its secrets."}><button className="db-button" disabled={project.main || o.readOnly} onClick={() => void remove()}>Delete…</button></Line>
              </>
            )}
          </Part>
        </>
      )}
      <p className="hint">What is the same for every Deno KRV database is in <button className="krv-link kd-inline" onClick={() => showSettings("database")}>Settings &gt; Databases</button>.</p>
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}

export const Part = ({ title, scope, children }: { title: string; scope?: string; children: ReactNode }) => (
  <section>
    <h4>{title}{scope && <span className="hint">{scope}</span>}</h4>
    {children}
  </section>
);

export const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="ko-line">
    <span>{label}</span>
    <div>
      <div className="ko-value">{children}</div>
      {hint && <span className="hint">{hint}</span>}
    </div>
  </div>
);

/** Saved with Enter, or when it is left. */
export function Text({ label, value, placeholder, onDone }: { label: string; value: string; placeholder?: string; onDone: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const done = () => { if (text.trim() !== value) onDone(text.trim()), setText(value); };
  return <input aria-label={label} value={text} placeholder={placeholder} spellCheck={false} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), done())} />;
}
