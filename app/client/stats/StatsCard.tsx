/** Lines, files and sizes by format, and how git history got them there. */
import { invoke } from "@tauri-apps/api/core";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useMemo, useState } from "react";
import { useProject } from "../project";
import { byFormat, bytes, count, type FileStat, type History } from "./data";
import { Growth } from "./Growth";
import { Replay } from "./Replay";
import "./stats.css";

type Page = "files" | "growth" | "replay";
type Loaded<T> = { data?: T; error: string };

/** Read when first needed and on Refresh: counting every file is too much to redo on each save. */
function useStats<T>(command: string, root: string, wanted: boolean, round: number): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { round?: number }>({ error: "" });
  useEffect(() => {
    if (!wanted || state.round === round) return;
    setState((old) => ({ ...old, round }));
    invoke<T>(command, { root }).then(
      (data) => setState({ data, error: "", round }),
      (e) => setState({ error: String(e), round }),
    );
  }, [wanted, round]);
  return state;
}

export function StatsCard({ api, params }: IDockviewPanelProps<{ page?: Page }>) {
  const { root, openFile, persist } = useProject();
  const page = params.page ?? "files";
  const [visible, setVisible] = useState(api.isVisible);
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);
  const [round, setRound] = useState(0);
  const files = useStats<FileStat[]>("stats_files", root, visible && page === "files", round);
  const history = useStats<History>("stats_history", root, visible && page !== "files", round);

  const tab = (name: Page, label: string) => (
    <button
      className={page === name ? "on" : ""}
      onClick={() => {
        api.updateParameters({ page: name });
        persist();
      }}
    >
      {label}
    </button>
  );
  const wait = (state: Loaded<unknown>, text: string) =>
    <div className={state.error ? "center error" : "center"}>{state.error || text}</div>;

  return (
    <div className="stats">
      <div className="stats-bar">
        {tab("files", "Files")}
        {tab("growth", "Growth")}
        {tab("replay", "Replay")}
        <span className="stats-gap" />
        <button onClick={() => setRound(round + 1)}>Refresh</button>
      </div>
      <div className="stats-page">
        {page === "files"
          ? files.data ? <Files files={files.data} onOpen={(path) => openFile(`${root}/${path}`)} /> : wait(files, "Counting…")
          : !history.data
          ? wait(history, "Reading history…")
          : !history.data.commits.length
          ? <div className="center">No git history yet</div>
          : page === "growth"
          ? <Growth history={history.data} />
          : <Replay history={history.data} visible={visible} />}
      </div>
    </div>
  );
}

const COLUMNS = ["format", "files", "lines", "average", "largest", "size"] as const;
type Column = (typeof COLUMNS)[number];
const LABELS: Record<Column, string> =
  { format: "Format", files: "Files", lines: "Lines", average: "Lines per file", largest: "Longest", size: "Size" };

function Files({ files, onOpen }: { files: FileStat[]; onOpen: (path: string) => void }) {
  const [sort, setSort] = useState<Column>("lines");
  const rows = useMemo(
    () => byFormat(files).map((row) => ({ ...row, average: Math.round(row.lines / row.files) })),
    [files],
  );
  const sorted = [...rows].sort((a, b) =>
    sort === "format" ? a.format.localeCompare(b.format) : b[sort] - a[sort]);
  const total = rows.reduce(
    (all, row) => ({ files: all.files + row.files, lines: all.lines + row.lines, size: all.size + row.size }),
    { files: 0, lines: 0, size: 0 },
  );
  const longest = [...files].filter((f) => f.lines).sort((a, b) => b.lines! - a.lines!).slice(0, 10);
  const most = Math.max(1, ...rows.map((row) => row.lines));

  return (
    <div className="stats-scroll">
      <div className="stats-totals">
        <div><b>{count(total.lines)}</b>lines</div>
        <div><b>{count(total.files)}</b>files</div>
        <div><b>{bytes(total.size)}</b>on disk</div>
      </div>
      <table>
        <thead>
          <tr>
            {COLUMNS.map((column) => (
              <th key={column} className={sort === column ? "on" : ""} onClick={() => setSort(column)}>{LABELS[column]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.format}>
              <td>{row.format === "none" ? "no extension" : `.${row.format}`}</td>
              <td>{count(row.files)}</td>
              <td className="stats-share" style={{ "--share": `${(row.lines / most) * 100}%` } as React.CSSProperties}>
                {count(row.lines)}
              </td>
              <td>{count(row.average)}</td>
              <td>{count(row.largest)}</td>
              <td>{bytes(row.size)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Longest files</h4>
      <ul className="stats-longest">
        {longest.map((file) => (
          <li key={file.path}>
            <button onClick={() => onOpen(file.path)}>{file.path}</button>
            <span>{count(file.lines!)}</span>
          </li>
        ))}
      </ul>
      <p className="stats-note">Ignored files are left out. Binary files count no lines.</p>
    </div>
  );
}
