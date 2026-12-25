/** The project's Docker Compose services and the computer's containers, with their state and buttons to act on them. */
import type { IDockviewPanelProps } from "dockview-react";
import { ask } from "@brisa/parts/dialog";
import { useEffect, useRef, useState } from "react";
import { composeAction, composeContainers, composeFiles, composeServices, containerAction, dockerContainers } from "@brisa/parts/backend";
import { track } from "@brisa/parts/background";
import { useProject } from "@brisa/parts/project";
import { isTyping } from "@brisa/parts/typing";
import { byProject, containerLogsCommand, containers, isUp, logsCommand, mood, serviceNames, services, type Container, type Service } from "./compose";
import { inlineCode } from "@brisa/parts/inlineCode";
import "./docker.css";

/** How often the state is asked while the card is in sight. */
const EVERY = 4000;

type Action = "up" | "start" | "stop" | "restart" | "remove" | "down";
const DOING: Record<Action, string> = {
  up: "Starting",
  start: "Starting",
  stop: "Stopping",
  restart: "Restarting",
  remove: "Removing",
  down: "Removing",
};
type Group = { file: string; services: Service[]; error: string };

export function DockerCard({ api }: IDockviewPanelProps) {
  const { root, openFile, runTask } = useProject();
  const [visible, setVisible] = useState(api.isVisible);
  const [groups, setGroups] = useState<Group[]>();
  /** Until it is clicked, the other containers show when the project has none of its own. */
  const [chosen, setAll] = useState<boolean>();
  const all = chosen ?? groups?.length === 0;
  const [others, setOthers] = useState<{ list: Container[]; error: string }>();
  /** What is being done, by file and service. */
  const [busy, setBusy] = useState<Record<string, Action>>({});
  const refresh = useRef(() => {});

  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);

  useEffect(() => {
    if (!visible) return;
    let closed = false;
    let timer = 0;
    let turn = 0;
    /** The services of each file, read again only when the project's files change. */
    let declared: { file: string; names: string[]; error: string }[] | undefined;

    const look = async () => {
      const mine = ++turn;
      clearTimeout(timer);
      const files = declared ?? await Promise.all((await composeFiles(root)).map((file) =>
        composeServices(file).then(
          (text) => ({ file, names: serviceNames(text), error: "" }),
          (e) => ({ file, names: [], error: String(e) }),
        )
      ));
      const found = await Promise.all(files.map(async ({ file, names, error }): Promise<Group> => {
        if (error) return { file, services: [], error };
        return composeContainers(file).then(
          (text) => ({ file, services: services(names, containers(text)), error: "" }),
          (e) => ({ file, services: services(names, []), error: String(e) }),
        );
      }));
      const list = all
        ? await dockerContainers().then((text) => ({ list: containers(text), error: "" }), (e) => ({ list: [], error: String(e) }))
        : undefined;
      // A newer look is on its way.
      if (closed || mine !== turn) return;
      // A file that could not be read is tried again, as Docker may be there by then.
      declared = files.some((f) => f.error) ? undefined : files;
      setGroups(found);
      setOthers(list);
      timer = window.setTimeout(next, EVERY);
    };
    const next = () => {
      if (isTyping()) timer = window.setTimeout(next, 1000);
      else look().catch((e) => !closed && setGroups([{ file: "", services: [], error: String(e) }]));
    };
    const changed = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== root) return;
      declared = undefined;
      next();
    };
    refresh.current = next;
    next();
    window.addEventListener("brisa:fs", changed);
    return () => {
      closed = true;
      clearTimeout(timer);
      window.removeEventListener("brisa:fs", changed);
    };
  }, [root, visible, all]);

  /** `key` is the row it belongs to. Asks first when it cannot be undone. */
  const act = async (key: string, action: Action, what: string, run: () => Promise<void>, warning?: string) => {
    const sure = !warning || await ask(warning, { title: "Docker", kind: "warning", okLabel: "Remove" });
    if (!sure) return;
    setBusy((now) => ({ ...now, [key]: action }));
    // A failure stays in the background tasks, with what Docker said.
    await track(`${DOING[action]} ${what}`, run, { key: `docker:${key}` }).catch(() => {});
    setBusy(({ [key]: _, ...rest }) => rest);
    refresh.current();
  };
  const follow = (name: string, command: string | undefined, cwd: string) => {
    if (command) runTask({ name, command, cwd });
  };
  const button = (label: string, title: string, doing: Action | undefined, action: Action, onClick: () => void, off = false) => (
    <button className={action === "remove" || action === "down" ? "danger" : undefined} title={title} disabled={!!doing || off} onClick={onClick}>
      {/* Both texts are there, one hidden, so the button is always as wide as the longer one. */}
      <span className={doing === action ? "away" : undefined}>{label}</span>
      <span className={doing === action ? undefined : "away"}>{DOING[action]}…</span>
    </button>
  );

  const serviceButtons = (file: string, up: boolean, made: boolean, service?: string) => {
    const key = `${file}\n${service ?? ""}`;
    const doing = busy[key] ?? busy[`${file}\n`];
    const what = service ?? "all services";
    const on = (action: Action, warning?: string) => () => void act(key, action, what, () => composeAction(file, action, service), warning);
    return (
      <span className="docker-buttons">
        {button("Up", "Create and start (docker compose up -d)", doing, "up", on("up"), !!service && up)}
        {button("Stop", "Stop", doing, "stop", on("stop"), !up)}
        {button("Restart", "Restart", doing, "restart", on("restart"), !up)}
        {service
          ? button("Remove", "Stop and remove its containers", doing, "remove",
            on("remove", `Stop and remove the containers of ${service}? What is not in a volume is lost.`), !made)
          : button("Down", "Stop and remove everything (docker compose down)", doing, "down",
            on("down", "Stop and remove every container and network of this file? Volumes are kept; what is not in one is lost."), !made)}
        <button title="Follow the logs in a terminal" disabled={!made} onClick={() => follow(`Logs ${service ?? ""}`.trim(), logsCommand(file, service), file.slice(0, file.lastIndexOf("/")))}>
          Logs
        </button>
      </span>
    );
  };

  const containerButtons = (c: Container) => {
    const key = `container\n${c.name}`;
    const doing = busy[key];
    const on = (action: Action, warning?: string) => () => void act(key, action, c.name, () => containerAction(c.name, action), warning);
    return (
      <span className="docker-buttons">
        {button("Start", "Start", doing, "start", on("start"), isUp(c))}
        {button("Stop", "Stop", doing, "stop", on("stop"), !isUp(c))}
        {button("Restart", "Restart", doing, "restart", on("restart"), !isUp(c))}
        {button("Remove", "Stop and remove", doing, "remove", on("remove", `Stop and remove the container ${c.name}? What is not in a volume is lost.`))}
        <button title="Follow the logs in a terminal" onClick={() => follow(`Logs ${c.name}`, containerLogsCommand(c.name), root)}>Logs</button>
      </span>
    );
  };

  if (!groups) return <div className="center">Asking Docker…</div>;
  return (
    <div className="docker">
      <div className="tree">
        {!groups.length && <div className="docker-note">No compose.yaml or docker-compose.yml in this project.</div>}
        {groups.map(({ file, services: list, error }) => (
          <section key={file}>
            {file && (
              <div className="row docker-file">
                <strong title={file} onClick={() => openFile(file)}>{file.slice(root.length + 1)}</strong>
                {list.length > 0 && serviceButtons(file, list.some(isUp), list.some((s) => s.state !== "not created"))}
              </div>
            )}
            {error && <div className="docker-error">{inlineCode(error)}</div>}
            {list.map((service) => (
              <div key={service.name} className="row" title={service.detail}>
                <span className={`docker-dot ${mood(service)}`} />
                <span>{service.name}</span>
                <span className="hint">{service.state}{service.health && ` · ${service.health}`}</span>
                {serviceButtons(file, isUp(service), service.state !== "not created", service.name)}
              </div>
            ))}
          </section>
        ))}
        <label className="row docker-all">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Every container of this computer
        </label>
        {all && others?.error && <div className="docker-error">{inlineCode(others.error)}</div>}
        {all && !others && <div className="docker-note">Asking Docker…</div>}
        {all && others && !others.error && !others.list.length && <div className="docker-note">There are none.</div>}
        {all && others && byProject(others.list).map(({ name, list }) => (
          <section key={name}>
            <div className="row docker-group">{name || "Without a Compose project"}</div>
            {list.map((c) => (
              <div key={c.name} className="row" title={c.status}>
                <span className={`docker-dot ${mood(c)}`} />
                <span>{c.name}</span>
                <span className="hint">{c.status}</span>
                {containerButtons(c)}
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
