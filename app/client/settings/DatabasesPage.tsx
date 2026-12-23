/** Settings > Databases: the kinds of database that Brisa works with, which are on, and the page of the selected one. */
import { useEffect, useState, type ReactNode } from "react";
import { languagePrograms, type LanguageProgram } from "../backend";
import type { Connection } from "../database/api";
import type { Kind } from "../database/kinds";
import { krvDatabases, krvFind, type KrvDatabase } from "../database/krv/api";
import { kvDatabases, kvFind } from "../database/kv/api";
import { useDatabases } from "../database/store";
import { useProject } from "../project";
import { useSettings } from "./store";

/** Tells the Database card which one to show. */
export const SHOW_DATABASE = "brisa:show-database";

type Props = {
  /** The kinds to list: all of them, or those a search names. */
  shown: Kind[];
  open: boolean;
  /** The switch of a kind. */
  toggle: (kind: Kind) => ReactNode;
  /** Its other settings, as rows. */
  rows: (kind: Kind) => ReactNode;
};

export function DatabasesPage({ shown, open, toggle, rows }: Props) {
  const { root } = useProject();
  const { values } = useSettings();
  const { connections = [] } = useDatabases(root);
  const [selected, select] = useState(shown[0]?.id);
  const [files, setFiles] = useState<KrvDatabase[]>([]);
  const [used, setUsed] = useState<{ version: string } | null>(null);
  const [plain, setPlain] = useState<KrvDatabase[]>([]);
  const [found, setFound] = useState<{ file: string } | null>(null);
  const [deno, setDeno] = useState<LanguageProgram>();
  useEffect(() => {
    if (!open) return;
    void krvDatabases(root).then(setFiles, () => setFiles([]));
    void kvDatabases(root).then(setPlain, () => setPlain([]));
    void kvFind(root).then(setFound, () => setFound(null));
    void krvFind(root).then(setUsed, () => setUsed(null));
    void languagePrograms(root, "typescript", "", "").then((all) => setDeno(all.find((p) => p.name === "deno")), () => {});
  }, [root, open, values["database.krv.enabled"], values["database.kv.enabled"]]);

  const kind = shown.find((it) => it.id === selected) ?? shown[0];
  if (!kind) return null;
  const here = (it: Kind) => it.id === "krv" ? files.length : it.id === "kv" ? plain.length : connections.filter((c) => c.kind === it.id).length;
  const uses = (it: Kind) => (it.id === "krv" ? !!used : it.id === "kv" && !!found);
  const said = (it: Kind) => {
    const n = here(it), what = it.id !== "mysql" ? "database" : "connection";
    if (!values[it.enabled]) return uses(it) ? "Off, and this project uses it" : "Off";
    return n ? `On, ${n} ${what}${n === 1 ? "" : "s"} here` : "On";
  };
  const on = values[kind.enabled];
  return (
    <div className="languages-page">
      <div className="languages-split">
        <div className="languages-list" role="listbox" aria-label="Databases">
          {shown.map((it) => (
            <button key={it.id} role="option" aria-selected={it === kind} className={`language-item${it === kind ? " on" : ""}`} onClick={() => select(it.id)}>
              <span className="logo">{it.icon}</span>
              <span className="text">
                <b>{it.name}</b>
                <span>{it.short}</span>
                <span>{said(it)}</span>
              </span>
              <span className={`dot ${values[it.enabled] ? "good" : uses(it) ? "warn" : ""}`} />
            </button>
          ))}
        </div>
        <div className="languages-detail">
          <div className="language-page">
            <div className="language-head">
              <span className="logo">{kind.icon}</span>
              <div>
                <h3>{kind.name}</h3>
                <p>{kind.about}</p>
              </div>
            </div>
            <div className="group">{toggle(kind)}</div>
            {!on && (
              <div className="group">
                <div className="option">
                  <div className="about">
                    <div className="title">What it adds</div>
                    <p>{kind.gives.join(", ")}.</p>
                  </div>
                </div>
              </div>
            )}
            {on && (
              <>
                <div className="group">
                  <div className="option heading"><div className="title">In this project</div></div>
                  {kind.id !== "mysql"
                    ? (kind.id === "krv" ? files : plain).map((f) => <Line key={f.id} name={f.name} detail={f.main ? "Used by the app" : f.detail} id={f.id} />)
                    : connections.filter((c: Connection) => c.kind === kind.id).map((c) => <Line key={c.id} name={c.name} detail={`${c.user}@${c.host}`} id={c.id} />)}
                  {!here(kind) && <div className="option"><p>None yet. Add one in the Database panel.</p></div>}
                </div>
                {kind.id === "krv" && (
                  <div className="group">
                    <div className="option heading"><div className="title">Tools</div></div>
                    <Tool name="deno" ok={!!deno?.version || !!deno?.path} detail={deno?.version ?? "The version that the project pins"} text="Opens the database and runs the calls." />
                    <Tool name="@da/deno-krv" ok={!!used} detail={used?.version ?? "Added to deno.json with the first table"} text="The library behind the tables. Brisa uses the version of the project." />
                  </div>
                )}
                {kind.id === "kv" && (
                  <div className="group">
                    <div className="option heading"><div className="title">Tools</div></div>
                    <Tool name="deno" ok={!!deno?.version || !!deno?.path} detail={deno?.version ?? "The version that the project pins"} text="Opens the database and runs the calls. Nothing else is needed." />
                    <Tool name="Deno.openKv" ok={!!found} detail={found?.file ?? "Written with the first database"} text="Where the project opens it. Calls use the same file." />
                  </div>
                )}
                {rows(kind)}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const Line = ({ name, detail, id }: { name: string; detail: string; id: string }) => (
  <div className="option">
    <div className="about">
      <div className="title">{name}</div>
      <p>{detail}</p>
    </div>
    <button className="action" onClick={() => dispatchEvent(new CustomEvent(SHOW_DATABASE, { detail: id }))}>Open</button>
  </div>
);

const Tool = ({ name, ok, detail, text }: { name: string; ok: boolean; detail: string; text: string }) => (
  <div className="option">
    <div className="about">
      <div className="title">{name} <span className={`badge ${ok ? "good" : ""}`}>{ok ? "Found" : "Not needed yet"}</span></div>
      <p>{text}</p>
      <p>{detail}</p>
    </div>
  </div>
);
