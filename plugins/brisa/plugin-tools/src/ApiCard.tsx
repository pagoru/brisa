/** The API of plugins as a panel: every function in both languages, found by typing, and run in place. */
import type { IDockviewPanelProps } from "dockview-react";
import { Component, Fragment, isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { openOutside } from "@brisa/parts/backend";
import { ask } from "@brisa/parts/dialog";
import { icons } from "@brisa/parts/icons";
import { useProject } from "@brisa/parts/project";
import { stopTrying, toTry } from "@brisa/parts/plugins/host/host";
import { Drawn } from "@brisa/parts/plugins/host/kit";
import { show } from "@brisa/parts/plugins/host/log";
import { useRegistry, type Running } from "@brisa/parts/plugins/host/registry";
import { fullName, readReference, rustExample, rustName, searchReference, type Entry, type Group, type Reference } from "@brisa/parts/plugins/reference";
import "@brisa/parts/plugins/tools.css";

type Language = "ts" | "rust";
const DOCS = "https://github.com/pagoru/brisa/blob/master/docs/plugins/";
/** Narrower than this, the list and what was picked take turns. */
const NARROW = 620;
/** The first groups are open, as most look for something in them. */
const OPEN = 4;

/** For the next time the panel opens. */
let last: { at: string; language: Language } = { at: "", language: "ts" };

export function ApiCard({ api, params }: IDockviewPanelProps<{ id?: string; asked?: number }>) {
  const [reference, setReference] = useState<Reference>();
  const [text, setText] = useState("");
  const [at, setAt] = useState(params.id ?? last.at);
  const [language, setLanguage] = useState(last.language);
  const [width, setWidth] = useState(api.width);
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  useEffect(() => void readReference().then(setReference), []);
  useEffect(() => {
    const off = api.onDidDimensionsChange((e) => setWidth(e.width));
    return () => off.dispose();
  }, [api]);
  useEffect(() => {
    if (!params.id) return;
    setText("");
    setAt(params.id);
  }, [params.id, params.asked]);
  useEffect(() => void (last = { at, language }), [at, language]);
  const groups = reference?.groups ?? [];
  const found = useMemo(() => searchReference(groups, text), [groups, text]);
  if (!reference) return null;

  const typed = !!text.trim();
  const group = groups.find((it) => it.entries.some(({ id }) => id === at));
  const picked = group?.entries.find(({ id }) => id === at);
  const narrow = width < NARROW;
  const count = (list: Group[]) => list.reduce((sum, { entries }) => sum + entries.length, 0);
  const shut = (it: Group) => !typed && (folded[it.id] ?? (groups.indexOf(it) >= OPEN && it !== group));
  return (
    <div className="plugin-panel api">
      <div className="kit-bar api-bar">
        <input
          type="search"
          aria-label="Search the API"
          placeholder={`Search ${count(groups)} functions, components and events`}
          value={text}
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
            if (narrow) setAt("");
          }}
          onKeyDown={(e) => e.key === "Enter" && found[0] && setAt(found[0].entries[0].id)}
        />
        <div className="kit-segmented" role="radiogroup" aria-label="Language">
          {([["ts", "TypeScript"], ["rust", "Rust"]] as const).map(([id, name]) => <button key={id} role="radio" aria-checked={language === id} onClick={() => setLanguage(id)}>{name}</button>)}
        </div>
      </div>
      <div className="api-both">
        {!(narrow && picked) && (
          <nav className="api-list">
            {typed && <div className="hint api-count">{count(found) ? `${count(found)} found` : "Nothing found"}</div>}
            {found.map((it) => (
              <section key={it.id}>
                <button className="api-group" aria-expanded={!shut(it)} onClick={() => setFolded({ ...folded, [it.id]: !shut(it) })}>{it.label}<span className="hint">{it.entries.length}</span></button>
                {!shut(it) && it.entries.map((entry) => (
                  <button key={entry.id} className="api-row" aria-current={entry.id === at || undefined} onClick={() => setAt(entry.id)}>
                    <b>{(language === "rust" && rustName(entry)) || entry.name}</b>
                    <span className="hint">{entry.doc?.replace(/`/g, "")}</span>
                  </button>
                ))}
              </section>
            ))}
          </nav>
        )}
        {group && picked
          ? <Details key={picked.id} group={group} it={picked} language={language} types={reference.types} onBack={narrow ? () => setAt("") : undefined} />
          : !narrow && <div className="center">Everything a plugin can do.<br />Pick one to see it and run it.</div>}
      </div>
    </div>
  );
}

const PARTS = /("[^"]*"|\b[A-Za-z_]\w*\b)/g;
const WORDS = new Set(["string", "number", "boolean", "void", "unknown", "undefined", "object", "readonly", "true", "false", "impl", "fn", "str", "u32", "u64", "f64", "bool", "mut", "static", "type", "interface", "extends", "keyof"]);

/** A signature, where the name of a type shows what it is. */
function Signature({ code, types, onType }: { code: string; types: Reference["types"]; onType: (name: string) => void }) {
  const draw = (part: string) => {
    if (part.startsWith('"')) return <span className="s">{part}</span>;
    if (WORDS.has(part)) return <span className="w">{part}</span>;
    return Object.hasOwn(types, part) ? <button title={`What ${part} is`} onClick={() => onType(part)}>{part}</button> : part;
  };
  return <pre className="api-code">{code.split(PARTS).map((part, at) => <Fragment key={at}>{draw(part)}</Fragment>)}</pre>;
}

const withCode = (text: string) => text.split(/`([^`]+)`/).map((part, at) => (at % 2 ? <code key={at}>{part}</code> : part));

function Details({ group, it, language, types, onBack }: { group: Group; it: Entry; language: Language; types: Reference["types"]; onBack?: () => void }) {
  const [open, setOpen] = useState<string[]>([]);
  const flip = (name: string) => setOpen((all) => (all.includes(name) ? all.filter((other) => other !== name) : [...all, name]));
  const doc = (language === "rust" && it.rustDoc) || it.doc;
  const rust = rustExample(group, it);
  const without = it.kind === "component" ? "Rust has no such component." : group.id === "basics" ? "Rust has no need for it." : "Rust writes this one in another way: see the page.";
  return (
    <div className="api-details">
      {onBack && <button className="api-link" onClick={onBack}>‹ All</button>}
      <h3>{fullName(group, it)}</h3>
      {doc && <p>{withCode(doc)}</p>}
      {language === "ts" && <Signature code={it.code} types={types} onType={flip} />}
      {language === "rust" && (it.rust
        ? <><Signature code={it.rust} types={types} onType={flip} /><p className="hint">Call it as <code>{rust}</code></p></>
        : <p className="hint">{without}</p>)}
      {open.map((name) => (
        <div key={name} className="api-type">
          <button aria-label={`Close ${name}`} onClick={() => flip(name)}>{icons.close}</button>
          {types[name].doc && <p className="hint">{types[name].doc}</p>}
          <Signature code={types[name].code} types={types} onType={flip} />
        </div>
      ))}
      {it.needs && <p>Needs {it.needs} in <code>permissions</code> of plugin.json</p>}
      {language === "ts" && it.params && (
        <table className="api-params">
          <tbody>{it.params.map(({ name, type, optional }) => <tr key={name}><td><code>{name}</code></td><td><code>{type}</code></td><td className="hint">{optional ? "Optional" : ""}</td></tr>)}</tbody>
        </table>
      )}
      {language === "ts" ? <Try it={it} /> : it.rust && <p className="hint">Trying runs TypeScript. Both languages do the same here.</p>}
      <button className="api-link" onClick={() => void openOutside(DOCS + it.page)}>docs/plugins/{it.page}</button>
    </div>
  );
}

class Guard extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    return this.state.error ? <pre>{this.state.error.message}</pre> : this.props.children;
  }
}

/** What came back, as text to read. */
function pretty(value: unknown): string {
  if (value === undefined) return "Done";
  if (typeof value === "function") return "Added. It gave an Off, which takes it back.";
  if (value === null || typeof value !== "object" || value instanceof Error || value instanceof Uint8Array || "onChange" in value) return show(value);
  try {
    return JSON.stringify(value, (_, it) => (typeof it === "function" ? "ƒ" : it), 2);
  } catch {
    return show(value);
  }
}

/** These change more than the window: files, the repository, or what a program does. */
const changesMore = ({ needs }: Entry) => !!needs && /write|"run"|"projects"/.test(needs);
type Out = { value?: unknown; error?: string; running?: Running; ms: number };

function Try({ it }: { it: Entry }) {
  const { root } = useProject();
  useRegistry();
  const [code, setCode] = useState(it.example);
  const [out, setOut] = useState<Out>();
  const [running, setRunning] = useState<Running>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const turn = useRef(0);
  useEffect(() => void toTry(root).then(setRunning), [root]);
  const run = async () => {
    if (changesMore(it) && !(await ask("It runs for real in this project.", { title: `Run ${it.id}?`, okLabel: "Run" }))) return;
    const mine = ++turn.current, began = performance.now();
    setBusy(true);
    let next: Omit<Out, "ms">;
    try {
      const running = await toTry(root);
      setRunning(running);
      const { runCode } = await import("@brisa/parts/plugins/host/run");
      next = { value: await runCode(running, code), running };
    } catch (error) {
      next = { error: show(error) };
    }
    if (mine !== turn.current) return;
    setOut({ ...next, ms: performance.now() - began });
    setBusy(false);
  };
  const insert = async () => {
    const file = (await toTry(root)).brisa.editor.active();
    file?.insert(code);
    setNote(file ? `Added to ${file.path}` : "Open a file first");
  };
  const takeBack = async () => {
    await stopTrying(root);
    setRunning(await toTry(root));
    setOut(undefined);
  };
  return (
    <section className="api-try">
      <h4>Try it</h4>
      <textarea
        aria-label="Code to run"
        spellCheck={false}
        rows={Math.min(12, code.split("\n").length + 1)}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
          e.preventDefault();
          void run();
        }}
      />
      <div className="api-buttons">
        <button className="kit-button main" disabled={busy || it.id === "basics.plugin"} title="Ctrl+Enter" onClick={() => void run()}>{icons.run}Run</button>
        <button className="kit-button" onClick={() => void insert()}>Insert in the Code</button>
        {!!running?.offs.size && <button className="kit-button" title="Panels, commands, marks and colors that you tried" onClick={() => void takeBack()}>Take Back What It Added</button>}
        <span className="hint">{note}</span>
      </div>
      {out && (
        <div className={out.error ? "api-out bad" : "api-out"}>
          {out.running && isValidElement(out.value)
            ? <Drawn owner={out.running} small><Guard key={turn.current}>{out.value}</Guard></Drawn>
            : <pre>{out.error ?? pretty(out.value)}</pre>}
          <span className="hint">{Math.max(1, Math.round(out.ms))} ms</span>
        </div>
      )}
    </section>
  );
}
