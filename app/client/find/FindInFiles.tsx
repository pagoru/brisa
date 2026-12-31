/** Find in Files (⇧⌘F) and Replace in Files (⇧⌘R): text across the project, in a popup. It keeps its query between uses. */
import { memo, useEffect, useReducer, useRef, useState } from "react";
import { Snippet } from "./Snippet";
import { findInFiles, listFiles, type Match, type Matches, type Start } from "../backend";
import { fileIcon } from "../icons";
import { baseName, type Position } from "../project";
import { FolderFilter } from "./FolderFilter";
import { useSearchFolder } from "./folder";
import { amount, keyOf, moved, replaced, sameMatches, startAfter } from "./replace";
import { ask } from "../dialog";
import { buffers } from "../editor/buffers";
import { writeAll } from "../editor/writeAll";
import { withShortcut } from "../keymap";
import { switches, switchFor, type Options } from "./options";
import "./find.css";

type Props = {
  root: string;
  /** 0 while closed. A new number each time the shortcut is pressed. */
  asked: number;
  /** Opens with the replace field. */
  replace: boolean;
  onClose: () => void;
  onOpen: (path: string, goto: Position) => void;
};

/** Rows drawn at first, and added each time the end of the list comes near. */
const STEP = 100;

const NONE: Matches = { matches: [], files: 0, more: false };

/** What is typed in the project's editors and not on disk yet. */
const unsaved = (root: string) =>
  Object.fromEntries([...buffers].filter(([path, b]) => path.startsWith(`${root}/`) && b.dirty()).map(([path, b]) => [path.slice(root.length + 1), b.text()]));

