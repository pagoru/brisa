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
import { SlotOf } from "../plugins/host/kit";
import { settingsPanels, useRegistry } from "../plugins/host/registry";
import { kinds, type Kind } from "../database/kinds";
import { pageOn, pageSwitches } from "../plugins/list";
import { pluginMatches, PluginsPage } from "../plugins/PluginsPage";
import { AddedSettings, PluginTheme } from "../plugins/Yours";
import { RailPage, railMatches } from "./RailPage";
import { EditorPreview, TerminalPreview } from "./Preview";
import { ProjectPanel } from "./ProjectPanel";
import { PreviewDataPanel } from "./PreviewDataPanel";
import { FrameLogPanel } from "./FrameLogPanel";
import { TypingPanel } from "./TypingPanel";
import { ProblemsCachePanel } from "./ProblemsCachePanel";
import { StoragePanel } from "./StoragePanel";
import { UpdatePanel } from "./UpdatePanel";
import { ViewsPanel } from "../views/ViewsPanel";
import type { ProjectViews } from "../views/store";
import { categories, definition, keys, pageOf, type Key } from "./schema";
import { sorted } from "./order";
import type { Problem } from "./parse";
import { VERSION } from "./migrations";
import { setLocal, settingsFile, update, useSettings, type State } from "./store";
import "./settings.css";

