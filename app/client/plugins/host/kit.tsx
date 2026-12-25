/** The components of `@brisa/api`: what the panels of plugins are drawn with. docs/plugins/api/ui.md describes them. */
import { Children, Component, createContext, Fragment, isValidElement, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { readBytes } from "../../backend";
import { createViewer } from "../../editor/viewer";
import { ContextMenu, type MenuAt } from "../../git/popups";
import { chevron, fileIcon, icons } from "../../icons";
import { imageType } from "../../images";
import { MarkdownPreview } from "../../markdown/MarkdownPreview";
import type * as Api from "../api/brisa";
import { byId } from "../list";
import { isBrisaError } from "./errors";
import { menuItems } from "./menus";
import { reportError, slots, useRegistry, type Running } from "./registry";
import { useValue } from "./state";

/** The plugin that draws this part of the window. */
export const Owner = createContext<Running | undefined>(undefined);
const useOwner = () => useContext(Owner)!;
export const useBrisa = () => useOwner().brisa;

const TONES: Record<Api.Tone, string> = {
  normal: "var(--text)",
  dim: "var(--text-dim)",
  accent: "var(--accent)",
  good: "var(--ansi-bright-green)",
  warning: "var(--icon-yellow)",
  bad: "var(--error)",
};
export const toneColor = (tone: Api.Tone = "normal") => TONES[tone] ?? TONES.normal;

/** An icon of Brisa by name, the icon of a file such as "a.ts", or an SVG of the plugin. */
export function iconFor(name: string | undefined, owner?: Running): ReactNode {
  if (!name) return null;
  if (Object.hasOwn(icons, name)) return (icons as Record<string, ReactNode>)[name];
  if (/\.svg$/.test(name) && owner) return <PluginImage owner={owner} path={name} />;
  return name.includes(".") ? fileIcon(name) : icons.star;
}

function PluginImage({ owner, path }: { owner: Running; path: string }) {
  return <img src={useBytes(`${owner.folder}/${path}`)} alt="" width={16} height={16} />;
}

function useBytes(path: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let made = "", gone = false;
    readBytes(path).then((bytes) => {
      if (gone) return;
      setUrl((made = URL.createObjectURL(new Blob([bytes], { type: imageType(path) }))));
    }, () => {});
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [path]);
  return url;
}

type Common = { tone?: Api.Tone; title?: string; children?: ReactNode };
const look = ({ tone, title }: Common) => ({ title, style: tone ? { color: toneColor(tone) } : undefined });
const pairs = <T extends string>(options: readonly T[] | Record<T, string>): [T, string][] =>
  Array.isArray(options) ? options.map((it: T) => [it, it]) : Object.entries(options) as [T, string][];

const Text = (p: Common & { code?: boolean; strong?: boolean }) => (
  <span {...look(p)} className={p.code ? "kit-code" : p.strong ? "kit-strong" : "kit-text"}>{p.children}</span>
);

/** Takes rows out of fragments, so that they can be counted. */
const flat = (children: ReactNode): ReactNode[] =>
  Children.toArray(children).flatMap((it) => (isValidElement<{ children?: ReactNode }>(it) && it.type === Fragment ? flat(it.props.children) : [it]));

/** From here on, only the rows in sight are drawn. */
const MANY = 200;

function List(p: Common) {
  const box = useRef<HTMLDivElement>(null);
  const rows = flat(p.children);
  const [seen, setSeen] = useState({ from: 0, to: MANY, height: 26 });
  const many = rows.length > MANY;
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !many) return;
    const look = () => {
      const height = element.querySelector<HTMLElement>(".kit-row")?.offsetHeight || 26;
      const from = Math.max(0, Math.floor(element.scrollTop / height) - 20);
      const to = from + Math.ceil(element.clientHeight / height) + 40;
      setSeen((now) => (now.from === from && now.to === to && now.height === height ? now : { from, to, height }));
    };
    look();
    element.addEventListener("scroll", look, { passive: true });
    const resized = new ResizeObserver(look);
    resized.observe(element);
    return () => {
      element.removeEventListener("scroll", look);
      resized.disconnect();
    };
  }, [many]);
  return (
    <div ref={box} role="list" className="kit-list" {...look(p)}>
      {many ? (
        <>
          <div style={{ height: Math.min(seen.from, rows.length) * seen.height }} />
          {rows.slice(seen.from, seen.to)}
          <div style={{ height: Math.max(0, rows.length - seen.to) * seen.height }} />
        </>
      ) : rows}
    </div>
  );
}

type RowProps = Common & {
  icon?: string; hint?: string; end?: ReactNode; depth?: number; selected?: boolean; bar?: number;
  label?: string; menu?: Api.MenuItem[]; onClick?: () => void; onOpen?: () => void;
};

