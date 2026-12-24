import { useSplit } from "@brisa/parts/git/Splitter";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { isMod } from "@brisa/parts/keys";
import * as git from "@brisa/parts/git/api";
import { Branches } from "./Branches";
import { branchMenu, newBranch } from "@brisa/parts/git/branchActions";
import { commitMenu } from "./commitActions";
import { Details } from "./Details";
import { layoutGraph, type GraphRow, type Line } from "./graph";
import { ContextMenu, NameDialog, type MenuAt, type MenuItem, type Question } from "@brisa/parts/git/popups";
import { RebaseDialog, type RebaseTarget } from "@brisa/parts/git/RebaseDialog";
import { ResetDialog } from "./ResetDialog";
import { useGitData } from "@brisa/parts/git/repo";
import { byCommit, markOf, worstFirst, useRuns, wordsOf, type Run } from "./runs";
import { invoke } from "@brisa/parts/invoke";
import { SlotOf } from "@brisa/parts/plugins/host/kit";
import { pluginItems } from "@brisa/parts/plugins/host/menus";
import { RowEnd, useRowLook } from "@brisa/parts/plugins/host/rows";

const PAGE = 100;
const COLORS = ["blue", "green", "orange", "purple", "yellow", "react"];
const LANE = 12;
const ROW = 24;

const MIN_SIDE = 120;
const MAX_SIDE = 600;
const DEFAULT_SIDE = 220;

export function Log({ root, active, current }: { root: string; active: boolean; current: string }) {
  const [from, setFrom] = useState<string | null>(null);
  const { width: side, splitter } = useSplit(`brisa.git.branchesWidth:${root}`, DEFAULT_SIDE, MIN_SIDE, MAX_SIDE);
  const [limit, setLimit] = useState(PAGE);
  const [query, setQuery] = useState("");
  /** The last one clicked, whose details show, and everything picked with ⌘ or ⇧. */
  const [selected, setSelected] = useState("");
  const [picked, setPicked] = useState(() => new Set<string>());
  const [rebasing, setRebasing] = useState<RebaseTarget>();
  const [resetting, setResetting] = useState("");
  const [menu, setMenu] = useState<MenuAt>();
  const [question, setQuestion] = useState<Question>();

  const refs = useGitData(root, active, () => git.refs(root));
  // A branch that was deleted or renamed stops filtering.
  const shown = refs.data?.some((r) => r.full === from) ? from : null;
  const runList = useRuns(root, active, limit);
  const log = useGitData(root, active, () => git.log(root, limit, shown), [limit, shown]);

  const commits = log.data ?? [];
  const runs = useMemo(() => byCommit(runList), [runList]);
  const graph = useMemo(() => layoutGraph(log.data ?? []), [log.data]);
  const needle = query.toLowerCase();
  const matches = (c: git.Commit) =>
    c.subject.toLowerCase().includes(needle) || c.author.toLowerCase().includes(needle) || c.hash.startsWith(needle);

  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, items });
  };
  const select = (hash: string) => {
    setSelected(hash);
    setPicked(new Set([hash]));
  };
  const click = (e: React.MouseEvent, hash: string) => {
    if (e.shiftKey && selected) {
      const list = query ? commits.filter(matches) : commits;
      const [from, to] = [selected, hash].map((h) => list.findIndex((c) => c.hash === h)).sort((a, b) => a - b);
      setPicked(new Set(list.slice(from, to + 1).map((c) => c.hash)));
    } else if (isMod(e)) {
      const next = new Set(picked);
      if (!next.delete(hash)) next.add(hash);
      setPicked(next);
      setSelected(hash);
    } else select(hash);
  };
  const menuFor = (e: React.MouseEvent, hash: string) => {
    // A right-click outside the selection moves it.
    const hashes = picked.has(hash) ? picked : new Set([hash]);
    if (!picked.has(hash)) select(hash);
    const chosen = commits.filter((c) => hashes.has(c.hash));
    openMenu(e, [...commitMenu(root, current, chosen, { prompt: setQuestion, rebase: setRebasing, reset: setResetting }), ...pluginItems(root, "log", hash)]);
  };

  const lookOf = useRowLook(root, "log");
  // The rows are memoized, so what they call keeps its identity.
  const latest = useRef({ click, menuFor });
  latest.current = { click, menuFor };
  const [onCommit] = useState(() => ({
    click: (e: React.MouseEvent, hash: string) => latest.current.click(e, hash),
    menu: (e: React.MouseEvent, hash: string) => latest.current.menuFor(e, hash),
  }));

  const keys = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const list = query ? commits.filter(matches) : commits;
    const at = list.findIndex((c) => c.hash === selected);
    const next = list[Math.max(0, Math.min(list.length - 1, at + step))];
    if (!next) return;
    select(next.hash);
    e.currentTarget.querySelector(`[data-hash="${next.hash}"]`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className="git-log" style={{ "--branches-w": `${side}px` } as CSSProperties}>
      <Branches
        root={root}
        refs={refs.data ?? []}
        shown={shown}
        onShow={(full) => {
          setFrom(full);
          setLimit(PAGE);
        }}
        onMenu={(e, branch) => openMenu(e, branchMenu(root, branch, current, setQuestion, setRebasing))}
        onNew={() => setQuestion(newBranch(root, "HEAD", current || "HEAD"))}
      />
      {splitter}
      <div className="git-history">
        <SlotOf root={root} name="log.top" />
        <div className="git-bar">
          <input
            placeholder="Search by message, author or hash"
            value={query}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {(log.error || refs.error) && <div className="git-note error">{log.error || refs.error}</div>}
        <div className="git-commits" tabIndex={0} onKeyDown={keys}>
          {commits.map((c, i) =>
            query && !matches(c) ? null : (
              <Commit
                key={c.hash}
                commit={c}
                row={query ? undefined : graph[i]}
                look={lookOf}
                runs={runs.get(c.hash)}
                picked={picked.has(c.hash)}
                onClick={onCommit.click}
                onMenu={onCommit.menu}
              />
            )
          )}
          {commits.length === limit && (
            <button onClick={() => setLimit(limit + PAGE)}>Load more commits</button>
          )}
          {log.data?.length === 0 && <div className="center">No commits yet</div>}
        </div>
        {commits.some((c) => c.hash === selected) && <Details root={root} hash={selected} active={active} />}
      </div>
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
      {question && <NameDialog question={question} onClose={() => setQuestion(undefined)} />}
      {rebasing && <RebaseDialog root={root} target={rebasing} onClose={() => setRebasing(undefined)} />}
      {resetting && <ResetDialog root={root} hash={resetting} branch={current} onClose={() => setResetting("")} />}
    </div>
  );
}