const matches = (key: Key, words: string[]) => {
  const { label, description, group } = definition(key);
  const text = `${key} ${group ?? ""} ${label} ${description}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

/** Keys by their subheading, both in alphabetical order; "" is for the ones without and comes first. */
const subgroups = (names: Key[]) => {
  const groups = new Map<string, Key[]>();
  for (const key of sorted(names, (key) => definition(key).label)) {
    const title = definition(key).group ?? "";
    groups.set(title, [...(groups.get(title) ?? []), key]);
  }
  return sorted([...groups], ([title]) => title);
};

/** The GitHub, Storage and Sync pages are not lists of settings; these words find them in search. */
const SYNC = "sync settings repository github git computers conflict";
const GITHUB = "github account sign in login log out gh cli repositories clone";
const STORAGE = "storage cache caches disk space size clear downloads runtimes deno node language servers package search problems scratch projects update builds http responses workflow runs preview browser data";
const PROJECT = "project brisa.json toolchain pin version deno node typescript prettier format ignore background glow colors";

/** The pages of the sidebar's Brisa group. */
const allPages = sorted<{ id: string; label: string }>(
  [...categories, { id: "github", label: "GitHub" }, { id: "storage", label: "Storage" }, { id: "sync", label: "Sync" }],
  (it) => it.label,
);

/** `plugin:notes` is the page about that plugin. */
const PLUGIN = "plugin:";
const pageAt = (page?: string) => (page?.startsWith(PLUGIN) ? "plugins" : page);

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
  useRegistry();
  const added = settingsPanels.in(root);
  const pages = allPages.filter(({ id }) => pageOn(id, state.values, added.some(({ it }) => it.page === id)));
  const [chosen, setCategory] = useState<string>(pageAt(page) ?? "appearance");
  /** The first page, while the plugin of the chosen one is off. */
  const category = chosen === "project" || pages.some(({ id }) => id === chosen) ? chosen : pages[0].id;
  const [query, setQuery] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  // Asked for a page from outside, such as a click on brisa.json in the files.
  useEffect(() => {
    if (!page) return;
    setQuery("");
    setCategory(pageAt(page)!);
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
  const found = (id: string) => keys.filter((key) => pageOf(key) === id && definition(key).type !== "projectColors" && definition(key).type !== "text" && !pageSwitches.has(key) && (!searching || matches(key, words)));
  /** The languages to show whole: on their page, and those a search names. */
  const named = sorted(languages, (it) => it.name).filter((it) => !searching || words.every((word) => it.words.includes(word)));
  const bases = kinds.filter((it) => !searching || words.every((word) => it.words.includes(word)));
  const hits = (id: string) => id === "plugins" ? found(id).length + pluginMatches(words).length : id === "rail" ? found(id).length + railMatches(words).length : found(id).length || (id === "languages" ? named.length : id === "database" ? bases.length : 0);
  /** Whether a search finds the page. */
  const hit = (id: string) => {
    const own = { github: GITHUB, storage: STORAGE, sync: SYNC }[id];
    return own ? words.every((word) => own.includes(word)) : hits(id) > 0;
  };
  const shown = pages.filter(({ id }) => (searching ? hit(id) : id === category));
  const project = searching ? words.every((word) => PROJECT.includes(word)) : category === "project";

  const openJson = () => void settingsFile().then(openFile, (e) => message(String(e), { kind: "error" }));

  return (
    <div className="settings-backdrop" hidden={!open} inert={!open} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className="settings" role="dialog" aria-modal="true" aria-label="Settings" tabIndex={-1} ref={dialog}>
      <button className="close" title="Close (Esc)" aria-label="Close" onClick={onClose}>{icons.close}</button>
      <nav>
        <label className="search">
          {icons.search}
          <input
            ref={field}
            placeholder="Search settings"
            aria-label="Search settings"
            value={query}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && query && (setQuery(""), e.stopPropagation())}
          />
          {query && (
            <button
              title="Clear (Esc)"
              aria-label="Clear"
              onClick={() => {
                setQuery("");
                field.current?.focus();
              }}
            >
              {icons.close}
            </button>
          )}
        </label>
        <div className="pages">
          <div className="categories">
            <h4>Brisa</h4>
            {pages.map(({ id, label }) => (
              <button
                key={id}
                className={!searching && id === category ? "current" : ""}
                disabled={searching && !hit(id)}
                onClick={() => {
                  setQuery("");
                  go(id);
                }}
              >
                {label}
                {searching && <span className="count">{hits(id) || ""}</span>}
              </button>
            ))}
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
          <Version state={state} />
        </div>
      </nav>

      <div className="page" ref={pageBox} onScroll={(e) => open && scrolls.current.set(lastCategory.current, e.currentTarget.scrollTop)}>
        <div className="column">
          <Problems state={state} openJson={openJson} />
          <Problems state={state} openJson={openJson} notes />
          {shown.length === 0 && !project && <div className="none">No settings match “{query}”</div>}
          {shown.map(({ id, label }) => {
            return (
            <section key={id}>
              <h2>{label}</h2>
              {id === "plugins" && <PluginsPage words={words} asked={asked} id={page?.startsWith(PLUGIN) ? page.slice(PLUGIN.length) : undefined} onPage={(page) => (setQuery(""), go(page))}>
                  {found(id).length > 0 && <div className="group plugins-group">{found(id).map((key) => <Row key={key} name={key} state={state} />)}</div>}
                </PluginsPage>}
              {!searching && id === "editor" && <EditorPreview values={state.values} />}
              {!searching && id === "terminal" && <TerminalPreview values={state.values} />}
              {!searching && id === "update" && <UpdatePanel channel={state.values["update.channel"]} />}
              {id === "languages" && named.length > 0 && (
                <LanguagesPage
                  shown={named}
                  open={open}
                  pathOf={(it) => (it.server ? state.values[`languages.${it.id}.path` as "languages.rust.path"] : "")}
                  rows={(it) => {
                    const own = sorted(keys.filter((key) => key.startsWith(`languages.${it.id}.`)), (key) => definition(key).label);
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
              {id === "database" && bases.length > 0 && (
                <SlotOf root={root} name="settings.databases" data={{
                  shown: bases,
                  open,
                  toggle: (it: Kind) => <Row name={it.enabled} state={state} />,
                  rows: (it: Kind) => {
                    const own = sorted(keys.filter((key) => key.startsWith(`database.${it.id}.`) && key !== it.enabled), (key) => definition(key).label);
                    return own.length > 0 && (
                      <>
                        <h3>Settings</h3>
                        <div className="group">
                          {own.map((key) => <Row key={key} name={key} state={state} />)}
                        </div>
                      </>
                    );
                  },
                }} />
              )}
              {id !== "plugins" && subgroups(found(id).filter((key) => (id !== "database" || !bases.some((it) => key.startsWith(`database.${it.id}.`))) && (id !== "languages" || !named.some((it) => key.startsWith(`languages.${it.id}.`))))).map(([title, names]) => (
                <Fragment key={title}>
                  {title && <h3>{title}</h3>}
                  <div className="group">
                    {names.map((key) => <Row key={key} name={key} state={state} />)}
                  </div>
                </Fragment>
              ))}
              {!searching && id === "appearance" && <PluginTheme />}
              {!searching && <AddedSettings page={id} />}
              {id === "rail" && <RailPage words={words} />}
              {id === "github" && <GithubAccount />}
              {id === "storage" && <StoragePanel open={open} />}
              {id === "sync" && <SyncPanel />}
              {!searching && id === "ai" && <AcceptKeys />}
              {!searching && id === "background" && <ProblemsCachePanel />}
              {!searching && id === "preview" && <PreviewDataPanel />}
              {!searching && id === "viewBar" && <div className="views-panel"><ViewsPanel project={views} onChange={onViews} /></div>}
              {!searching && id === "debug" && <FrameLogPanel />}
              {!searching && id === "debug" && <TypingPanel />}
            </section>
            );
          })}
          {project && (
            <section>
              <h2>Project</h2>
              <ProjectPanel />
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

/** Which version the settings files are on, and whether a newer Brisa wrote one. */
function Version({ state }: { state: State }) {
  const newest = Math.max(state.version, state.localVersion);
  const newer = newest > VERSION;
  const title = [
    state.version ? `settings.json: version ${state.version}` : "",
    state.localVersion ? `settings.local.json: version ${state.localVersion}` : "",
    `This Brisa writes version ${VERSION}.`,
    newer ? "A newer Brisa wrote the file. What this one does not know is kept." : "",
  ].filter(Boolean).join("\n");
  return (
    <div className="version" title={title}>
      Settings version {newest || VERSION}{newer && `, newer than this Brisa (${VERSION})`}
    </div>
  );
}

/** With `notes`, what is no mistake: names of another version of Brisa. */
function Problems({ state, openJson, notes = false }: { state: State; openJson: () => void; notes?: boolean }) {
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
  ]
    .map((file) => ({ ...file, problems: file.problems.filter((p: Problem) => !!p.note === notes) }))
    .filter((file) => file.problems.length > 0);
  if (files.length === 0 && (notes || (!state.error && !schemes.error))) return null;
  const lists = files.map(({ name, problems, open }) => (
    <div key={name}>
      <strong>{notes ? name : `Problems in ${name}`}</strong>
      {problems.map((p) => (
        <p key={`${p.from}:${p.message}`}>
          Line {p.line}: {p.message}
        </p>
      ))}
      <button onClick={open}>Open the file</button>
    </div>
  ));
  if (notes) {
    const count = files.reduce((sum, file) => sum + file.problems.length, 0);
    return (
      <details className="problems notes">
        <summary>{count} {count === 1 ? "entry" : "entries"} from another version of Brisa</summary>
        {lists}
      </details>
    );
  }
  return (
    <div className="problems" role="alert">
      {state.error && <p>{state.error}</p>}
      {schemes.error && <p>{schemes.error}</p>}
      {lists}
      {(state.broken || state.localBroken) && (
        <p>Controls that write to a file that is not valid JSON are off, so it is not overwritten.</p>
      )}
    </div>
  );
}
