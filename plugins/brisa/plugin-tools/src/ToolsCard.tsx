/** Plugin Tools: the plugins you write, with what they say, what is wrong, and a line to try something with their `brisa`. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { message } from "@brisa/parts/dialog";
import { icons } from "@brisa/parts/icons";
import { showPluginApi, showSettings, useProject } from "@brisa/parts/project";
import { nameOf, runningOf, startAgain, switched, useEveryone, whyNot, type Item } from "@brisa/parts/plugins/host/host";
import { iconFor } from "@brisa/parts/plugins/host/kit";
import { clearLog, show, useLog, write, type Line } from "@brisa/parts/plugins/host/log";
import { byId } from "@brisa/parts/plugins/list";
import { isRemoved } from "@brisa/parts/plugins/store";
import { useSettings } from "@brisa/parts/settings/store";
import { failed, publish } from "@brisa/parts/plugins/market";
import { NewPlugin } from "@brisa/parts/plugins/NewPlugin";
import { editPlugin, openPlugins } from "@brisa/parts/plugins/work";
import "@brisa/parts/plugins/tools.css";

/** What was run before, for all the plugins. */
const past: string[] = [];

export function ToolsCard({ params, containerApi }: IDockviewPanelProps<{ id?: string; asked?: number }>) {
  useSettings();
  const all = useEveryone().filter((it) => it.own || !byId(it.id) || !isRemoved(it.id));
  const [open, setOpen] = useState(params.id);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (params.id) setOpen(params.id);
  }, [params.id, params.asked]);
  const list = [...all.filter((it) => it.own), ...all.filter((it) => !it.own)];
  return (
    <div className="plugin-panel tools">
      <div className="kit-bar">
        <button className="kit-button main" onClick={() => setCreating(true)}>New Plugin…</button>
        <button className="kit-button" onClick={() => void openPlugins()}>Open the Plugins Folder</button>
        <button className="kit-button" title="Every function that a plugin can use, to look up and to run" onClick={() => showPluginApi(containerApi)}>API</button>
      </div>
      {creating && <NewPlugin onClose={() => setCreating(false)} />}
      {list.map((it) => (
        <section key={it.id} data-plugin={it.id}>
          <button className="row kit-row tools-row" aria-expanded={it.id === open} aria-current={it.id === open || undefined} onClick={() => setOpen(it.id === open ? undefined : it.id)}>
            <span className="kit-icon">{iconFor(it.manifest?.icon ?? "star", { folder: it.folder } as never)}</span>
            <span className="kit-label"><b>{nameOf(it)}</b></span>
            <State it={it} />
          </button>
          {it.id === open && <Work it={it} />}
        </section>
      ))}
      {!list.length && <div className="center">Your plugins are in a folder of Brisa, which opens as a project.<br />They run while you write them.</div>}
    </div>
  );
}

function State({ it }: { it: Item }) {
  if (it.error || !it.manifest) return <span className="tools-bad">Error</span>;
  return <span className="hint">{whyNot(it) ? (switched(it) ? "Waiting" : "Off") : "On"}</span>;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour12: false });
const MARKS = { in: "›", out: "‹" } as const;

function Log({ lines, root }: { lines: readonly Line[]; root: string }) {
  const box = useRef<HTMLDivElement>(null);
  /** Follows the end, unless the user looks further up. */
  const follows = useRef(true);
  useEffect(() => {
    if (follows.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines]);
  const mine = lines.filter((line) => !line.root || line.root === root);
  return (
    <div className="tools-log" role="log" ref={box} onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => (follows.current = scrollHeight - scrollTop - clientHeight < 20)}>
      {mine.map((line, at) => (
        <div key={at} className={line.kind}>
          <span className="hint">{line.kind === "in" || line.kind === "out" ? MARKS[line.kind] : clock(line.at)}</span>
          {line.text}
          {line.times > 1 && <span className="tools-times">{line.times}</span>}
        </div>
      ))}
      {!mine.length && <span className="hint">What it says with brisa.log shows here</span>}
    </div>
  );
}

function Work({ it }: { it: Item }) {
  const { root } = useProject();
  const { id } = it;
  const lines = useLog(id);
  const [text, setText] = useState("");
  const [back, setBack] = useState(0);
  const [sending, setSending] = useState(false);
  const why = whyNot(it);
  const step = (by: number) => {
    const next = Math.min(past.length, Math.max(0, back + by));
    setBack(next);
    setText(next ? past[past.length - next] : "");
  };
  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    past.push(text);
    setBack(0);
    setText("");
    write(id, text, "in", root);
    try {
      const running = await runningOf(id, root);
      if (!running) throw new Error(why ?? it.error ?? "It is not running");
      const { runCode } = await import("@brisa/parts/plugins/host/run");
      write(id, show(await runCode(running, text)), "out", root);
    } catch (error) {
      write(id, show(error), "error", root);
    }
  };
  const send = () => {
    setSending(true);
    publish(id).catch(failed("Publish")).finally(() => setSending(false));
  };
  const open = () => void editPlugin(id).catch((error) => message(String(error), { kind: "error" }));
  return (
    <div className="tools-work">
      <div className="tools-buttons">
        <button className="kit-button" title={it.own ? undefined : "Opens its code. It runs from the plugins folder once you change it"} onClick={open}>Open</button>
        <button className="kit-button" disabled={!!why} onClick={() => startAgain(id)}>{icons.reload}Start Again</button>
        <button className="kit-button" onClick={() => clearLog(id)}>Clear</button>
        {it.own && !byId(id) && <button className="kit-button" disabled={sending} title="Sends it to everyone’s list, as a pull request" onClick={send}>{sending ? "Publishing…" : "Publish…"}</button>}
        <button className="kit-button" title="What it may do, and its settings" onClick={() => showSettings(`plugin:${id}`)}>Settings</button>
      </div>
      {(it.error || it.problems.length > 0) && <div className="plugin-failed"><span>{[it.error, ...it.problems].filter(Boolean).join("\n")}</span></div>}
      {!it.error && why && !it.problems.length && <p className="hint">{why}</p>}
      <Log lines={lines} root={root} />
      <form onSubmit={(e) => void run(e)}>
        <input
          aria-label="Run a line with brisa"
          placeholder='brisa.dialogs.toast("Hello")'
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            const by = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
            if (by) e.preventDefault(), step(by);
          }}
        />
      </form>
    </div>
  );
}