type CommitProps = {
  commit: git.Commit;
  /** Its piece of the graph; none while searching. */
  row?: GraphRow;
  runs?: Run[];
  picked: boolean;
  look: ReturnType<typeof useRowLook>;
  onClick: (e: React.MouseEvent, hash: string) => void;
  onMenu: (e: React.MouseEvent, hash: string) => void;
};

const Commit = memo(function Commit({ commit: c, row, runs, picked, look: lookOf, onClick, onMenu }: CommitProps) {
  const look = lookOf(c.hash, c.subject, "item");
  if (look?.hidden) return null;
  return (
    <div
      data-hash={c.hash}
      className={picked ? "git-commit selected" : "git-commit"}
      title={`${c.hash.slice(0, 8)}  ${c.author} <${c.email}>\n${c.subject}`}
      onClick={(e) => onClick(e, c.hash)}
      onContextMenu={(e) => onMenu(e, c.hash)}
    >
      {row && <Graph row={row} />}
      <span className="subject">
        {c.refs.length > 0 && <span className="refs">{c.refs.map((ref) => <RefLabel key={ref} name={ref} />)}</span>}
        <span className="text" style={look?.style}>{look?.label ?? c.subject}</span>
      </span>
      <RowEnd look={look} />
      <Runs list={runs} />
      <span className="author">{c.author}</span>
      <span className="date">{date(c.time)}</span>
    </div>
  );
});

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

const SHOWN = 4;

