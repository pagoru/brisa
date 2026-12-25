/** The TODO and FIXME comments of the project, by file. */
import type { IDockviewPanelProps } from "dockview-react";
import { useContext, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { chevron, fileIcon } from "@brisa/parts/icons";
import { baseName, OpenFile, shownPath, useProject } from "@brisa/parts/project";
import type { Todo } from "./scan";
import { useTodos } from "./store";
import "@brisa/parts/git/git.css";
import "./todo.css";

type Filter = "all" | Todo["word"];

export function TodoCard({ api }: IDockviewPanelProps) {
  const { root, openFile } = useProject();
  const [visible, setVisible] = useState(api.isVisible);
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);
  const { files, ready } = useTodos(root, visible);
  const opened = useContext(OpenFile).path;
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim().toLowerCase());
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState("");
  const list = useRef<HTMLDivElement>(null);

  const found = useMemo(
    () =>
      [...files]
        .filter(([path]) => !onlyOpen || path === opened)
        .map(([path, todos]) => {
          const name = shownPath(root, path);
          return { path, name, todos: todos.filter((t) => `${name} ${t.word} ${t.who} ${t.text}`.toLowerCase().includes(query)) };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [files, onlyOpen, opened, query, root],
  );
  const groups = found.map((g) => ({ ...g, todos: g.todos.filter((t) => filter === "all" || t.word === filter) })).filter((g) => g.todos.length);
  const count = (word: Filter) => found.reduce((sum, g) => sum + g.todos.filter((t) => word === "all" || t.word === word).length, 0);

  const key = (path: string, todo: Todo) => `${path}:${todo.line}:${todo.column}`;
  const open = (path: string, todo: Todo) => {
    setSelected(key(path, todo));
    openFile(path, { line: todo.line, column: todo.column, length: todo.marks[0].to - todo.marks[0].from });
  };
  const fold = (path: string) => {
    const next = new Set(folded);
    if (!next.delete(path)) next.add(path);
    setFolded(next);
  };

  useEffect(() => void list.current?.querySelector(".row.selected")?.scrollIntoView({ block: "nearest" }), [selected]);
  const onKeyDown = (e: KeyboardEvent) => {
    const rows = groups.flatMap((g) => (folded.has(g.path) ? [] : g.todos.map((todo) => ({ path: g.path, todo }))));
    const at = rows.findIndex((r) => key(r.path, r.todo) === selected);
    if (e.key === "Enter" && at >= 0) open(rows[at].path, rows[at].todo);
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || !rows.length) return;
    e.preventDefault();
    const next = rows[Math.max(0, Math.min(rows.length - 1, at + step))];
    setSelected(key(next.path, next.todo));
  };

  const tab = (value: Filter, label: string) => (
    <button className={filter === value ? "active" : ""} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label} {count(value)}</button>
  );

  return (
    <div className="problems-card todo-card git">
      <div className="problems-bar todo-bar">
        {tab("all", "All")}
        {tab("TODO", "TODO")}
        {tab("FIXME", "FIXME")}
        <input value={text} placeholder="Filter by text, name or file" aria-label="Filter" spellCheck={false} onChange={(e) => setText(e.target.value)} />
        <button className={onlyOpen ? "active" : ""} aria-pressed={onlyOpen} title="Only the file open in the editor" onClick={() => setOnlyOpen(!onlyOpen)}>This File</button>
      </div>
      <div ref={list} className="tree" tabIndex={0} onKeyDown={onKeyDown}>
        {!groups.length && <div className="center">{!ready ? "Looking for TODO comments…" : query ? "No comment matches" : onlyOpen ? "No TODO comments in this file" : "No TODO comments"}</div>}
        {groups.map(({ path, name, todos }) => (
          <section key={path}>
            <div className="row todo-file" title={name} onClick={() => fold(path)}>
              <span className="chevron">{chevron(!folded.has(path))}</span>
              {fileIcon(baseName(path))}
              <strong>{baseName(path)}</strong>
              <span className="hint todo-folder">{name.split("/").slice(0, -1).join("/")}</span>
              <span className="hint todo-line">{todos.length}</span>
            </div>
            {!folded.has(path) && todos.map((todo) => (
              <div
                key={key(path, todo)}
                className={key(path, todo) === selected ? "row problem selected" : "row problem"}
                onClick={() => open(path, todo)}
              >
                <span className={`todo-word ${todo.word}`}>{todo.word}</span>
                <span className="problem-message">{todo.text || <span className="hint">No text</span>}</span>
                {todo.who && <span className="hint">{todo.who}</span>}
                <span className="hint todo-line">{todo.line}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
