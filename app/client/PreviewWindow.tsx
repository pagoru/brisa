/** A window that shows only the Web Preview of one project. See docs/preview-window.md. */
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { openPorts, readPreviewWindow } from "./backend";
import { DevtoolsFrame } from "../../plugins/brisa/preview/src/DevtoolsCard";
import { PreviewCard, type Controls } from "../../plugins/brisa/preview/src/PreviewCard";
import { Dropdown, type Item } from "./Dropdown";
import { Glow, useProjectGlow } from "./glow";
import { icons, logo } from "./icons";
import { MAC } from "./keys";
import { trackPreview } from "./preview/enabled";
import { adoptServers, allServers, onServers, portOf, sameServer, type Server } from "./preview/servers";
import { baseName, ProjectContext, shortPath, type Project } from "./project";
import { ProjectBadge } from "./ProjectBadge";
import { useSettings } from "./settings/store";
import { useFullscreen, WindowControls } from "./WindowControls";

const KEY = "brisa.previewWindow:";
const SHARE = "brisa.previewWindow.devtools";
/** Share of the height that Devtools may take, in percent. */
const clampShare = (share: number) => Math.min(80, Math.max(15, share || 38));

type Params = { url?: string; page?: string; asked?: number };

/** What the card needs of a dock, for a window with no other cards: the Preview, and Devtools below it. */
function windowDock(root: string, url: string, show: { url: (url?: string) => void; tools: (url?: string) => void }) {
  const listeners = new Set<(params: Params) => void>();
  const saved: Params = JSON.parse(localStorage.getItem(KEY + root) ?? "{}");
  let params: Params = url ? { ...saved, url, page: undefined } : saved;
  const save = (next: Params) => {
    params = next;
    localStorage.setItem(KEY + root, JSON.stringify({ ...next, asked: undefined }));
    show.url(next.url);
  };
  const api = {
    updateParameters: save,
    onDidParametersChange: (listener: (params: Params) => void) => {
      listeners.add(listener);
      return { dispose: () => void listeners.delete(listener) };
    },
  };
  let tools: object | undefined;
  const openTools = (url: string) => {
    show.tools(url);
    tools = {
      group: { id: "devtools", api: { location: { type: "grid" } } },
      api: {
        close: () => {
          tools = undefined;
          show.tools(undefined);
        },
        updateParameters: (next: { url: string }) => show.tools(next.url),
      },
    };
    return tools;
  };
  const containerApi = {
    getPanel: (id: string) => (id === "devtools" ? tools : undefined),
    addPanel: ({ params }: { params: { url: string } }) => openTools(params.url),
  };
  return {
    params,
    props: { api, containerApi, params } as unknown as IDockviewPanelProps<Params>,
    /** Another window asked for this address. */
    open: (url: string) => {
      save({ ...params, url, page: undefined });
      for (const listener of listeners) listener({ url, asked: Date.now() });
    },
  };
}

const nothing = () => {};