function Row(p: RowProps & { open?: boolean | null }) {
  const [menu, setMenu] = useState<MenuAt>();
  const owner = useContext(Owner);
  const style = { ...look(p).style, paddingLeft: 12 + (p.depth ?? 0) * 16, "--part": Math.min(1, Math.max(0, p.bar ?? 0)) } as CSSProperties;
  return (
    <div
      role="listitem"
      className="row kit-row"
      title={p.title}
      style={style}
      aria-current={p.selected || undefined}
      data-bar={p.bar === undefined ? undefined : true}
      onClick={p.onClick}
      onDoubleClick={p.onOpen}
      onContextMenu={(e) => {
        if (!p.menu?.length) return;
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, items: menuItems(p.menu, owner) });
      }}
    >
      {p.open !== undefined && <span className="chevron" style={p.open === null ? { visibility: "hidden" } : undefined}>{chevron(!!p.open)}</span>}
      {p.icon && <span className="kit-icon">{iconFor(p.icon, owner)}</span>}
      <span className="kit-label">{p.label ?? p.children}</span>
      {p.hint && <span className="hint">{p.hint}</span>}
      {p.end !== undefined && <span className="hint">{p.end}</span>}
      {menu && <ContextMenu at={menu} onClose={() => setMenu(undefined)} />}
    </div>
  );
}

function Tree<T>(p: { items: T[]; id: (it: T) => string; under: (it: T) => T[] | undefined; row: (it: T) => RowProps & { label: string } }) {
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const flip = (id: string) => {
    const next = new Set(shut);
    if (!next.delete(id)) next.add(id);
    setShut(next);
  };
  const rows = (items: T[], depth: number): ReactNode[] =>
    items.flatMap((it) => {
      const id = p.id(it), under = p.under(it), row = p.row(it);
      const click = () => {
        if (under) flip(id);
        row.onClick?.();
      };
      return [<Row key={id} {...row} open={under ? !shut.has(id) : null} depth={depth} onClick={click} />, ...(under && !shut.has(id) ? rows(under, depth + 1) : [])];
    });
  return <List>{rows(p.items, 0)}</List>;
}

const Table = (p: { columns: string[]; rows: ReactNode[][]; onClick?: (row: number) => void }) => (
  <div className="kit-list kit-grid">
    <table className="kit-table">
      <thead><tr>{p.columns.map((name) => <th key={name}>{name}</th>)}</tr></thead>
      <tbody>
        {p.rows.map((cells, at) => <tr key={at} onClick={() => p.onClick?.(at)}>{cells.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}
      </tbody>
    </table>
  </div>
);

const Button = (p: Common & { main?: boolean; icon?: string; disabled?: boolean; onClick: () => void }) => {
  const owner = useContext(Owner);
  return (
    <button type="button" {...look(p)} className={p.main ? "kit-button main" : "kit-button"} disabled={p.disabled} onClick={p.onClick}>
      {iconFor(p.icon, owner)}
      {p.children}
    </button>
  );
};

function Field(p: { label?: string; value: string; placeholder?: string; lines?: number; secret?: boolean; error?: string; onChange: (value: string) => void; onEnter?: () => void }) {
  const shared = { value: p.value, placeholder: p.placeholder, spellCheck: false };
  return (
    <label className="kit-field">
      {p.label}
      {(p.lines ?? 1) > 1
        ? <textarea rows={p.lines} {...shared} onChange={(e) => p.onChange(e.target.value)} />
        : <input type={p.secret ? "password" : "text"} {...shared} onChange={(e) => p.onChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && p.onEnter?.()} />}
      {p.error && <span style={{ color: toneColor("bad") }}>{p.error}</span>}
    </label>
  );
}

type Choice<T extends string> = { label?: string; value?: T; options: readonly T[] | Record<T, string>; onChange: (value: T) => void };

const Select = <T extends string>(p: Choice<T>) => (
  <label className="kit-field">
    {p.label}
    <select value={p.value ?? ""} onChange={(e) => p.onChange(e.target.value as T)}>
      {p.value === undefined && <option value="" disabled />}
      {pairs(p.options).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  </label>
);

const Segmented = <T extends string>(p: Choice<T>) => (
  <div className="kit-segmented" role="radiogroup">
    {pairs(p.options).map(([value, label]) => (
      <button key={value} type="button" role="radio" aria-checked={value === p.value} onClick={() => p.onChange(value)}>{label}</button>
    ))}
  </div>
);

const Switch = (p: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label className="kit-switch">
    <span>{p.label}</span>
    <button type="button" role="switch" aria-label={p.label} aria-checked={p.on} onClick={() => p.onChange(!p.on)} />
  </label>
);

function Tabs(p: { tabs: Record<string, ReactNode>; first?: string }) {
  const names = Object.keys(p.tabs);
  const [picked, setPicked] = useState(p.first ?? names[0]);
  const shown = names.includes(picked) ? picked : names[0];
  return (
    <>
      <div className="kit-bar kit-tabs" role="tablist">
        {names.map((name) => <button key={name} type="button" role="tab" aria-selected={name === shown} onClick={() => setPicked(name)}>{name}</button>)}
      </div>
      {p.tabs[shown]}
    </>
  );
}

/** Narrower than this, one part takes it all. */
const NARROW = 320;

function Split(p: { first: ReactNode; second?: ReactNode; size?: number; down?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [part, setPart] = useState(p.size ?? 0.5);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    if (p.down) return;
    const resized = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < NARROW));
    resized.observe(box.current!);
    return () => resized.disconnect();
  }, [p.down]);
  const drag = (e: React.PointerEvent) => {
    const { left, top, width, height } = box.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const line = e.currentTarget as HTMLElement;
    line.onpointermove = (move) => setPart(Math.min(0.9, Math.max(0.1, p.down ? (move.clientY - top) / height : (move.clientX - left) / width)));
    line.onpointerup = () => (line.onpointermove = null);
  };
  const second = p.second !== undefined && p.second !== null && p.second !== false;
  const alone = second && narrow && !p.down;
  return (
    <div ref={box} className={p.down ? "kit-split down" : "kit-split"}>
      {!alone && <div className="part" style={second ? { flexGrow: part } : undefined}>{p.first}</div>}
      {second && !alone && <div className="line" onPointerDown={drag} />}
      {second && <div className="part" style={{ flexGrow: 1 - part }}>{p.second}</div>}
    </div>
  );
}

