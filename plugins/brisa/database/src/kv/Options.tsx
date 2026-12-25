/** The settings of one Deno KV database: where it is, what may change it and its backups. Each is saved as it changes. */
import { useState } from "react";
import { ask as confirm } from "@brisa/parts/dialog";
import { NameDialog, type Question } from "@brisa/parts/git/popups";
import { showSettings, useProject } from "@brisa/parts/project";
import { useSettings } from "@brisa/parts/settings/store";
import { changed, folderOf } from "../krv/api";
import { Choice } from "../krv/Options";
import { Line, Part, Text } from "@brisa/parts/database/Parts";
import { fail } from "../krv/use";
import { TokenForm } from "./Remote";
import { clear } from "./use";
import { kvApp, kvDefault, kvForget, kvMove, kvRemoveFile, kvSet, type KvInfo, type KvOptions } from "./api";

export function Options({ id, project, onChoose }: { id: string; project: KvInfo; onChoose: (id: string) => void }) {
  const { openFile, root } = useProject();
  const { values } = useSettings();
  const { options: o, app } = project;
  const [question, setQuestion] = useState<Question>();
  const act = (work: Promise<unknown>) => void work.then(() => changed(id), fail);
  const set = (part: Partial<KvOptions>) => act(kvSet(id, part));
  const gone = (work: Promise<unknown>) => void work.then(() => (changed(id), onChoose("")), fail);
  const remove = async () => {
    if (await confirm(`Delete ${project.database}? It is backed up first, and its backups stay in ${project.own ? "a folder next to it" : `${project.folder}backups`}.`, { title: "Database", kind: "warning", okLabel: "Delete" })) gone(kvRemoveFile(id));
  };
  const choice = (label: string, key: "confirm" | "daily", general: boolean, hint: string) => <Choice label={label} hint={hint} value={o[key]} general={general} onChange={(value) => set({ [key]: value })} />;
  return (
    <div className="kp-page ko">
      {project.database && (
        <Part title="Database" scope="Only on this computer">
          <Line label="Name" hint="In the list, in place of its file."><Text label="Name" value={o.name} placeholder={project.database} onDone={(name) => set({ name })} /></Line>
          <Line label={project.remote ? "Address" : "File"} hint={project.remote ? "Remote, such as Deno Deploy." : project.own ? "Deno keeps it for this project, outside of it. Deno.openKv() opens it." : "Git ignores it."}>
            <code>{project.database}</code>
            {!project.remote && !project.own && <button className="db-button" onClick={() => setQuestion({ title: "Move the database", initial: project.database, spaces: true, ok: "Move", run: (path) => void kvMove(id, path.trim()).then((next) => (changed(id), onChoose(next)), fail) })}>Move…</button>}
          </Line>
          {project.remote
            ? <Line label="Access token"><TokenForm id={id} onDone={() => changed(id)} /></Line>
            : <Line label="The app" hint={project.there ? `What ${app} opens. It is shared with the project.` : `It writes ${app}, which opens this database.`}>{project.main ? <span>Uses this database</span> : <button className="db-button" onClick={() => act(kvDefault(id))}>Use This Database</button>}</Line>}
        </Part>
      )}
      <Part title="Code" scope="Shared with the project, in brisa.json">
        <Line label="Opened by" hint={`The file with Deno.openKv, which your app imports. Calls are next to it, in ${folderOf(app)}calls.`}>
          <Text label="Opened by" value={app} onDone={(path) => act(kvApp(id, path))} />
          <button className="db-button" disabled={!project.there} onClick={() => openFile(`${root}/${app}`)}>Open</button>
        </Line>
      </Part>
      {project.database && (
        <>
          <Part title="Changes" scope="Only on this computer">
            <Line label="Refresh every" hint={`Seconds. Shows what your app changed. 0 is never.${project.remote ? " Each time reads the database over the network." : ""}`}>
              <Text label="Refresh every" value={o.refresh === null ? "" : String(o.refresh)} placeholder={project.remote ? "Never" : `${values["database.kv.refresh"]}, as in Settings`} onDone={(n) => set({ refresh: n !== "" && Number(n) >= 0 ? Math.min(3600, Math.round(Number(n))) : null })} />
            </Line>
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
                <Line label="Everything in it" hint="It is backed up first."><button className="db-button" disabled={o.readOnly} onClick={() => void clear(id, project.database)}>Clear Database…</button></Line>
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
