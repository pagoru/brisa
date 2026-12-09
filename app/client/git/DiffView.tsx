/** A file's diff, side by side or in one column. */
import { useEffect, useState } from "react";
import type { Diff, Hunk } from "./api";
import { EditableDiff } from "./EditableDiff";

/** Checkboxes on the hunks, to commit only some of them. */
export type Selection = { has: (key: string) => boolean; set: (key: string, on: boolean) => void };

const STYLE = "brisa.diffStyle";

/** A file on disk that the side by side view can edit. */
export type Editable = { root: string; path: string; file: string };

type Props = { title: string; diff?: Diff; selection?: Selection; editable?: Editable };

export function DiffView({ title, diff, selection, editable }: Props) {
  const [refused, setRefused] = useState(false);
  useEffect(() => setRefused(false), [title]);
  const [split, setSplit] = useState(() => localStorage.getItem(STYLE) !== "unified");
  const choose = (on: boolean) => {
    localStorage.setItem(STYLE, on ? "split" : "unified");
    setSplit(on);
  };

  const edit = split && editable && !refused;
  return (
    <div className="diff">
      <div className="git-bar">
        <span className="diff-title" title={title}>{title}</span>
        <button className={split ? "on" : ""} onClick={() => choose(true)}>Side by side</button>
        {edit && selection && <span className="hint">Pick lines to commit in Unified</span>}
        <button className={split ? "" : "on"} onClick={() => choose(false)}>Unified</button>
      </div>
      {edit && (
        <EditableDiff
          key={editable.file}
          root={editable.root}
          path={editable.path}
          file={editable.file}
          onUnsupported={() => setRefused(true)}
        />
      )}
      {!edit && <div className="diff-body">
        {diff?.binary && <div className="center">Binary file</div>}
        {diff && !diff.binary && diff.hunks.length === 0 && <div className="center">No lines changed</div>}
        {diff?.hunks.map((hunk) => (
          <section key={hunk.key}>
            <label className="diff-hunk">
              {selection && (
                <input
                  type="checkbox"
                  title="Include these lines in the commit"
                  checked={selection.has(hunk.key)}
                  onChange={(e) => selection.set(hunk.key, e.target.checked)}
                />
              )}
              Line {hunk.new_start}
            </label>
            {split ? <Split hunk={hunk} /> : <Unified hunk={hunk} />}
          </section>
        ))}
        {diff?.truncated && <div className="git-note">The rest of this diff is too long to show.</div>}
      </div>}
    </div>
  );
}

type Side = { number: number; text: string; kind: "" | "add" | "del" } | null;
type Row = { left: Side; right: Side };

/** Pairs each run of removed lines with the run of added lines that follows it. */
export function rows(hunk: Hunk): Row[] {
  const result: Row[] = [];
  let removed: Side[] = [];
  let added: Side[] = [];
  let old = hunk.old_start;
  let now = hunk.new_start;
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      result.push({ left: removed[i] ?? null, right: added[i] ?? null });
    }
    removed = [];
    added = [];
  };
  for (const line of hunk.lines) {
    const text = line.slice(1);
    if (line[0] === "-") removed.push({ number: old++, text, kind: "del" });
    else if (line[0] === "+") added.push({ number: now++, text, kind: "add" });
    else if (line[0] === " " || line === "") {
      flush();
      result.push({ left: { number: old++, text, kind: "" }, right: { number: now++, text, kind: "" } });
    }
  }
  flush();
  return result;
}

function Split({ hunk }: { hunk: Hunk }) {
  const cell = (side: Side) => (
    <>
      <span className={`number ${side?.kind ?? "none"}`}>{side?.number}</span>
      <span className={`code ${side?.kind ?? "none"}`}>{side?.text}</span>
    </>
  );
  return (
    <div className="diff-split">
      {rows(hunk).map((row, i) => (
        <div key={i} className="line">
          {cell(row.left)}
          {cell(row.right)}
        </div>
      ))}
    </div>
  );
}

function Unified({ hunk }: { hunk: Hunk }) {
  let old = hunk.old_start;
  let now = hunk.new_start;
  return (
    <div className="diff-unified">
      {hunk.lines.map((line, i) => {
        const kind = line[0] === "+" ? "add" : line[0] === "-" ? "del" : "";
        const note = line[0] === "\\";
        return (
          <div key={i} className="line">
            <span className={`number ${kind}`}>{note || kind === "add" ? "" : old++}</span>
            <span className={`number ${kind}`}>{note || kind === "del" ? "" : now++}</span>
            <span className={`code ${kind}`}>{note ? line : line.slice(1)}</span>
          </div>
        );
      })}
    </div>
  );
}
