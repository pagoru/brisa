/** The part of the connection form that is for Deno KRV. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useProject } from "../../project";
import type { Connection } from "../api";
import { KeepHint, KeepSelect, useNoKeychain } from "../Keep";
import { krvFind, type Krv } from "./api";

export const freshKrv = (): Krv => ({ file: "", name: "", where: "file", path: "db/app.db", url: "", secrets: "file", migrations: "db/migrations" });

export function KrvForm({ c, change }: { c: Connection; change: (part: Partial<Connection>) => void }) {
  const { root } = useProject();
  const [found, setFound] = useState<{ file: string; name: string; tables: number }[]>();
  const noKeychain = useNoKeychain();
  const krv = c.krv!;
  const set = (part: Partial<Krv>) => change({ krv: { ...krv, ...part } });
  useEffect(() => void krvFind(root).then((all) => {
    setFound(all);
    if (!krv.file && all[0]) set({ file: all[0].file, name: all[0].name });
  }), []);
  const browse = async () => {
    const path = await open({ multiple: false });
    if (path) set({ path: String(path) });
  };
  const remote = krv.where !== "file";
  const secret = (label: string, name: string) => <label>{label} <input name={name} type="password" autoComplete="off" placeholder="As passed to openKRV" /></label>;
  return (
    <>
      <label>
        Tables
        <select value={`${krv.file} ${krv.name}`} onChange={(e) => { const [file, name] = e.target.value.split(" "); set({ file, name }); }}>
          {found?.map((f) => <option key={f.file + f.name} value={`${f.file} ${f.name}`}>{f.name} in {f.file} ({f.tables} tables)</option>)}
        </select>
      </label>
      <p className="hint krv-under">Found in this project: what defineKRV gives. Brisa runs that file with the project's Deno.</p>
      <label>
        Database
        <select value={krv.where} onChange={(e) => { const where = e.target.value as Krv["where"]; set({ where, secrets: where === "file" ? "file" : "saved" }); }}>
          <option value="file">A file</option>
          <option value="url">Remote, such as Deno Deploy</option>
          <option value="default">Deno's default place for this project</option>
        </select>
      </label>
      {krv.where === "file" && (
        <label>
          File
          <span className="db-file">
            <input required value={krv.path} onChange={(e) => set({ path: e.target.value })} />
            <button type="button" onClick={() => void browse()}>Browse…</button>
          </span>
        </label>
      )}
      {krv.where === "url" && (
        <>
          <label>Address <input required value={krv.url} placeholder="https://api.deno.com/databases/…/connect" onChange={(e) => set({ url: e.target.value.trim() })} /></label>
          <label>Access token <input type="password" autoComplete="off" placeholder="Asked when it connects" /></label>
        </>
      )}
      <label>
        Secrets
        <select value={krv.secrets} onChange={(e) => set({ secrets: e.target.value as Krv["secrets"] })}>
          {!remote && <option value="file">From {krv.path || "the file"}.secrets</option>}
          <option value="env">From variables of the project's .env</option>
          <option value="saved">Typed here</option>
        </select>
      </label>
      {krv.secrets === "env" && (
        <>
          <label>Key <input defaultValue="KRV_KEY" /></label>
          <label>Pepper <input defaultValue="KRV_PEPPER" /></label>
        </>
      )}
      {krv.secrets === "saved" && <>{secret("Key", "key")}{secret("Pepper", "pepper")}</>}
      {(krv.secrets === "saved" || krv.where === "url") && (
        <>
          <label>Save them <KeepSelect value={c.keep} noKeychain={noKeychain} onChange={(keep) => change({ keep })} /></label>
          <KeepHint value={c.keep} noKeychain={noKeychain} />
        </>
      )}
      <label>Migrations <input value={krv.migrations} placeholder="No migrations" onChange={(e) => set({ migrations: e.target.value })} /></label>
      <p className="hint krv-under">Connecting never runs a migration. It tells which ones are pending.</p>
    </>
  );
}
