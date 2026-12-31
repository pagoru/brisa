import { settleEditors } from "@brisa/parts/temp";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState, useMemo } from "react";
import { ContextMenu, type MenuAt } from "@brisa/parts/git/popups";
import { watchJobs } from "@brisa/parts/jobs";
import { isFolder, killPty, prepareToolchain, readyPty, resizePty, spawnPty, writePty } from "@brisa/parts/backend";
import { watchOutput } from "@brisa/parts/preview/servers";
import { placed } from "@brisa/parts/php/container";
import { takeCommand, useProject } from "@brisa/parts/project";
import { followMenu, linkPlugins, linkServers, preferences } from "@brisa/parts/cards/terminalLook";
import { TaskConsole } from "./TaskConsole";
import { onSettings } from "@brisa/parts/settings/store";
import { apply, finish, newRun, type Run, runStream } from "@brisa/parts/workflowRun";
import { closeRun, failedJobs, onlyJobs, plans, registerControls, rerunWorkflow, setRunData, setWorkflowStatus, stopWorkflow } from "@brisa/parts/workflows";
import { lastTarget } from "@brisa/parts/typing";
import { RunBar, RunSteps } from "@brisa/parts/cards/RunView";
import { handle } from "@brisa/parts/cards/terminalOutput";
import { SlotOf } from "@brisa/parts/plugins/host/kit";
import { pluginItems } from "@brisa/parts/plugins/host/menus";
import { addShell } from "@brisa/parts/plugins/host/terminals";

type Params = { cwd?: string; run?: string; plain?: boolean };

/** A task's tab shows its console, which stays when the tab closes. Any other terminal ends with its tab. */
export function TerminalCard(props: IDockviewPanelProps<Params>) {
  return props.params?.run ? <TaskConsole {...props} /> : <ShellCard {...props} />;
}

