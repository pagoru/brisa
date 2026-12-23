/** Find in Files (⇧⌘F): text across the project, in a popup. It keeps its query between uses. */
import { memo, useEffect, useRef, useState } from "react";
import { Snippet } from "./Snippet";
import { findInFiles, listFiles, type Match, type Matches } from "../backend";
import { fileIcon } from "../icons";
import { baseName, type Position } from "../project";
import { FolderFilter } from "./FolderFilter";
import { useSearchFolder } from "./folder";
import { switches, switchFor, type Options } from "./options";
import "./find.css";

type Props = {
  root: string;
  /** 0 while closed. A new number each time the shortcut is pressed. */
  asked: number;
  onClose: () => void;
  onOpen: (path: string, goto: Position) => void;
};

/** Rows drawn at first, and added each time the end of the list comes near. */
const STEP = 100;

const NONE: Matches = { matches: [], files: 0, more: false };

export function FindInFiles({ root, asked, onClose, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Options>({ caseSensitive: false, wholeWord: false, regexp: false });
  const [result, setResult] = useState(NONE);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const [drawn, setDrawn] = useState(STEP);
  const [folder, setFolder] = useSearchFolder(root);
  const [all, setAll] = useState<string[]>([]);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const pick = useRef<(at: number) => void>(() => {});
  const [onPick] = useState(() => (at: number) => pick.current(at));
  const open = asked > 0;

  useEffect(() => {
    if (!open) return;
    if (!field.current!.closest(".find-files")!.contains(document.activeElement)) {
      before.current = document.activeElement as HTMLElement | null;
      // Selected text becomes the query.
      const selected = window.getSelection()?.toString() ?? "";
      if (selected && !selected.includes("\n")) {
        setQuery(selected);
        // So the field shows it before it is selected below.
        field.current!.value = selected;
      }
    }
    field.current!.focus();
    field.current!.select();
  }, [asked]);

  useEffect(() => {
    if (open) listFiles(root).then(setAll, () => setAll([]));
  }, [root, open]);

  // Searches again on each change and each time the popup opens, as files may have changed.
  useEffect(() => {
    if (!open) return;
    let stale = false;
    setSearching(!!query);
    const timer = setTimeout(() => {
      findInFiles(root, query, options, folder).then(
        (found) => {
          if (stale) return;
          setResult(found);
          setDrawn(STEP);
          list.current?.scrollTo(0, 0);
          setError("");
          setSearching(false);
          setIndex(0);
        },
        (e) => {
          if (stale) return;
          setResult(NONE);
          setError(String(e));
          setSearching(false);
        },
      );
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [root, query, options, folder, open]);

  useEffect(() => {
    list.current?.querySelector(".match.active")?.scrollIntoView({ block: "nearest" });
  }, [index, result]);

  if (!open) return null;

  const { matches, files, more } = result;
  const choose = (at: number) => {
    const match = matches[at];
    // Old results while the next ones are on the way are not what was asked for.
    if (!match || searching) return;
    onClose();
    onOpen(`${root}/${match.path}`, { line: match.line, column: match.column, length: match.length });
  };
  pick.current = choose;
  const dismiss = () => {
    onClose();
    before.current?.focus();
  };
  const toggle = (name: keyof Options) => setOptions((all) => ({ ...all, [name]: !all[name] }));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const name = switchFor(e);
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (name) toggle(name);
    else if (step) {
      const next = (index + step + matches.length) % (matches.length || 1);
      if (next >= drawn - 1) setDrawn(next + STEP);
      setIndex(next);
    }
    else if (e.key === "Enter") choose(index);
    else if (e.key === "Escape") dismiss();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const counted = `${matches.length}${more ? "+" : ""} ${matches.length === 1 ? "match" : "matches"} in ${files} ${
    files === 1 ? "file" : "files"
  }`;

  return (
    <div className="find-backdrop" onMouseDown={(e) => e.target === e.currentTarget && dismiss()}>
      <div className="find-files" data-find="" role="dialog" aria-label="Find in files" onKeyDown={onKeyDown}>
        <header>
          <strong>Find in Files</strong>
          <span className={error ? "status error" : "status"}>
            {error || (searching ? "Searching…" : query ? counted : "")}
          </span>
        </header>
        <div className="query">
          <input
            ref={field}
            value={query}
            placeholder="Text to find"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => setQuery(e.target.value)}
          />
          {switches.map(({ name, label, title }) => (
            <button
              key={name}
              type="button"
              className={options[name] ? "on" : ""}
              title={title}
              aria-pressed={options[name]}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggle(name)}
            >
              {label}
            </button>
          ))}
        </div>
        <FolderFilter folder={folder} files={all} onChange={setFolder} />
        <div
          className="results"
          ref={list}
          onScroll={({ currentTarget: e }) => {
            if (drawn < matches.length && e.scrollHeight - e.scrollTop < e.clientHeight * 3) setDrawn(drawn + STEP);
          }}
        >
          {matches.slice(0, drawn).map((match, i) => (
            <Result
              key={`${match.path}:${match.line}:${match.column}`}
              match={match}
              at={i}
              heading={match.path !== matches[i - 1]?.path}
              active={i === index}
              onPick={onPick}
            />
          ))}
          {!matches.length && query && !searching && !error && <div className="nothing">No matches</div>}
        </div>
      </div>
    </div>
  );
}

/** Memoized: an arrow key changes two rows of up to a thousand. */
const Result = memo(function Result({ match, at, heading, active, onPick }: { match: Match; at: number; heading: boolean; active: boolean; onPick: (at: number) => void }) {
  return (
    <div>
      {heading && (
        <div className="file-heading">
          {fileIcon(baseName(match.path))}
          <span>{baseName(match.path)}</span>
          <span className="folder">{match.path.slice(0, -baseName(match.path).length - 1)}</span>
        </div>
      )}
      <div className={active ? "match active" : "match"} onClick={() => onPick(at)}>
        <span className="line">{match.line}</span>
        <Snippet match={match} />
      </div>
    </div>
  );
});
