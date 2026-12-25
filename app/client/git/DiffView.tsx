/** A file's diff, side by side or in one column. */
import { useEffect, useRef, useState } from "react";
import { readFile } from "../backend";
import { fileColors, isTypeScript } from "../editor/typescript";
import type { Span } from "../find/highlightLine";
import type { Diff, Hunk } from "./api";
import { diffColors, type Sides } from "./diffColors";
import type { Lines } from "./diffLines";
import { EditableDiff } from "./EditableDiff";

/** Checkboxes on the hunks, to commit only some of them. */
export type Selection = { has: (key: string) => boolean; set: (key: string, on: boolean) => void };

const STYLE = "brisa.diffStyle";

/** A file on disk that the side by side view can edit. */
export type Editable = { root: string; path: string; file: string };

type Props = {
  title: string;
  diff?: Diff;
  selection?: Selection;
  editable?: Editable;
  /** Where the file is, for its colors, if the title does not say. */
  path?: string;
  /** Reads the whole file as it is after the changes; its colors come from that. Not needed with `editable`. */
  text?: () => Promise<string>;
};

export function DiffView({ title, diff, selection, editable, path = title, text }: Props) {
  const [refused, setRefused] = useState(false);
  useEffect(() => setRefused(false), [title]);
  const [split, setSplit] = useState(() => localStorage.getItem(STYLE) !== "unified");
  const choose = (on: boolean) => {
    localStorage.setItem(STYLE, on ? "split" : "unified");
    setSplit(on);
  };

  const edit = split && editable && !refused;

  // Until they are here, and for a file with no grammar, the text is plain.
  const [painted, setPainted] = useState<{ diff: Diff; sides?: Sides }>();
  const colors = painted?.diff === diff ? painted?.sides : undefined;
  const read = useRef(text);
  read.current = text;
  useEffect(() => {
    if (edit || !diff?.hunks.length) return;
    let stale = false;
    void (async () => {
      const whole = await (editable ? readFile(editable.file) : read.current?.())?.catch(() => undefined);
      const types = editable && isTypeScript(editable.file) ? (now: string) => fileColors(editable.root, editable.file, now) : undefined;
      const sides = await diffColors(path, diff.hunks, whole, types);
      if (!stale) setPainted({ diff, sides });
    })().catch(console.error);
    return () => {
      stale = true;
    };
  }, [diff, path, !!edit]);
  return (
    <div className="diff">
      <div className="git-bar">
        <span className="diff-title" title={title}><bdi>{title}</bdi></span>
        <button className={split ? "on" : ""} onClick={() => choose(true)}>Side by side</button>
        <button title={selection ? "Pick the lines to commit here" : undefined} className={split ? "" : "on"} onClick={() => choose(false)}>Unified</button>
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
            {split ? <Split hunk={hunk} colors={colors} /> : <Unified hunk={hunk} colors={colors} />}
          </section>
        ))}
        {diff?.truncated && <div className="git-note">The rest of this diff is too long to show.</div>}
      </div>}
    </div>
  );
}

type Side = { number: number; text: string; kind: "" | "add" | "del" } | null;
type Row = { left: Side; right: Side };

/** The text of a line in its colors, or plain when they are not there yet or belong to another text. */
const Code = ({ text, spans }: { text: string; spans?: Span[] }) =>
  spans && spans.map((it) => it.text).join("") === text
    ? <>{spans.map((it, i) => <span key={i} className={it.className || undefined}>{it.text}</span>)}</>
    : <>{text}</>;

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

function Split({ hunk, colors }: { hunk: Hunk; colors?: Sides }) {
  const cell = (side: Side, lines?: Lines) => (
    <>
      <span className={`number ${side?.kind ?? "none"}`}>{side?.number}</span>
      <span className={`code ${side?.kind ?? "none"}`}>{side && <Code text={side.text} spans={lines?.[side.number - 1]} />}</span>
    </>
  );
  return (
    <div className="diff-split">
      {rows(hunk).map((row, i) => (
        <div key={i} className="line">
          {cell(row.left, colors?.old)}
          {cell(row.right, colors?.now)}
        </div>
      ))}
    </div>
  );
}

function Unified({ hunk, colors }: { hunk: Hunk; colors?: Sides }) {
  let old = hunk.old_start;
  let now = hunk.new_start;
  return (
    <div className="diff-unified">
      {hunk.lines.map((line, i) => {
        const kind = line[0] === "+" ? "add" : line[0] === "-" ? "del" : "";
        const note = line[0] === "\\";
        const spans = note ? undefined : kind === "del" ? colors?.old[old - 1] : colors?.now[now - 1];
        return (
          <div key={i} className="line">
            <span className={`number ${kind}`}>{note || kind === "add" ? "" : old++}</span>
            <span className={`number ${kind}`}>{note || kind === "del" ? "" : now++}</span>
            <span className={`code ${kind}`}>{note ? line : <Code text={line.slice(1)} spans={spans} />}</span>
          </div>
        );
      })}
    </div>
  );
}
