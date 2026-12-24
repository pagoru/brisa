/** Search Everywhere (double Shift): file names first, then actions and text, as in WebStorm. */
import type { DockviewApi } from "dockview-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { findInFiles, listFiles, type Matches } from "../backend";
import { fileIcon } from "../icons";
import { baseName, openEditor } from "../project";
import { searchFiles } from "../search";
import { useTasks } from "../tasks";
import { actionList } from "./actions";
import { nextTab, searchActions, selectionQuery, tabs, textQuery, type Tab } from "./everywhere";
import { FolderFilter } from "./FolderFilter";
import { inFolder, useSearchFolder } from "./folder";
import { Snippet } from "./Snippet";
import "./find.css";
import type { SearchResult } from "../plugins/api/brisa";
import { iconFor } from "../plugins/host/kit";
import { actionsOfPlugins } from "../plugins/host/keys";
import { start } from "../plugins/host/menus";
import { reportError, searchTabs, useRegistry, type Running } from "../plugins/host/registry";

type Props = Omit<Parameters<typeof actionList>[0], "dock" | "tasks" | "hasConfig"> & {
  dock: DockviewApi;
  /** The tab asked for; a new `at` each time. */
  request: { tab: Tab; at: number; text?: string };
  onClose: () => void;
};

type Row = {
  key: string;
  icon?: ReactNode;
  label: ReactNode;
  hint?: string;
  code?: boolean;
  /** "More" rows change the tab and keep the popup open. */
  stay?: boolean;
  run: () => void;
};

const OPTIONS = { caseSensitive: false, wholeWord: false, regexp: false };

const marked = (label: string, marks: number[]) =>
  [...label].map((letter, i) => (marks.includes(i) ? <b key={i}>{letter}</b> : letter));

