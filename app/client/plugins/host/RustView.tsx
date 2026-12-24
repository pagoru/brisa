/** Draws what the Rust half of a plugin says that a panel has. docs/plugins/api/ui-rust.md has the parts. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MenuItem, Tone } from "../api/brisa";
import { startAgain } from "./host";
import { api } from "./kit";
import type { Rust } from "./rust";

type Run = () => void;
type Row = { icon?: string; hint?: string; end?: string; bar?: number; depth?: number; selected?: boolean; menu?: MenuItem[]; onClick?: Run; onOpen?: Run; tone?: Tone; title?: string };
/** `is` says which part it is. The rest are the properties of the component with that name. */
export type View = Row & {
  is: string; key?: string; text?: string; code?: boolean; strong?: boolean; main?: boolean; disabled?: boolean; in?: View[]; label?: string;
  items?: Branch[]; columns?: string[]; rows?: View[][]; value?: string; options?: [string, string][]; on?: boolean; tabs?: [string, View][];
  first?: View; second?: View; language?: string; path?: string; kind?: "line" | "bars"; series?: [string, number[]][]; name?: string; data?: Record<string, unknown>;
  placeholder?: string; lines?: number; secret?: boolean; error?: string; onEnter?: Run; onChange?: (value: never) => void;
};
type Branch = { id: string; row: View; under?: Branch[] };

const all = (views: View[] = []) => views.map((it, at) => <Part key={it.key ?? at} it={it} />);
/** In the place of children that are plain text. */
const words = ({ text, code, strong }: View): ReactNode => (code || strong ? <api.Text code={code} strong={strong}>{text}</api.Text> : text);
const rowOf = ({ icon, hint, end, bar, depth, selected, menu, onClick, onOpen, tone, title }: View): Row => ({ icon, hint, end, bar, depth, selected, menu, onClick, onOpen, tone, title });

/** What is typed shows at once, and not only when the plugin has drawn it. */
function Field(p: View) {
  const [text, setText] = useState(p.value ?? "");
  const sent = useRef<string[]>([]);
  useEffect(() => {
    // An answer to what was typed before the last letter.
    const at = sent.current.indexOf(p.value ?? "");
    if (at >= 0) sent.current.splice(0, at + 1);
    if (at < 0 || !sent.current.length) (sent.current = []), setText(p.value ?? "");
  }, [p.value]);
  const change = (value: string) => {
    sent.current.push(value);
    setText(value);
    p.onChange?.(value as never);
  };
  return <api.Field label={p.label} value={text} placeholder={p.placeholder} lines={p.lines} secret={p.secret} error={p.error} onChange={change} onEnter={p.onEnter} />;
}

function Part({ it }: { it: View }): ReactNode {
  const look = { tone: it.tone, title: it.title };
  const change = (value: unknown) => it.onChange?.(value as never);
  const choice = { label: it.label, value: it.value ?? "", options: Object.fromEntries(it.options ?? []), onChange: change };
  switch (it.is) {
    case "text": return <api.Text {...look} code={it.code} strong={it.strong}>{it.text}</api.Text>;
    case "list": return <api.List {...look}>{it.in?.map((row, at) => (row.is === "row" ? <api.Row key={row.key ?? at} {...rowOf(row)}>{words(row)}</api.Row> : <Part key={row.key ?? at} it={row} />))}</api.List>;
    case "row": return <api.Row {...rowOf(it)}>{words(it)}</api.Row>;
    case "tree": return <api.Tree items={it.items ?? []} id={(one: Branch) => one.id} under={(one: Branch) => one.under} row={(one: Branch) => ({ ...rowOf(one.row), label: one.row.text ?? "" })} />;
    case "table": return <api.Table columns={it.columns ?? []} rows={(it.rows ?? []).map((cells) => cells.map((cell, at) => <Part key={at} it={cell} />))} />;
    case "button": return <api.Button {...look} main={it.main} icon={it.icon} disabled={it.disabled} onClick={() => it.onClick?.()}>{it.text}</api.Button>;
    case "field": return <Field {...it} />;
    case "select": return <api.Select {...choice} />;
    case "segmented": return <api.Segmented {...choice} />;
    case "switch": return <api.Switch label={it.label ?? ""} on={!!it.on} onChange={change} />;
    case "tabs": return <api.Tabs tabs={Object.fromEntries((it.tabs ?? []).map(([name, view]) => [name, <Part it={view} />]))} />;
    case "split": return <api.Split first={it.first && <Part it={it.first} />} second={it.second && <Part it={it.second} />} />;
    case "toolbar": return <api.Toolbar {...look}>{all(it.in)}</api.Toolbar>;
    case "section": return <api.Section {...look} label={it.label ?? ""}>{all(it.in)}</api.Section>;
    case "column": return <>{all(it.in)}</>;
    case "notice": return <api.Notice {...look}>{it.text}</api.Notice>;
    case "empty": return <api.Empty {...look}>{it.text}</api.Empty>;
    case "loading": return <api.Loading text={it.text} />;
    case "code": return <api.Code text={it.text ?? ""} language={it.language} />;
    case "markdown": return <api.Markdown text={it.text ?? ""} />;
    case "image": return <api.Image path={it.path ?? ""} />;
    case "chart": return <api.Chart kind={it.kind ?? "line"} series={Object.fromEntries(it.series ?? [])} />;
    case "slot": return <api.Slot name={it.name ?? ""} data={it.data} />;
  }
  return null;
}

/** Asks the plugin what to draw: at first, with other `props`, and when a state changes that it read. */
export function RustView({ rust, id, props }: { rust: Rust; id: number; props: unknown }) {
  const [view, setView] = useState<View>();
  const [error, setError] = useState<string>();
  const latest = useRef(props);
  latest.current = props;
  const draw = useRef<Run>(undefined);
  useEffect(() => {
    let gone = false, busy = false, more = false;
    const ask = async () => {
      if (busy) return void (more = true);
      busy = true;
      do {
        more = false;
        try {
          const next = await rust.run(id, [latest.current]);
          if (!gone) setView(next as View), setError(undefined);
        } catch (e) {
          if (!gone) setError((e as Error).message);
        }
      } while (more && !gone);
      busy = false;
    };
    draw.current = () => void ask();
    const off = rust.follow(id, draw.current);
    return () => {
      gone = true;
      off();
    };
  }, [rust, id]);
  const text = JSON.stringify(props, (_, it) => (typeof it === "function" ? undefined : it));
  useEffect(() => draw.current?.(), [rust, id, text]);
  if (error !== undefined) {
    return (
      <div className="kit-failed">
        <span>{rust.name} could not draw this</span>
        <pre>{error}</pre>
        <button type="button" className="kit-button" onClick={() => (rust.broke() ? startAgain(rust.name) : draw.current?.())}>Try Again</button>
      </div>
    );
  }
  return view ? <Part it={view} /> : null;
}