function ShellCard({ api, params }: IDockviewPanelProps<Params>) {
  const { root, openPreview } = useProject();
  const host = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState<Run>();
  const [steps, setSteps] = useState(true);
  const [menu, setMenu] = useState<MenuAt>();
  const focus = useRef(() => {});
  const about = useMemo(() => ({ id: api.id }), [api]);

  useEffect(() => {
    const id = crypto.randomUUID();
    const unwatch = watchJobs(id, root, api.id);
    const term = new Terminal({
      ...preferences(),
      macOptionIsMeta: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    fit.fit();

    const closeMenu = followMenu(host.current!, term, (menu) => setMenu({ ...menu, items: [...menu.items, ...pluginItems(root, "terminal", api.id)] }));
    focus.current = () => term.focus();

    linkServers(term, openPreview);
    linkPlugins(term, root);
    const shell = addShell(api.id, root, (text) => void writePty(id, text));

    // A workflow run's output also fills the steps view, which shows once a job starts.
    let current: Run | undefined;
    let shown = false;
    let redraw: ReturnType<typeof setTimeout> | undefined;
    // Many lines can arrive at once, so the view is redrawn at most ten times a second.
    const publish = () =>
      (redraw ??= setTimeout(() => {
        redraw = undefined;
        if (!current?.jobs.some((job) => job.key)) return;
        setRun({ ...current });
        setRunData(root, api.id, current);
      }, 100));
    const show = runStream({
      start() {
        const only = onlyJobs(api.id);
        current = newRun((plans.get(api.id) ?? []).filter((p) => !only || only.includes(p.id)), Date.now());
        shown = false;
        setRun(undefined);
        setWorkflowStatus(root, api.id, "running");
        setRunData(root, api.id, current);
      },
      event(event) {
        apply(current!, event, Date.now());
        if (!shown && event.jobID) {
          shown = true;
          setSteps(true);
        }
        publish();
      },
      end(mark) {
        finish(current!, mark, Date.now());
        setWorkflowStatus(root, api.id, current!.state);
        setRunData(root, api.id, current!);
        publish();
      },
    });
    // Ctrl+C reaches whatever runs in the shell, and the shell stays for another run.
    const unregister = registerControls(root, api.id, {
      send: (text) => void settleEditors(root).then(() => writePty(id, `${text}\r`)),
      interrupt: () => void writePty(id, "\x03"),
      failedJobs: () => [...new Set(current?.jobs.filter((j) => j.state === "failure").map((j) => j.id))],
    });

    // A task is typed into the shell, so Ctrl+C stops it and the shell stays for another run.
    const command = takeCommand(api.id);
    let prompted = () => {};
    const prompt = new Promise<void>((done) => (prompted = done));
    const findServers = watchOutput(root, api.id);
    const wanted = params?.cwd ?? root;
    // A folder it was opened in may be gone since.
    const start = params?.plain ? isFolder(wanted).then((there) => (there ? wanted : root)) : Promise.resolve(wanted);
    let closed = false;
    const note = (text: string) => !closed && term.write(`\x1b[2m${text}\x1b[0m\r\n`);
    // Pinned versions are downloaded first. The shell starts even if that fails: their commands then say why.
    const prepared = start.then((cwd) => prepareToolchain(cwd, note)).then(
      (tools) => tools.forEach((tool) => tool.error && note(tool.error)),
      (e) => note(String(e)),
    );
    const spawned = prepared.then(async () => {
      const cwd = await start;
      if (closed) return;
      await spawnPty(id, cwd, term.cols, term.rows, (data) => {
        if (data.length) shell.out(data);
        if (!data.length) term.write("\r\n[process exited]\r\n");
        else handle(() => void readyPty(id), (done) => {
          findServers(data);
          term.write(show(data), done);
        }, () => !!host.current?.contains(lastTarget() as Node | null));
        prompted();
      });
      // Closed while it was starting.
      if (closed) killPty(id);
    });
    spawned.catch((e) => term.write(String(e)));
    if (command) {
      const typed = settleEditors(root).then(() => placed(root, wanted, command)).catch((e) => (note(`\r\n${e}`), undefined));
      Promise.all([typed, spawned, prompt]).then(([text]) => (text ? writePty(id, `${text}\r`) : undefined), () => {});
    }

    term.onData((data) => writePty(id, data));
    term.onResize(({ cols, rows }) => resizePty(id, cols, rows));
    // Hidden tabs have no size; fitting them would shrink the shell to nothing.
    const resize = new ResizeObserver(() => host.current?.offsetHeight && fit.fit());
    resize.observe(host.current!);
    const unfollow = onSettings(() => {
      Object.assign(term.options, preferences());
      if (host.current?.offsetHeight) fit.fit();
    });
    const active = api.onDidActiveChange((e) => e.isActive && term.focus());
    if (api.isActive) term.focus();

    return () => {
      closed = true;
      shell.close();
      closeMenu();
      setMenu(undefined);
      unwatch();
      unregister();
      // The run and its result stay in the history; one still going ends as stopped.
      closeRun(root, api.id, current);
      clearTimeout(redraw);
      unfollow();
      active.dispose();
      resize.disconnect();
      term.dispose();
      killPty(id);
    };
  }, [root]);

  // The terminal stays underneath the steps, so it keeps its size and its output.
  return (
    <div className="fill run-card">
      <SlotOf root={root} name="terminal.top" data={about} />
      {run && <RunBar
          run={run}
          steps={steps}
          onSteps={setSteps}
          onStop={() => void stopWorkflow(root, api.id)}
          onRerun={() => void rerunWorkflow(root, api.id)}
          onRerunFailed={() => void rerunWorkflow(root, api.id, failedJobs(root, api.id))}
          failed={run.jobs.some((j) => j.state === "failure")}
        />}
      <div className="run-body">
        <div ref={host} className="fill terminal" />
        {run && steps && <RunSteps key={run.started} run={run} />}
      </div>
      {menu && (
        <ContextMenu
          at={menu}
          onClose={() => {
            setMenu(undefined);
            focus.current();
          }}
        />
      )}
    </div>
  );
}