export function FindInFiles({ root, asked, replace, onClose, onOpen }: Props) {
  const [query, setQuery] = useState("");
  const [mask, setMask] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [to, setTo] = useState("");
  /** Matches that stay as they are, by `keyOf`: another text to put in their place does not tick them again. */
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  /** After replacing the first of too many matches, where the others start. */
  const [start, setStart] = useState<Start>();
  const [busy, setBusy] = useState(false);
  /** Said over the list until the next search that the user starts. */
  const [note, setNote] = useState("");
  const [turn, again] = useReducer((n: number) => n + 1, 0);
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
  const mark = useRef<(at: number, on: boolean, file: boolean) => void>(() => {});
  const [onTick] = useState(() => (at: number, on: boolean, file: boolean) => mark.current(at, on, file));
  const open = asked > 0;

  useEffect(() => {
    if (!open) return;
    setReplacing(replace);
    setNote("");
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

  useEffect(() => setLeft(new Set()), [root, query, options]);
  /** Another one after each change of what is looked for. */
  const about = useRef({});
  useEffect(() => {
    about.current = {};
    setStart(undefined);
  }, [root, query, options, folder, mask, replacing, asked]);

  const search = () => findInFiles(root, query, options, folder, { mask, unsaved: unsaved(root), ...(replacing && { to, start }) });
  const show = (found: Matches) => {
    setResult(found);
    setIndex(0);
  };

  // Searches again on each change and each time the popup opens, as files may have changed.
  useEffect(() => {
    if (!open) return;
    let stale = false;
    setSearching(!!query);
    const timer = setTimeout(() => {
      search().then(
        (found) => {
          if (stale) return;
          show(found);
          setDrawn(STEP);
          list.current?.scrollTo(0, 0);
          setError("");
          setSearching(false);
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
  }, [root, query, options, folder, open, mask, replacing, to, start, turn]);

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
  mark.current = (at, on, file) => tick(file ? matches.flatMap((m, i) => (m.path === matches[at].path ? [i] : [])) : [at], on);
  const dismiss = () => {
    onClose();
    before.current?.focus();
  };
  const kept = matches.filter((match) => !left.has(keyOf(match)));
  const tick = (places: number[], on: boolean) =>
    setLeft((now) => {
      const next = new Set(now);
      places.map((at) => keyOf(matches[at])).forEach((key) => (on ? next.delete(key) : next.add(key)));
      return next;
    });

  const swap = async () => {
    if (searching || busy) return;
    // All of these stay: on to the next ones.
    if (!kept.length) return void (more && setStart(startAfter(matches, [])));
    const own = about.current;
    const rest = more ? "\n\nThere are more matches than the first 1000, which are the ones shown. The next ones show after that." : "";
    const nothing = to ? "" : " with nothing";
    if (!(await ask(`Replace ${amount(kept)}${nothing}?${rest}`, { title: "Replace in Files", kind: "warning", okLabel: "Replace" }))) return;
    setBusy(true);
    setNote("");
    try {
      const now = await search();
      if (!sameMatches(now.matches, matches)) {
        show(now);
        setNote("Files changed since the search, so nothing was replaced. This is what there is now.");
        return;
      }
      await writeAll(root, kept.map((m) => `${root}/${m.path}`), (path, text) => replaced(text, kept.filter((m) => `${root}/${m.path}` === path)));
      setNote(`Replaced ${amount(kept)}.${more ? " These are the ones after them." : ""}`);
      // Something else is being looked for by now.
      if (own !== about.current) return;
      setLeft(new Set(more ? [] : matches.filter((match) => !kept.includes(match)).map((match) => keyOf(moved(match, kept)))));
      if (more) setStart(startAfter(matches, kept));
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      again();
    }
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
    else if (e.key === "Enter" && (e.target as HTMLElement).closest(".swap, .files-mask")) (e.target as HTMLElement).closest(".swap") && void swap();
    else if (e.key === "Enter" && !(e.target as HTMLElement).closest("button")) choose(index);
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
          <strong>{replacing ? "Replace in Files" : "Find in Files"}</strong>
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
        {replacing && (
          <div className="query swap">
            <input
              value={to}
              placeholder={options.regexp ? "Replace with ($1 is the first group)" : "Replace with"}
              aria-label="Replace with"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => setTo(e.target.value)}
            />
            <button type="button" className="primary" disabled={searching || busy || !kept.length && !more} onClick={() => void swap()}>
              {busy ? "Replacing…" : kept.length ? `Replace ${kept.length}` : more ? "Next Matches" : "Replace"}
            </button>
          </div>
        )}
        <div className="query">
          <FolderFilter folder={folder} files={all} onChange={setFolder} />
          <input
            className="files-mask"
            value={mask}
            placeholder="All files, or *.php, !*.test.ts"
            aria-label="File mask"
            title="Names of files, with commas between them. ! leaves some out. With a / it is the path from the project."
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => setMask(e.target.value)}
          />
          <button
            type="button"
            className={replacing ? "on" : ""}
            aria-pressed={replacing}
            title={withShortcut("Replace", "ReplaceInPath")}
            onClick={() => setReplacing(!replacing)}
          >
            Replace
          </button>
        </div>
        {note && <div className="note" role="status">{note}</div>}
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
              ticked={replacing ? !left.has(keyOf(match)) : undefined}
              onTick={onTick}
            />
          ))}
          {!matches.length && query && !searching && !error && <div className="nothing">No matches</div>}
        </div>
      </div>
    </div>
  );
}

/** Memoized: an arrow key changes two rows of up to a thousand. */
type Row = {
  match: Match;
  at: number;
  heading: boolean;
  active: boolean;
  onPick: (at: number) => void;
  /** Undefined unless replacing. */
  ticked?: boolean;
  /** `file`: every match of the same file. */
  onTick: (at: number, on: boolean, file: boolean) => void;
};
const Result = memo(function Result({ match, at, heading, active, onPick, ticked, onTick }: Row) {
  return (
    <div>
      {heading && (
        <div className="file-heading">
          {ticked !== undefined && (
            <>
              <button className="tick" title="Replace every match of this file" onClick={() => onTick(at, true, true)}>All</button>
              <button className="tick" title="Leave this file as it is" onClick={() => onTick(at, false, true)}>None</button>
            </>
          )}
          {fileIcon(baseName(match.path))}
          <span>{baseName(match.path)}</span>
          <span className="folder">{match.path.slice(0, -baseName(match.path).length - 1)}</span>
        </div>
      )}
      <div className={active ? "match active" : "match"} onClick={() => onPick(at)}>
        {ticked !== undefined && (
          <input
            type="checkbox"
            checked={ticked}
            aria-label={`Replace the match in line ${match.line}`}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => onTick(at, e.target.checked, false)}
          />
        )}
        <span className="line">{match.line}</span>
        <div className={ticked && match.swap ? "lines was" : "lines"}>
          <Snippet match={match} />
          {ticked && match.swap && <Snippet match={{ ...match, found: match.swap.to }} />}
        </div>
      </div>
    </div>
  );
});
