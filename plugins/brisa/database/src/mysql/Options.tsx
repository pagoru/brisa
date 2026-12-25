/** The settings of one database: where it is, where its code is, how its server is reached, what may change it and its backups. Each is saved as it changes. */
import { ask as confirm } from "@brisa/parts/dialog";
import { showSettings, useProject } from "@brisa/parts/project";
import { useSettings } from "@brisa/parts/settings/store";
import type { Keep } from "@brisa/parts/database/api";
import { KeepSelect, useNoKeychain } from "@brisa/parts/database/Keep";
import { Choice } from "../krv/Options";
import { Line, Part, Text } from "@brisa/parts/database/Parts";
import { changed, folderOf, myDefault, myDropDatabase, myPaths, mySet, myThere, queryFile, type Env, type MyOptions, type MyPaths, type MyProject } from "./api";
import { useSure } from "./sure";
import { ENVS, fail } from "./use";

type Props = { id: string; project: MyProject; onChoose: (id: string) => void; /** The form of its connection. */ onEdit: () => void; /** Asks to drop its tables. */ onClear: () => void; onForget: () => void };

export function Options({ id, project, onChoose, onEdit, onClear, onForget }: Props) {
  const { openFile, root } = useProject();
  const { values } = useSettings();
  const { options: o, paths, server } = project;
  const sure = useSure(), noKeychain = useNoKeychain();
  const act = (work: Promise<unknown>) => void work.then(() => changed(id), fail);
  const set = (part: Partial<MyOptions>) => act(mySet(id, { ...o, ...part }));
  const go = async (part: Partial<MyPaths>) => {
    const [[key, to]] = Object.entries(part) as [keyof MyPaths, string][];
    if (!to || to === paths[key]) return;
    if (await myThere(root, to) === null && !await confirm(`${to} does not exist. Move ${paths[key]} there? The imports that Brisa wrote change with it.`, { title: "Database", okLabel: "Move" })) return changed(id);
    act(myPaths(root, { ...paths, ...part }));
  };
  const remove = async () => {
    if (await sure({ always: true, text: `Delete the database ${project.database} from ${server.host}, with all its tables? It is backed up first, in ${project.backups}.`, ok: "Delete" })) void myDropDatabase(id).then(() => (changed(id), onChoose("")), fail);
  };
  /** Its own, or as Settings > Databases says. */
  const choice = (label: string, key: "confirm" | "before" | "daily", general: boolean, hint: string) => <Choice label={label} hint={hint} value={o[key]} general={general} onChange={(value) => set({ [key]: value })} />;
  return (
    <div className="kp-page ko">
      <Part title="Database" scope="Only on this computer">
        <Line label="Name" hint="In the list, in place of the server's."><Text label="Name" value={o.name} placeholder={server.name} onDone={(name) => set({ name })} /></Line>
        <Line label="Where it is" hint={ENVS[o.env].about}>
          <select aria-label="Where it is" value={o.env} onChange={(e) => { const env = e.target.value as Env; set({ env, askName: env === "production", ...(env === "production" && { readOnly: true }) }); }}>
            {(Object.keys(ENVS) as Env[]).map((env) => <option key={env} value={env}>{ENVS[env].name}</option>)}
          </select>
        </Line>
        {!project.loose && (
          <Line label="The app" hint="Writes DATABASE_URL to .env, which git ignores.">
            {project.main ? <span>Uses this database on this computer</span> : <button className="db-button" onClick={() => act(myDefault(id))}>Use This Database</button>}
          </Line>
        )}
      </Part>
      <Part title="Server" scope="Only on this computer">
        <Line label="Address" hint={`${server.tls[0].toUpperCase()}${server.tls.slice(1)}${server.ssh ? `, through the SSH host ${server.ssh.host}` : ""}. ${server.version}.`}><code>{server.user}@{server.host}:{server.port}</code><button className="db-button" onClick={onEdit}>Edit…</button></Line>
        <Line label="Password"><KeepSelect value={server.keep} noKeychain={noKeychain} onChange={(keep: Keep) => act(mySet(id, o, keep))} /></Line>
        <Line label="Stop a query after" hint="One that only reads. Changes are never stopped halfway. 0 waits forever."><input type="number" aria-label="Stop a query after" min={0} max={3600} value={o.limit} onChange={(e) => set({ limit: Math.min(3600, Math.max(0, Number(e.target.value) || 0)) })} /> <span>seconds</span></Line>
        <Line label="Wait for others" hint="A change of a table waits for the queries that use it, and holds up the new ones meanwhile. After this it gives up and changes nothing."><input type="number" aria-label="Wait for others" min={1} max={120} value={o.wait} onChange={(e) => set({ wait: Math.min(120, Math.max(1, Number(e.target.value) || 1)) })} /> <span>seconds</span></Line>
      </Part>
      {!project.loose && (
        <Part title="Code" scope="Shared with the project, in brisa.json">
          <Line label="Migrations" hint={`A folder with a .sql file for each one. It has ${project.migrations.length}.`}>
            <Text label="Migrations" value={paths.migrations} onDone={(to) => void go({ migrations: to.replace(/\/+$/, "") })} />
          </Line>
          <Line label="Opened by" hint={`What your app imports. It connects and runs the migrations, one app at a time. Queries are next to it, in ${folderOf(queryFile(paths, ""))}.`}>
            <Text label="Opened by" value={paths.app} onDone={(app) => void go({ app })} />
            <button className="db-button" onClick={() => openFile(`${root}/${paths.app}`)}>Open</button>
          </Line>
        </Part>
      )}
      <>
          <Part title="Changes" scope="Only on this computer">
            <Line label="Refresh every" hint="Seconds. Shows what your app changed. 0 is never.">
              <Text label="Refresh every" value={o.refresh === null ? "" : String(o.refresh)} placeholder={o.env === "local" ? `${values["database.mysql.refresh"]}, as in Settings` : "Never"} onDone={(n) => set({ refresh: n !== "" && Number(n) >= 0 ? Math.min(3600, Math.round(Number(n))) : null })} />
            </Line>
            <Line label="Read only" hint="Nothing in Brisa changes it: no rows, tables, queries or migrations.">
              <input type="checkbox" aria-label="Read only" checked={o.readOnly} onChange={(e) => set({ readOnly: e.target.checked })} />
            </Line>
            <Line label="Ask for its name" hint="Before a query, a migration or anything else changes it."><input type="checkbox" aria-label="Ask for its name" checked={o.askName} onChange={(e) => set({ askName: e.target.checked })} /></Line>
            {!o.askName && choice("Ask before a query changes it", "confirm", values["database.mysql.confirmWrites"], "Off runs it at once.")}
          </Part>
          <Part title="Backups" scope="Only on this computer">
              {choice("Before a migration", "before", values["database.mysql.backupBeforeMigration"], "Off also takes away the Undo of the last change of tables.")}
              {choice("Once a day", "daily", values["database.mysql.dailyBackup"], "If it changed since the last one.")}
              <Line label="Keep" hint="The ones made by hand are not counted.">
                <Text label="Keep" value={o.keep === null ? "" : String(o.keep)} placeholder={`${values["database.mysql.keepBackups"]}, as in Settings`} onDone={(n) => set({ keep: Number(n) > 0 ? Math.min(100, Math.round(Number(n))) : null })} />
              </Line>
              <Line label="Not over" hint="A bigger one is only backed up by hand."><input type="number" aria-label="Not over" min={1} max={100000} value={o.most} onChange={(e) => set({ most: Math.max(1, Number(e.target.value) || 1) })} /> <span>MB</span></Line>
          </Part>
          <Part title="Remove">
            <Line label="From the list" hint="Nothing on the server changes."><button className="db-button" onClick={onForget}>Remove</button></Line>
            <Line label="Everything in it" hint={`${project.loose ? "Its tables with their rows, and its functions." : "Its migrations can run again after that."} It is backed up first.`}><button className="db-button" disabled={o.readOnly} onClick={onClear}>Clear Database…</button></Line>
            {!project.loose && (
              <>
                <Line label="Database" hint={project.main ? "The app uses it. Choose another one for the app first." : "All of it, from the server."}><button className="db-button" disabled={project.main || o.readOnly} onClick={() => void remove()}>Delete…</button></Line>
              </>
            )}
          </Part>
      </>
      <p className="hint">What is the same for every MySQL database is in <button className="krv-link kd-inline" onClick={() => showSettings("database")}>Settings &gt; Databases</button>.</p>
    </div>
  );
}
