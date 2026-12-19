/** The settings dialog: every setting with its control, by category, with search. Changes apply as you make them. */
import { message } from "../dialog";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { icons } from "../icons";
import { baseName, useProject } from "../project";
import { schemePath, useSchemes } from "../schemes/store";
import { SyncPanel } from "../sync/SyncPanel";
import { GithubAccount } from "../GithubAccount";
import { languages } from "../languages/languages";
import { AcceptKeys } from "../ai/AcceptKeys";
import { Control } from "./controls";
import { LanguagesPage } from "./LanguagesPage";
import { EditorPreview, TerminalPreview } from "./Preview";
import { ProjectPanel } from "./ProjectPanel";
import { PreviewDataPanel } from "./PreviewDataPanel";
import { FrameLogPanel } from "./FrameLogPanel";
import { TypingPanel } from "./TypingPanel";
import { ProblemsCachePanel } from "./ProblemsCachePanel";
import { UpdatePanel } from "./UpdatePanel";
import { ViewsPanel } from "../views/ViewsPanel";
import type { ProjectViews } from "../views/store";
import { categories, definition, keys, type Key } from "./schema";
import { setLocal, settingsFile, update, useSettings, type State } from "./store";
import "./settings.css";

const matches = (key: Key, words: string[]) => {
  const { label, description, group } = definition(key);
  const text = `${key} ${group ?? ""} ${label} ${description}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

/** Keys by their subheading, in schema order; "" is for the ones without. */
const subgroups = (names: Key[]) => {
  const groups = new Map<string, Key[]>();
  for (const key of names) {
    const title = definition(key).group ?? "";
    groups.set(title, [...(groups.get(title) ?? []), key]);
  }
  return [...groups];
};

/** The Sync page is not a list of settings; these words find it in search. */
const SYNC = "sync settings repository github git computers conflict";
const GITHUB = "github account sign in login log out gh cli repositories clone";
const PROJECT = "project brisa.json toolchain pin version deno node typescript prettier format ignore";

type Props = {
  page?: string;
  asked: number;
  open: boolean;
  onClose: () => void;
  /** This project's views, which Settings > Views lists beside the global ones. */
  views: ProjectViews;
  onViews: (next: ProjectViews) => void;
};

export function SettingsModal({ page, asked, open, onClose, views, onViews }: Props) {
  const state = useSettings();
  const { openFile, root } = useProject();
  const [category, setCategory] = useState<string>(page ?? categories[0].id);
  const [query, setQuery] = useState("");
  const dialog = useRef<HTMLDivElement>(null);

  // Asked for a page from outside, such as a click on brisa.json in the files.
  useEffect(() => {
    if (!page) return;
    setQuery("");
    setCategory(page);
  }, [page, asked]);

  const pageBox = useRef<HTMLDivElement>(null);
  /** Where each page was scrolled to, so coming back to it finds the same place. */
  const scrolls = useRef(new Map<string, number>());
  const lastCategory = useRef(category);

  useEffect(() => {
    if (!open) return;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const go = setCategory;
  const key = query ? `search:${query}` : category;
  useLayoutEffect(() => {
    const box = pageBox.current;
    if (!box) return;
    lastCategory.current = key;
    box.scrollTop = scrolls.current.get(key) ?? 0;
  }, [key]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const found = (id: string) => keys.filter((key) => key.startsWith(`${id}.`) && (!searching || matches(key, words)));
  /** The languages to show whole: on their page, and those a search names. */
  const named = languages.filter((it) => !searching || words.every((word) => it.words.includes(word)));
  const hits = (id: string) => found(id).length || (id === "languages" ? named.length : 0);
  const shown = categories.filter(({ id }) => (searching ? hits(id) > 0 : id === category));
  const sync = searching ? words.every((word) => SYNC.includes(word)) : category === "sync";
  const github = searching ? words.every((word) => GITHUB.includes(word)) : category === "github";
  const project = searching ? words.every((word) => PROJECT.includes(word)) : category === "project";

  const openJson = () => void settingsFile().then(openFile, (e) => message(String(e), { kind: "error" }));

  return (
    <div className="settings-backdrop" hidden={!open} inert={!open} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className="settings" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1} ref={dialog}>
      <button className="close" title="Close (Esc)" aria-label="Close" onClick={onClose}>{icons.close}</button>
      <nav>
        <input
          type="search"
          placeholder="Search settings"
          value={query}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && query && (setQuery(""), e.stopPropagation())}
        />
        <div className="categories">
          <h4>Brisa</h4>
          {categories.map(({ id, label }) => (
            <button
              key={id}
              className={!searching && id === category ? "current" : ""}
              disabled={searching && hits(id) === 0}
              onClick={() => {
                setQuery("");
                go(id);
              }}
            >
              {label}
              {searching && <span className="count">{hits(id) || ""}</span>}
            </button>
          ))}
          <button
            className={!searching && category === "github" ? "current" : ""}
            disabled={searching && !github}
            onClick={() => {
              setQuery("");
              go("github");
            }}
          >
            GitHub
          </button>
          <button
            className={!searching && category === "sync" ? "current" : ""}
            disabled={searching && !sync}
            onClick={() => {
              setQuery("");
              go("sync");
            }}
          >
            Sync
          </button>
        </div>
        <div className="divider" />
        <div className="categories">
          <h4>This project · {baseName(root)}</h4>
          <button
            className={!searching && category === "project" ? "current" : ""}
            disabled={searching && !project}
            onClick={() => {
              setQuery("");
              go("project");
            }}
          >
            Project
          </button>
        </div>
        <button className="json" title={state.path} onClick={openJson}>
          Open settings.json
        </button>
      </nav>

      <div className="page" ref={pageBox} onScroll={(e) => open && scrolls.current.set(lastCategory.current, e.currentTarget.scrollTop)}>
        <div className="column">
          <Problems state={state} openJson={openJson} />
          {shown.length === 0 && !sync && !project && !github && <div className="none">No settings match “{query}”</div>}
          {shown.map(({ id, label }) => (
            <section key={id}>
              <h2>{label}</h2>
              {!searching && id === "editor" && <EditorPreview values={state.values} />}
              {!searching && id === "terminal" && <TerminalPreview values={state.values} />}
              {!searching && id === "update" && <UpdatePanel channel={state.values["update.channel"]} />}
              {id === "languages" && named.length > 0 && (
                <LanguagesPage
                  shown={named}
                  open={open}
                  pathOf={(it) => (it.server ? state.values[`languages.${it.id}.path` as "languages.rust.path"] : "")}
                  rows={(it) => {
                    const own = keys.filter((key) => key.startsWith(`languages.${it.id}.`));
                    return own.length > 0 && (
                      <>
                        <h3>Settings</h3>
                        <div className="group">
                          {own.map((key) => <Row key={key} name={key} state={state} />)}
                        </div>
                      </>
                    );
                  }}
                />
              )}
              {subgroups(found(id).filter((key) => id !== "languages" || !named.some((it) => key.startsWith(`languages.${it.id}.`)))).map(([title, names]) => (
                <Fragment key={title}>
                  {title && <h3>{title}</h3>}
                  <div className="group">
                    {names.map((key) => <Row key={key} name={key} state={state} />)}
                  </div>
                </Fragment>
              ))}
              {!searching && id === "ai" && <AcceptKeys />}
              {!searching && id === "editor" && <TypingPanel />}
              {!searching && id === "editor" && <ProblemsCachePanel />}
              {!searching && id === "preview" && <PreviewDataPanel />}
              {!searching && id === "viewBar" && <div className="views-panel"><ViewsPanel project={views} onChange={onViews} /></div>}
              {!searching && id === "debug" && <FrameLogPanel />}
            </section>
          ))}
          {project && (
            <section>
              <h2>Project</h2>
              <ProjectPanel />
            </section>
          )}
          {github && (
            <section>
              <h2>GitHub</h2>
              <GithubAccount />
            </section>
          )}
          {sync && (
            <section>
              <h2>Sync</h2>
              <SyncPanel />
            </section>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}

function Row({ name, state }: { name: Key; state: State }) {
  const it = definition(name);
  const overridden = name in state.project;
  const local = name in state.local;
  const modified = local || name in state.user;
  const broken = local ? state.localBroken : state.broken;
  const value = state.values[name];
  const wide = it.label === "Theme";
  return (
    <div className={["option", modified && "modified", wide && "wide"].filter(Boolean).join(" ")}>
      <div className="about">
        <div className="title">
          {it.label}
          {modified && (
            <button
              className="reset"
              title={local ? "Reset this computer’s value" : `Reset to default (${String(it.default) || (it.type === "font" ? "Monaco" : "empty")})`}
              disabled={broken}
              onClick={() => update(name, undefined)}
            >
              ↺ Reset
            </button>
          )}
          <button
            className="here"
            aria-pressed={local}
            title={
              local
                ? "Saved in settings.local.json. Click to follow settings.json again."
                : "Keep a separate value on this computer, in settings.local.json"
            }
            disabled={state.localBroken}
            onClick={() => setLocal(name, !local)}
          >
            {local ? "✓ " : ""}Only this computer
          </button>
        </div>
        <p>{it.description}</p>
        <code>{name}</code>
        {overridden && <p className="override">Set by this project’s brisa.json, which wins here.</p>}
      </div>
      <Control
        // A reset or a hand edit starts the control afresh.
        key={local ? "local" : modified ? "set" : "default"}
        definition={it}
        value={value}
        disabled={overridden || broken}
        onChange={(next) => update(name, next as never)}
      />
    </div>
  );
}

function Problems({ state, openJson }: { state: State; openJson: () => void }) {
  const { openFile, root } = useProject();
  const schemes = useSchemes();
  const files = [
    { name: "settings.json", problems: state.problems, open: openJson },
    {
      name: "settings.local.json",
      problems: state.localProblems,
      open: () => void settingsFile("local").then(openFile, (e) => message(String(e), { kind: "error" })),
    },
    { name: `${baseName(root)}/brisa.json`, problems: state.projectProblems, open: () => openFile(`${root}/brisa.json`) },
    ...schemes.files.map(({ id, problems }) => ({ name: `schemes/${id}.json`, problems, open: () => openFile(schemePath(id)) })),
  ].filter((file) => file.problems.length > 0);
  if (files.length === 0 && !state.error && !schemes.error) return null;
  return (
    <div className="problems" role="alert">
      {state.error && <p>{state.error}</p>}
      {schemes.error && <p>{schemes.error}</p>}
      {files.map(({ name, problems, open }) => (
        <div key={name}>
          <strong>Problems in {name}</strong>
          {problems.map((p) => (
            <p key={`${p.from}:${p.message}`}>
              Line {p.line}: {p.message}
            </p>
          ))}
          <button onClick={open}>Open the file</button>
        </div>
      ))}
      {(state.broken || state.localBroken) && (
        <p>Controls that write to a file that is not valid JSON are off, so it is not overwritten.</p>
      )}
    </div>
  );
}