/** A commit's runs in a fixed-width column: up to four circles, worst first; more become a "+N" chip listing them all. */
function Runs({ list }: { list?: Run[] }) {
  const [at, setAt] = useState<{ x: number; y: number }>();
  if (!list?.length) return <span className="runs" />;
  const sorted = worstFirst(list);
  const more = sorted.length > SHOWN;
  const shown = more ? sorted.slice(0, SHOWN - 1) : sorted;
  return (
    <span className="runs">
      {shown.map((run) => <RunMark key={run.url} run={run} />)}
      {more && (
        <button
          className="runs-more"
          title={sorted.slice(SHOWN - 1).map((run) => `${run.name}: ${wordsOf(run)}`).join("\n")}
          onClick={(e) => {
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            setAt({ x: box.left, y: box.bottom + 4 });
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
        >
          +{sorted.length - (SHOWN - 1)}
        </button>
      )}
      {at && <RunsList at={at} list={sorted} onClose={() => setAt(undefined)} />}
    </span>
  );
}

/** Every run of a commit as a small popover: its mark, name and result; a click opens the run. */
function RunsList({ at, list, onClose }: { at: { x: number; y: number }; list: Run[]; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = box.current!;
    element.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - element.offsetWidth - 8))}px`;
    element.style.top = `${Math.min(at.y, window.innerHeight - element.offsetHeight - 8)}px`;
    element.focus();
    const outside = (e: Event) => !element.contains(e.target as Node) && onClose();
    window.addEventListener("mousedown", outside, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", outside, true);
      window.removeEventListener("blur", onClose);
    };
  }, [at]);
  return createPortal(
    <div ref={box} className="menu context runs-list" tabIndex={-1} onKeyDown={(e) => e.key === "Escape" && onClose()} onClick={(e) => e.stopPropagation()}>
      {list.map((run) => (
        <button
          key={run.url}
          className="item"
          onClick={() => {
            onClose();
            invoke("open_url", { url: run.url }).catch(() => {});
          }}
        >
          <i className={`dot ${markOf(run)}`} />
          <span className="name">{run.name}</span>
          <span className="hint">{wordsOf(run)}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}

/** One workflow run: the workflow icons' check, cross or spinner inside a circle of the same color. */
function RunMark({ run }: { run: Run }) {
  const mark = markOf(run);
  const open = (e: React.MouseEvent) => {
    e.stopPropagation();
    invoke("open_url", { url: run.url }).catch(() => {});
  };
  return (
    <button
      className={`run ${mark}`}
      title={`${run.name}: ${wordsOf(run)}`}
      aria-label={`${run.name}: ${wordsOf(run)}`}
      onClick={open}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {mark === "yellow"
        ? <span className="spinner" />
        : (
          <svg viewBox="0 0 16 16" aria-hidden>
            {mark === "red" ? <path {...line} d="M5 5l6 6M11 5l-6 6" /> : mark === "green" ? <path {...line} d="M4 8.5l2.8 2.7L12 5.5" /> : <circle cx="8" cy="8" r="2" fill="currentColor" />}
          </svg>
        )}
    </button>
  );
}

function Graph({ row }: { row: GraphRow }) {
  const width = Math.min(row.width, 12) * LANE;
  const x = (lane: number) => LANE / 2 + lane * LANE;
  const color = (lane: number) => `var(--icon-${COLORS[lane % COLORS.length]})`;
  const path = (line: Line, y: number, key: string) => (
    <path key={key} stroke={color(line.color)} d={`M${x(line.from)} ${y}L${x(line.to)} ${y + ROW / 2}`} />
  );
  return (
    // Drawn at one size and shown at that of the row, so the lines of one row meet the next.
    <svg
      className="graph"
      viewBox={`0 0 ${width} ${ROW}`}
      style={{ width: `calc(${width}px * var(--ui-scale))`, height: `calc(${ROW}px * var(--ui-scale))` }}
      aria-hidden
    >
      {row.top.map((line, i) => path(line, 0, `t${i}`))}
      {row.bottom.map((line, i) => path(line, ROW / 2, `b${i}`))}
      <circle cx={x(row.column)} cy={ROW / 2} r="3.5" fill={color(row.column)} />
    </svg>
  );
}

function RefLabel({ name }: { name: string }) {
  if (name === "HEAD") return <span className="ref head">HEAD</span>;
  const tag = name.startsWith("tag: ");
  const remote = name.startsWith("refs/remotes/");
  if (remote && name.endsWith("/HEAD")) return null;
  const short = name.replace(/^tag: /, "").replace(/^refs\/(heads|remotes|tags)\//, "");
  return <span className={tag ? "ref tag" : remote ? "ref remote" : "ref"}>{short}</span>;
}

/** The time today, else the date. */
// Made once: `toLocaleDateString` makes a new one on every call, which was most of drawing the log.
const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

function date(seconds: number) {
  const when = new Date(seconds * 1000);
  return (when.toDateString() === new Date().toDateString() ? time : day).format(when);
}
