/** The settings of one Deno KV database: where it is, what may change it and its backups. Each is saved as it changes. */
import { useState } from "react";
import { ask as confirm } from "../../dialog";
import { NameDialog, type Question } from "../../git/popups";
import { showSettings, useProject } from "../../project";
import { useSettings } from "../../settings/store";
import { changed, folderOf } from "../krv/api";
import { Line, Part, Text } from "../krv/Options";
import { fail } from "../krv/use";
import { kvApp, kvClear, kvDefault, kvForget, kvMove, kvRemoveFile, kvSet, type KvInfo, type KvOptions } from "./api";

export function Options({ id, project, onChoose }: { id: string; project: KvInfo; onChoose: (id: string) => void }) {
  const { openFile, root } = useProject();
  const { values } = useSettings();
  const { options: o, app } = project;
  const [question, setQuestion] = useState<Question>();
  const act = (work: Promise<unknown>) => void work.then(() => changed(id), fail);
  const set = (part: Partial<KvOptions>) => act(kvSet(id, part));
  const gone = (work: Promise<unknown>) => void work.then(() => (changed(id), onChoose("")), fail);
  const remove = async () => {
    if (await confirm(`Delete ${project.database}? Its backups stay in ${folderOf(project.database)}backups.`, { title: "Database", kind: "warning", okLabel: "Delete" })) gone(kvRemoveFile(id));
  };
  const empty = async () => {
    if (await confirm(`Delete the ${project.entries} entries of ${project.database}? It is backed up first.`, { title: "Database", kind: "warning", okLabel: "Empty" })) act(kvClear(id, "[]"));
  };
  const choice = (label: string, key: "confirm" | "daily", general: boolean, hint: string) => (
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
      {project.database && (
        <Part title="Database" scope="Only on this computer">
          <Line label="Name" hint="In the list, in place of its file."><Text label="Name" value={o.name} placeholder={project.database} onDone={(name) => set({ name })} /></Line>
          <Line label={project.remote ? "Address" : "File"} hint={project.remote ? "Remote, such as Deno Deploy." : "Git ignores it."}>
            <code>{project.database}</code>
            {!project.remote && <button className="db-button" onClick={() => setQuestion({ title: "Move the database", initial: project.database, spaces: true, ok: "Move", run: (path) => act(kvMove(id, path.trim())) })}>Move…</button>}
          </Line>
          {project.remote
            ? <Line label="Access token" hint="Of Deno Deploy. Kept in the keychain."><input type="password" aria-label="Access token" autoComplete="off" placeholder="Unchanged" /></Line>
            : <Line label="The app" hint={`What ${app} opens. It is shared with the project.`}>{project.main ? <span>Uses this database</span> : <button className="db-button" onClick={() => act(kvDefault(id))}>Use This Database</button>}</Line>}
        </Part>
      )}
      <Part title="Code" scope="Shared with the project, in brisa.json">
        <Line label="Opened by" hint={`The file with Deno.openKv, which your app imports. Calls are next to it, in ${folderOf(app)}calls.`}>
          <Text label="Opened by" value={app} onDone={(path) => act(kvApp(id, path))} />
          <button className="db-button" onClick={() => openFile(`${root}/${app}`)}>Open</button>
        </Line>
      </Part>
      {project.database && (
        <>
          <Part title="Changes" scope="Only on this computer">
            <Line label="Read only" hint="Nothing in Brisa changes it: no entries and no calls. Good for production.">
              <input type="checkbox" aria-label="Read only" checked={o.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} />
            </Line>
            {project.remote
              ? <Line label="Ask before a call writes"><span>Always, as it is remote</span></Line>
              : choice("Ask before a call writes", "confirm", values["database.kv.confirmWrites"], "Off runs it at once.")}
          </Part>
          {!project.remote && (
            <Part title="Backups" scope="Only on this computer">
              {choice("Once a day", "daily", values["database.kv.dailyBackup"], "If it changed since the last one.")}
              <Line label="Keep" hint="The ones made by hand are not counted.">
                <Text label="Keep" value={o.keep === null ? "" : String(o.keep)} placeholder={`${values["database.kv.keepBackups"]}, as in Settings`} onDone={(n) => set({ keep: Number(n) > 0 ? Math.min(100, Math.round(Number(n))) : null })} />
              </Line>
            </Part>
          )}
          <Part title="Remove">
            <Line label="From the list" hint="The database stays where it is."><button className="db-button" disabled={project.main} onClick={() => gone(kvForget(id))}>Remove</button></Line>
            {!project.remote && (
              <>
                <Line label="Entries" hint="Every one of them."><button className="db-button" disabled={o.readOnly} onClick={() => void empty()}>Empty…</button></Line>
                <Line label="Database" hint={project.main ? "The app uses it. Choose another one for the app first." : "The file."}><button className="db-button" disabled={project.main || o.readOnly} onClick={() => void remove()}>Delete…</button></Line>
              </>
            )}
          </Part>
        </>
      )}
      <p className="hint">What is the same for every Deno KV database is in <button className="krv-link kd-inline" onClick={() => showSettings("database")}>Settings &gt; Databases</button>.</p>
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
    </div>
  );
}