const Toolbar = (p: Common) => <div className="kit-bar" {...look(p)}>{p.children}</div>;

function Section(p: Common & { label: string; folds?: boolean }) {
  const [shut, setShut] = useState(false);
  return (
    <section>
      <h4 className="kit-head" title={p.title} aria-expanded={p.folds ? !shut : undefined} onClick={() => p.folds && setShut(!shut)}>
        {p.folds && (shut ? "› " : "⌄ ")}{p.label}
      </h4>
      {!shut && p.children}
    </section>
  );
}

const Notice = (p: Common & { onClose?: () => void }) => (
  <div className="kit-notice" title={p.title} style={{ background: `color-mix(in srgb, ${toneColor(p.tone ?? "accent")} 18%, transparent)` }}>
    <span>{p.children}</span>
    {p.onClose && <button type="button" aria-label="Close" onClick={p.onClose}>{icons.close}</button>}
  </div>
);

const Empty = (p: Common) => <div className="center" {...look(p)}>{p.children}</div>;
const Loading = (p: { text?: string; part?: number }) => (
  <div className="center"><span className="spinner" />{p.text}{p.part !== undefined && ` ${Math.round(p.part * 100)}%`}</div>
);

function Code(p: { text: string; language?: string; onChange?: (text: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const edits = !!p.onChange;
  useEffect(() => {
    if (!edits) return createViewer(box.current!, `a.${p.language ?? "txt"}`, p.text);
  }, [edits, p.text, p.language]);
  if (p.onChange) return <div className="kit-pre"><textarea className="kit-code" spellCheck={false} value={p.text} onChange={(e) => p.onChange!(e.target.value)} /></div>;
  return <div ref={box} />;
}

const Markdown = (p: { text: string }) => {
  const { root } = useOwner();
  return <div className="kit-markdown"><MarkdownPreview path={`${root}/README.md`} source={p.text} /></div>;
};

function Image(p: { path: string; width?: number }) {
  const { root } = useOwner();
  return <img className="kit-image" src={useBytes(/^([a-z]:)?\//i.test(p.path) ? p.path : `${root}/${p.path}`)} alt="" width={p.width} />;
}

function Chart(p: { kind: "line" | "bars"; series: Record<string, number[]>; labels?: string[] }) {
  const series = Object.entries(p.series);
  const top = Math.max(1e-9, ...series.flatMap(([, values]) => values));
  const long = Math.max(1, ...series.map(([, values]) => values.length));
  const color = (at: number) => `var(--chart-${(at % 7) + 1})`;
  const height = (value: number) => (value / top) * 112;
  return (
    <div className="kit-chart">
      {series.length > 1 && <div className="hint kit-legend">{series.map(([name], at) => <span key={name} style={{ "--of": color(at) } as CSSProperties}>{name}</span>)}</div>}
      <svg viewBox="0 0 300 120" preserveAspectRatio="none" role="img" aria-label={series.map(([name]) => name).join(", ")}>
        {series.map(([name, values], at) =>
          p.kind === "line"
            ? <polyline key={name} fill="none" vectorEffect="non-scaling-stroke" strokeWidth="2" stroke={color(at)} points={values.map((value, x) => `${(x * 300) / Math.max(1, long - 1)},${118 - height(value)}`).join(" ")} />
            : values.map((value, x) => (
              <rect key={`${name} ${x}`} fill={color(at)} x={((x + 0.12 + (at * 0.76) / series.length) * 300) / long} width={Math.max(0.5, (300 / long / series.length) * 0.72)} y={118 - height(value)} height={height(value)} />
            ))
        )}
      </svg>
      {p.labels && <div className="hint">{p.labels.map((label, at) => <span key={at}>{label}</span>)}</div>}
    </div>
  );
}

const UNITS = ["B", "KB", "MB", "GB", "TB"];
function bytes(size: number) {
  let at = 0;
  while (size >= 1000 && at < UNITS.length - 1) {
    size /= 1000;
    at++;
  }
  return `${at && size < 100 ? size.toFixed(1) : Math.round(size)} ${UNITS[at]}`;
}

function ago(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60_000);
  if (minutes < 1) return "now";
  const [count, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 1440 ? [Math.floor(minutes / 60), "hour"] : [Math.floor(minutes / 1440), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}

/** Keeps an error of a plugin inside its own part of the window. */
export class Guard extends Component<{ owner: Running; small?: boolean; children: ReactNode }, { error?: unknown }> {
  override state: { error?: unknown } = {};
  static getDerivedStateFromError = (error: unknown) => ({ error });
  override componentDidCatch(error: unknown) {
    reportError(this.props.owner, error);
  }
  override render() {
    const { error } = this.state;
    if (error === undefined) return this.props.children;
    if (this.props.small) return null;
    return (
      <div className="kit-failed">
        <span>{byId(this.props.owner.id)?.name ?? this.props.owner.id} could not draw this</span>
        <pre>{error instanceof Error ? error.message : String(error)}</pre>
        <button type="button" className="kit-button" onClick={() => this.setState({ error: undefined })}>Try Again</button>
      </div>
    );
  }
}

/** Something that a plugin draws, with its errors kept inside. */
export const Drawn = ({ owner, small, children }: { owner: Running; small?: boolean; children: ReactNode }) => (
  <Owner.Provider value={owner}><Guard key={owner.turn} owner={owner} small={small}>{children}</Guard></Owner.Provider>
);

/** `render` as a component of its own, so that it can use hooks. */
export function Draw<P>({ render, props }: { render: (props: P) => ReactNode; props: P }) {
  return render(props);
}

const nothing = {};
/** What the plugins of a project draw in one of the places of the window. */
export function SlotOf({ root, name, data = nothing }: { root: string; name: string; data?: Record<string, unknown> }) {
  useRegistry();
  const mark = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const mine = slots.in(root).filter(({ it }) => it.slot === name).sort((a, b) => a.it.order - b.it.order);
  const some = mine.length > 0;
  useLayoutEffect(() => {
    const around = some && mark.current?.parentElement;
    if (!around) return;
    const resized = new ResizeObserver(() => setWidth(around.clientWidth));
    resized.observe(around);
    return () => resized.disconnect();
  }, [some]);
  if (!some) return null;
  return (
    <span ref={mark} className="plugin-slot" data-slot={name}>
      {mine.map(({ owner, it, key }) => (
        <Drawn key={key} owner={owner} small><Draw render={it.render} props={{ data, width }} /></Drawn>
      ))}
    </span>
  );
}

const Slot = (p: { name: string; data?: Record<string, unknown> }) => <SlotOf root={useOwner().root} name={p.name} data={p.data} />;

type Values = Pick<typeof Api, "plugin" | "useValue" | "useBrisa" | "isBrisaError" | "Slot" | "Text" | "List" | "Row" | "Tree" | "Table" | "Button" | "Field" | "Select" | "Segmented" | "Switch" | "Tabs" | "Split" | "Toolbar" | "Section" | "Notice" | "Empty" | "Loading" | "Code" | "Markdown" | "Image" | "Chart" | "bytes" | "ago">;

/** What `import … from "@brisa/api"` gives. */
export const api: Values = {
  plugin: (start) => ({ start }),
  useValue, useBrisa, isBrisaError, bytes, ago,
  Slot, Text, List, Row, Tree, Table, Button, Field, Select, Segmented, Switch, Tabs, Split, Toolbar, Section, Notice, Empty, Loading, Code, Markdown, Image, Chart,
};