export function SearchEverywhere({ request, onClose, ...context }: Props) {
  const { root, dock } = context;
  const [tab, setTab] = useState(request.tab);
  // Selected text, in the editor or elsewhere, becomes the query.
  const [query, setQuery] = useState(() => request.text ?? selectionQuery(window.getSelection()?.toString()));
  const [index, setIndex] = useState(0);
  const [folder, setFolder] = useSearchFolder(root);
  const [files, setFiles] = useState<string[]>();
  const [text, setText] = useState<{ query: string; result?: Matches }>({ query: "" });
  const tasks = useTasks(root) ?? [];
  const folderTasks = tasks.filter((g) => inFolder(g.tasks[0].source.path.slice(root.length + 1), folder));
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [before] = useState(() => document.activeElement as HTMLElement | null);

  useEffect(() => {
    listFiles(root).then(setFiles, () => setFiles([]));
  }, [root]);

  useEffect(() => {
    setTab(request.tab);
    setIndex(0);
    // Asked again from outside the open popup: a new selection replaces the query.
    const outside = !field.current!.closest(".everywhere")!.contains(document.activeElement);
    const selected = request.text ?? (outside ? selectionQuery(window.getSelection()?.toString()) : "");
    if (selected) {
      setQuery(selected);
      field.current!.value = selected;
    }
    field.current!.focus();
    field.current!.select();
  }, [request.at]);

  const wanted = textQuery(query, tab);
  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    const timer = setTimeout(() => {
      findInFiles(root, wanted, OPTIONS, folder).then(
        (result) => !stale && setText({ query: wanted, result }),
        () => !stale && setText({ query: wanted }),
      );
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [root, wanted, folder]);

  useRegistry();
  const sources = searchTabs.any() ? searchTabs.in(root) : [];
  const added = sources.map(({ owner, it }) => ({ id: `plugin:${owner.id}.${it.id}` as Tab, label: it.title }));
  const asking = sources.filter((_, i) => (tab === "all" ? query.trim().length > 1 : added[i].id === tab));
  const askingKey = asking.map(({ key }) => key).join();
  const [theirs, setTheirs] = useState<{ query: string; found: Record<number, { owner: Running; it: SearchResult }[]> }>({ query: "", found: {} });
  useEffect(() => {
    if (!asking.length) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      for (const { owner, it, key } of asking) {
        Promise.resolve().then(() => it.find(query, stop.signal)).then((found) => {
          const list = found.map((it) => ({ owner, it })).sort((a, b) => (b.it.score ?? 0) - (a.it.score ?? 0));
          if (!stop.signal.aborted) setTheirs((all) => ({ query, found: { ...(all.query === query ? all.found : {}), [key]: list } }));
        }).catch((error) => !stop.signal.aborted && reportError(owner, error));
      }
    }, 150);
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [query, askingKey]);
  const rowsOf = (key: number, to: Tab, limit: number): Row[] => {
    const found = theirs.found[key] ?? [];
    const rows: Row[] = found.slice(0, limit).map(({ owner, it }, i) => ({
      key: `${to}:${i}:${it.label}`,
      icon: iconFor(it.icon, owner),
      label: it.label,
      hint: it.hint,
      run: () => start(owner, it.open),
    }));
    if (tab === "all" && found.length > limit) rows.push(more(to));
    return rows;
  };

  const show = (next: Tab) => {
    setTab(next);
    setIndex(0);
  };

  const inside = useMemo(() => (files ?? []).filter((path) => inFolder(path, folder)), [files, folder]);
  const fileLimit = tab === "files" ? 100 : query ? 8 : 15;
  // With nothing typed, the open files come first.
  const open = query ? [] : dock.panels
    .filter((p) => p.view.contentComponent === "editor" && p.id.startsWith(`${root}/`))
    .map((p) => p.id.slice(root.length + 1))
    .filter((path) => inFolder(path, folder));
  const ranking = !open.length && (tab === "all" || tab === "files");
  // Looks at every file of the project, so only when what it depends on changed.
  const foundFiles = useMemo(() => (ranking ? searchFiles(inside, query, fileLimit + 1) : []), [ranking, inside, query, fileLimit]);
  const fileRows = (limit: number): Row[] => {
    const candidates = open.length ? open.map((path) => ({ path, marks: [], line: undefined, column: 0 }))
      : foundFiles;
    const rows: Row[] = candidates.slice(0, limit).map(({ path, marks, line, column }) => ({
      key: `file:${path}`,
      icon: fileIcon(baseName(path)),
      label: marked(baseName(path), marks),
      hint: path.slice(0, -baseName(path).length - 1),
      run: () => openEditor(dock, `${root}/${path}`, line === undefined ? undefined : { line, column }),
    }));
    if (tab === "all" && candidates.length > limit) rows.push(more("files"));
    return rows;
  };

  const actionRows = (limit: number): Row[] => {
    const found = searchActions([...actionList({ ...context, tasks: folderTasks, hasConfig: !!files?.includes("brisa.json") }), ...actionsOfPlugins(root, dock)], query);
    const rows: Row[] = found.slice(0, limit).map(({ action, marks }) => ({
      key: `action:${action.label}:${action.keys}`,
      label: marked(action.label, marks),
      hint: action.keys,
      run: action.run,
    }));
    if (found.length > limit) rows.push(more("actions"));
    return rows;
  };

  // Results of an older query are not shown: Enter must not open them.
  const result = wanted && text.query === wanted ? text.result : undefined;
  const textRows = (limit: number): Row[] => {
    const matches = result?.matches ?? [];
    const rows: Row[] = matches.slice(0, limit).map((match) => ({
      key: `text:${match.path}:${match.line}:${match.column}`,
      icon: fileIcon(baseName(match.path)),
      label: <Snippet match={match} trim />,
      code: true,
      hint: `${baseName(match.path)}:${match.line}`,
      run: () => openEditor(dock, `${root}/${match.path}`, { line: match.line, column: match.column, length: match.length }),
    }));
    if (tab === "all" && matches.length > limit) rows.push(more("text"));
    return rows;
  };

  const more = (to: Tab): Row => ({ key: `more:${to}`, label: <span className="more">More…</span>, stay: true, run: () => show(to) });

  const sections: [string, Row[]][] =
    tab === "files" ? [["", fileRows(fileLimit)]]
    : tab === "actions" ? [["", actionRows(500)]]
    : tab === "text" ? [["", textRows(200)]]
    : tab.startsWith("plugin:") ? sources.flatMap(({ key }, i): [string, Row[]][] => (added[i].id === tab ? [["", rowsOf(key, tab, 200)]] : []))
    : [
      ["Files", fileRows(fileLimit)],
      ["Actions", query ? actionRows(5) : []],
      ["Text", textRows(8)],
      ...asking.map(({ it, key }): [string, Row[]] => [it.title, rowsOf(key, added[sources.findIndex((other) => other.key === key)].id, 5)]),
    ];
  const rows = sections.flatMap(([, found]) => found);
  const active = rows[Math.min(index, rows.length - 1)];

  useEffect(() => {
    list.current?.querySelector(".match.active")?.scrollIntoView({ block: "nearest" });
  }, [active?.key]);

  const choose = (row: Row) => {
    if (!row.stay) onClose();
    row.run();
  };
  const dismiss = () => {
    onClose();
    before?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step) setIndex((Math.min(index, rows.length - 1) + step + rows.length) % (rows.length || 1));
    else if (e.key === "Tab") show(nextTab(tab, e.shiftKey ? -1 : 1, added));
    else if (e.key === "Enter") {
      if (active) choose(active);
    } else if (e.key === "Escape") dismiss();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const waiting = files === undefined || (asking.length > 0 && theirs.query !== query) || (!!wanted && text.query !== wanted);
  const nothing = tab === "text" && !wanted ? "Type at least two letters" : waiting ? "Searching…" : "No matches";

  return (
    <div className="find-backdrop" onMouseDown={(e) => e.target === e.currentTarget && dismiss()}>
      <div className="find-files everywhere" role="dialog" aria-label="Search everywhere" onKeyDown={onKeyDown}>
        <header role="tablist">
          {[...tabs, ...added].map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              tabIndex={-1}
              aria-selected={id === tab}
              className={id === tab ? "on" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => show(id)}
            >
              {label}
            </button>
          ))}
        </header>
        <div className="query">
          <input
            ref={field}
            value={query}
            placeholder={tab === "actions" ? "Action name" : tab === "text" ? "Text to find" : "File name, name:line…"}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
          />
        </div>
        <FolderFilter folder={folder} files={files ?? []} onChange={setFolder} />
        <div className="results" ref={list}>
          {sections.map(([heading, found]) =>
            found.length === 0 ? null : (
              <div key={heading}>
                {heading && <div className="section">{heading}</div>}
                {found.map((row) => (
                  <div
                    key={row.key}
                    className={row === active ? "match active" : "match"}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => setIndex(rows.indexOf(row))}
                    onClick={() => choose(row)}
                  >
                    {row.icon}
                    {row.code ? <code>{row.label}</code> : <span className="name">{row.label}</span>}
                    {row.hint && <span className="folder">{row.hint}</span>}
                  </div>
                ))}
              </div>
            ),
          )}
          {!rows.length && <div className="nothing">{nothing}</div>}
        </div>
      </div>
    </div>
  );
}