export function PreviewWindow({ root, url: first }: { root: string; url: string }) {
  const [url, setUrl] = useState<string>();
  const [tools, setTools] = useState<string>();
  const [dock] = useState(() => windowDock(root, first, { url: setUrl, tools: setTools }));
  const [project] = useState((): Project => ({
    root,
    openFile: nothing,
    expanded: new Set(),
    persist: nothing,
    runTask: nothing,
    showRun: nothing,
    showResponses: nothing,
    openPreview: dock.open,
    setEnvironment: nothing,
  }));
  const controls = useRef<Controls>(null);
  const cards = useRef<HTMLElement>(null);
  const [share, setShare] = useState(() => clampShare(Number(localStorage.getItem(SHARE))));
  const [dragging, setDragging] = useState(false);
  const { servers, refresh } = useServers(root, dock.open);
  const [listing, setListing] = useState(false);
  const fullscreen = useFullscreen();
  const { values } = useSettings();
  const name = baseName(root);
  useProjectGlow(name, values);

  useEffect(() => setUrl(dock.params.url), [dock]);
  useEffect(() => void getCurrentWindow().setTitle(`${name} (preview) - Brisa`), [name]);
  const enabled = values["preview.enabled"];
  useEffect(() => {
    if (!enabled) void getCurrentWindow().close();
  }, [enabled]);
  // The project's brisa.json can turn the preview off. It is read again when the window comes back.
  useEffect(() => {
    let stop = trackPreview(root);
    const again = () => {
      stop();
      stop = trackPreview(root);
    };
    window.addEventListener("focus", again);
    return () => {
      stop();
      window.removeEventListener("focus", again);
    };
  }, [root]);

  const items: Item[] = [
    { heading: servers.length ? "Running in this project" : "No servers running in this project" },
    ...servers.map((server): Item => ({
      label: hostOf(server.url),
      hint: sameServer(server.url, url) ? "current" : undefined,
      title: server.url,
      icon: <span className="live" />,
      run: () => controls.current?.go(server.url),
    })),
    "separator",
    { label: "Refresh ports", icon: icons.reload, run: () => void refresh().then(() => setListing(true)) },
  ];
  const running = servers.some((server) => sameServer(server.url, url));

  return (
    <div className="project">
      <div className="app preview-window">
        <Glow />
        <header className={MAC && !fullscreen ? "titlebar lights" : "titlebar"} data-tauri-drag-region="deep">
          {logo}
          <div className="this-project" title={shortPath(root)}>
            <ProjectBadge name={name} />
            <strong className="label">{name}</strong>
          </div>
          <Dropdown
            title="Servers running in this project"
            open={listing}
            onToggle={(open) => {
              setListing(open);
              if (open) void refresh();
            }}
            items={items}
          >
            {running && <span className="live" />}
            <span className="label">{url ? hostOf(url) : "Servers"}</span>
            {icons.down}
          </Dropdown>
          <button title="Reload the page" aria-label="Reload the page" disabled={!url} onClick={() => controls.current?.reload()}>
            {icons.reload}
          </button>
          <div className="spacer" />
          <button
            title={tools ? "Hide the developer tools" : "Show the developer tools"}
            aria-pressed={!!tools}
            className={tools ? "on" : ""}
            disabled={!url}
            onClick={() => controls.current?.devtools()}
          >
            {icons.code}
            Devtools
          </button>
          {!MAC && <WindowControls />}
        </header>
        <div className="body">
          <main className="cards" ref={cards}>
            <div className="island">
              <ProjectContext.Provider value={project}>
                <PreviewCard {...dock.props} controls={controls} />
              </ProjectContext.Provider>
            </div>
            {tools && (
              <>
                <div
                  className="divider"
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDragging(true);
                  }}
                  onPointerMove={(e) => {
                    if (!dragging) return;
                    const { bottom, height } = cards.current!.getBoundingClientRect();
                    setShare(clampShare(((bottom - e.clientY) / height) * 100));
                  }}
                  onLostPointerCapture={() => {
                    setDragging(false);
                    localStorage.setItem(SHARE, String(share));
                  }}
                />
                {/* A frame takes the pointer from the drag. */}
                <div className="island tools" style={{ height: `${share}%`, pointerEvents: dragging ? "none" : undefined }}>
                  <DevtoolsFrame url={tools} />
                </div>
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The servers the project's other windows run, and `open` for the addresses they ask for. */
function useServers(root: string, open: (url: string) => void) {
  const all = () => allServers().get(root) ?? [];
  const [list, setList] = useState<Server[]>(all);
  /** Servers that did not answer, with when they were last printed: printed again, they show again. */
  const [stopped, setStopped] = useState<ReadonlyMap<string, number>>(new Map());

  const read = async () => {
    const { ask, servers } = await readPreviewWindow(root);
    adoptServers(root, servers);
    return ask;
  };
  /** Reads the list again and leaves out what no longer answers. */
  const refresh = async () => {
    await read().catch(console.error);
    const servers = all();
    const answering = new Set(await openPorts(servers.map((server) => portOf(server.url))));
    setStopped(new Map(servers.filter((s) => !answering.has(portOf(s.url))).map((s) => [s.url, s.at ?? 0])));
  };

  useEffect(() => {
    const off = onServers(() => setList(all()));
    let asked: number | undefined;
    const changed = () =>
      void read().then((ask) => {
        if (!ask || ask.at === asked) return;
        asked = ask.at;
        if (ask.url) open(ask.url);
      }, console.error);
    changed();
    const unlisten = listen("preview-window-changed", changed);
    return () => {
      off();
      void unlisten.then((stop) => stop());
    };
  }, [root]);

  return { servers: list.filter((s) => !stopped.has(s.url) || (s.at ?? 0) > stopped.get(s.url)!), refresh };
}
