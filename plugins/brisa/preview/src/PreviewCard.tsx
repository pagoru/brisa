import { invoke } from "@brisa/parts/invoke";
import { whenQuiet } from "@brisa/parts/typing";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { addScreen, dimensions, fit, isThemeSplit, MOST, replaceScreen, screensFrom, shared, themeSplit, type Screen } from "@brisa/parts/preview/screens";
import { pagesChanged, pagesClose, pagesOpen } from "@brisa/parts/backend";
import { usePreviewEnabled } from "@brisa/parts/preview/enabled";
import { pageAt, pageUrl } from "@brisa/parts/preview/pages";
import { followRestarts, moveTo, onServers, sameServer, servers, toUrl } from "@brisa/parts/preview/servers";
import { showDevtools, toggleDevtools, useProject } from "@brisa/parts/project";
import "./preview.css";
import { ChromeScreen, type Handle } from "./ChromeScreen";
import { ScreenControls } from "./PreviewScreen";
import { ThemeSwitch } from "./PreviewTheme";

/** What a screen takes besides its page, when there are several: matches preview.css. */
const GAP = 8;
const HEADER = 30;

/** `asked` changes each time a link is opened here. */
type Params = {
  url?: string;
  /** An HTML file of the project, shown instead of `url`. Its address has a new port each time, so it is not kept. */
  page?: string;
  screens?: Screen[];
  /** The screens from before the Light | Dark split, to go back to. */
  unsplit?: Screen[];
  /** Whether scrolling one screen scrolls the others. On unless turned off. */
  sync?: boolean;
  /** From layouts saved before there were several screens. */
  size?: Screen["size"];
  turned?: boolean;
  asked?: number;
};

/** What the header of the preview window does with the page. */
export type Controls = { reload: () => void; go: (address: string) => void; devtools: () => void };

/**
 * A running web project, drawn by the installed Chrome. The design and its limits are in docs/preview.md.
 * With `controls`, the header has Reload, the servers and Devtools, and the card leaves them out.
 */
export function PreviewCard({ api, containerApi: dock, params, controls }: IDockviewPanelProps<Params> & { controls?: Ref<Controls> }) {
  const { root, persist, openFile } = useProject();
  const [state, setState] = useState<Params>(params ?? {});
  const [typed, setTyped] = useState(state.url ?? "");
  const detect = usePreviewEnabled(root);
  /** Serves the project's own pages, only while one is shown. */
  const [server, setServer] = useState<{ id: number; origin: string }>();
  const url = state.page === undefined ? state.url : server && pageUrl(server.origin, state.page);
  const [found, setFound] = useState(() => servers(root));
  /** Counts reloads: each one loads the address again. */
  const [load, setLoad] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const asked = useRef(params?.asked);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  /** Why Chrome cannot show the pages. Reload tries again. */
  const [problem, setProblem] = useState("");
  const pages = useRef(new Map<number, Handle>());
  /** The screen last used: the others follow its scroll, and Devtools opens for it. */
  const used = useRef<number>(undefined);

  const bar = useRef<HTMLInputElement>(null);
  const [nav, setNav] = useState({ back: false, forward: false });
  /** Asks the first screen whether its history has a page before or after this one. */
  const refreshNav = () => {
    const first = [...pages.current.values()][0];
    void first?.history().then(({ url, ...buttons }) => {
      setNav(buttons);
      // The address follows the page, also when a single-page app changes its path. Not while typing.
      if (url.startsWith("http") && document.activeElement !== bar.current) setTyped(url);
    });
  };
  const step = (by: number) => {
    for (const handle of pages.current.values()) handle.step(by);
  };

  const change = (next: Params) => {
    const all = { ...state, ...next };
    setState(all);
    api.updateParameters(all);
    persist();
  };
  // The latest `change`, for listeners made once.
  const latest = useRef(change);
  latest.current = change;
  const go = (address: string) => {
    const url = toUrl(address);
    if (!url) return;
    setTyped(url);
    const page = pageAt(server?.origin, url);
    change(page === undefined ? { url, page } : { url: undefined, page });
    setLoad((n) => n + 1);
  };

  // A link clicked while the card is open.
  useEffect(() => {
    const listener = api.onDidParametersChange((next: Params) => {
      if ((!next.url && !next.page) || !next.asked || next.asked === asked.current) return;
      asked.current = next.asked;
      setState((before) => ({ ...before, url: next.url, page: next.page, asked: next.asked }));
      if (next.url) setTyped(next.url);
      setLoad((n) => n + 1);
      persist();
    });
    return () => listener.dispose();
  }, [api]);

  useEffect(() => setProblem(""), [load]);

  const serving = detect && state.page !== undefined;
  useEffect(() => {
    if (!serving) return;
    let closed = false;
    let id: number | undefined;
    pagesOpen(root).then((opened) => {
      // The card moved on while it started.
      if (closed) return void pagesClose(opened.id);
      id = opened.id;
      setServer(opened);
    }, (e) => closed || setProblem(String(e)));
    // Edits wait for a pause in the typing before they get here.
    const changed = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== root || id === undefined) return;
      void pagesChanged(id).then((yes) => yes && !closed && setLoad((n) => n + 1), () => {});
    };
    window.addEventListener("brisa:fs", changed);
    return () => {
      closed = true;
      window.removeEventListener("brisa:fs", changed);
      setServer(undefined);
      if (id !== undefined) void pagesClose(id);
    };
  }, [root, serving]);
  useEffect(() => {
    if (state.page !== undefined && url) setTyped(url);
  }, [url]);
  // A page from a terminal's process follows that process when it is started again.
  const now = useRef(url);
  now.current = url;
  useEffect(
    () =>
      followRestarts(root, () => now.current, {
        reload: () => whenQuiet("preview-reload", () => setLoad((n) => n + 1)),
        move: (url) => {
          const next = moveTo(now.current!, url);
          setTyped(next);
          latest.current({ url: next });
          setLoad((n) => n + 1);
        },
      }),
    [root],
  );
  useEffect(() => onServers(() => setFound(servers(root))), [root]);
  // An empty card opens the first server it hears of.
  useEffect(() => {
    if (detect && !state.url && state.page === undefined && found[0]) go(found[0]);
  }, [found, detect]);

  useEffect(() => {
    // A card behind another tab has no size; keeping the last one avoids a jump when it returns.
    const resize = new ResizeObserver(([entry]) => entry.contentRect.width && setRoom(entry.contentRect));
    resize.observe(stage.current!);
    return () => resize.disconnect();
  }, []);

  const screens = screensFrom(state);
  const many = screens.length > 1;
  const sizes = screens.map(dimensions);
  const device = many || sizes[0][0] > 0;
  /** Screens that fill the card, sharing it side by side. */
  const halves = many && sizes.every(([width]) => !width);
  const scale = fit(sizes, room, many ? { width: GAP * (screens.length - 1), height: HEADER } : undefined);
  const split = isThemeSplit(screens);
  const sync = state.sync !== false;
  const setScreen = (next: Screen) => change({ screens: replaceScreen(screens, next) });
  const devtools = async () => {
    const shown = pages.current.get(used.current ?? screens[0].id) ?? pages.current.get(screens[0].id);
    if (!shown) return;
    const url = await invoke<string>("chrome_devtools", { page: shown.page });
    toggleDevtools(dock, url);
  };
  useImperativeHandle(controls, () => ({ reload: () => setLoad((n) => n + 1), go, devtools: () => void devtools() }));
  /** A screen got a new page: an open Devtools card that showed this screen's old page follows it. */
  const retarget = async (screen: number, page: string) => {
    const open = dock.getPanel("devtools");
    if (!open) return;
    const watched = used.current ?? screens[0].id;
    if (screen !== watched) return;
    const url = await invoke<string>("chrome_devtools", { page });
    if (dock.getPanel("devtools") === open) open.api.updateParameters({ url });
  };
  /** Opens Devtools for this screen if needed, and resolves once its page can take a selection. */
  const openDevtools = async (screen: number) => {
    const shown = pages.current.get(screen);
    if (!shown) return;
    const url = await invoke<string>("chrome_devtools", { page: shown.page });
    if (!showDevtools(dock, url)) return;
    // The tools are a page in a frame: wait for it, and for its own start-up.
    for (let i = 0; i < 50 && !document.querySelector("iframe.devtools"); i++) await new Promise((r) => setTimeout(r, 100));
    const frame = document.querySelector<HTMLIFrameElement>("iframe.devtools");
    await new Promise<void>((done) => {
      frame?.addEventListener("load", () => done(), { once: true });
      setTimeout(done, 5000);
    });
    await new Promise((r) => setTimeout(r, 800));
  };
  const toggleSplit = () =>
    change(split
      ? { screens: state.unsplit ?? [{ ...screens[0], theme: undefined }], unsplit: undefined }
      : { screens: themeSplit(screens), unsplit: screens });

  return (
    <div className="preview">
      <form
        className="preview-bar"
        onSubmit={(e) => {
          e.preventDefault();
          go(typed);
        }}
      >
        <button type="button" title="Back" disabled={!nav.back} onClick={() => step(-1)}>←</button>
        <button type="button" title="Forward" disabled={!nav.forward} onClick={() => step(1)}>→</button>
        {!controls && <button type="button" title="Reload" disabled={!url} onClick={() => setLoad((n) => n + 1)}>↻</button>}
        <input
          ref={bar}
          value={typed}
          placeholder="localhost:3000"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => setTyped(e.target.value)}
          onFocus={(e) => e.target.select()}
        />
        <ThemeSwitch theme={shared(screens)} set={(theme) => change({ screens: screens.map((s) => ({ ...s, theme })) })} />
        <button type="button" title="Show the page in light and in dark, side by side" aria-pressed={split} className={split ? "on" : ""} onClick={toggleSplit}>Light | Dark</button>
        {!many && <ScreenControls screen={screens[0]} many={false} change={setScreen} />}
        <button type="button" title="Show another screen size beside this one" disabled={screens.length >= MOST} onClick={() => change({ screens: addScreen(screens) })}>+ Screen</button>
        {many && (
          <button type="button" title="Scroll all screens together" aria-pressed={sync} className={sync ? "on" : ""} onClick={() => change({ sync: !sync })}>Sync scroll</button>
        )}
        {!controls && <button type="button" title="Show the developer tools in a card" onClick={() => void devtools()}>Devtools</button>}
      </form>
      {!controls && detect && found.some((other) => !sameServer(other, url)) && (
        <div className="preview-servers">
          Running:
          {found.map((other) => (
            <button key={other} type="button" className={sameServer(other, url) ? "on" : ""} onClick={() => go(other)}>{other}</button>
          ))}
        </div>
      )}
      <div ref={stage} className={`preview-stage${device ? " device" : ""}${many ? " many" : ""}${halves ? " halves" : ""}`}>
        {!detect
          ? <div className="center">The preview is off for this project. Turn it on in Settings &gt; Project.</div>
          : problem
          ? <div className="center">{problem}</div>
          : url
          ? screens.map((screen, i) => {
            const [width, height] = sizes[i];
            const full = { width: "100%", height: "100%" };
            return (
              // Keyed by screen, and the same tree for one or many, so adding one reloads nothing.
              <div key={screen.id} className="preview-screen" style={width || halves ? undefined : full}>
                {many && (
                  <div className="preview-screen-bar" style={halves ? undefined : { width: width * scale }}>
                    <ScreenControls
                      screen={screen}
                      many
                      change={setScreen}
                      remove={() => change({ screens: screens.filter((s) => s.id !== screen.id) })}
                    />
                  </div>
                )}
                {/* The box takes the scaled size, so a large device still centers. */}
                <div className="preview-box" style={width ? { width: width * scale, height: height * scale } : halves ? undefined : full}>
                  <ChromeScreen
                    url={url}
                    load={load}
                    width={width}
                    height={height}
                    scale={width ? scale : 1}
                    theme={screen.theme ?? "system"}
                    handle={(handle) => {
                      if (!handle) return void pages.current.delete(screen.id);
                      pages.current.set(screen.id, handle);
                      refreshNav();
                      void retarget(screen.id, handle.page);
                    }}
                    touched={() => void (used.current = screen.id)}
                    devtools={() => openDevtools(screen.id)}
                    scrolled={(to) => {
                      if (!sync || used.current !== screen.id) return;
                      for (const [id, other] of pages.current) if (id !== screen.id) other.follow(to);
                    }}
                    openPath={(path, line, column) => {
                      // Only files inside the project.
                      if (!path.startsWith(root + "/") || path.includes("/../")) return;
                      openFile(path, line ? { line, column: Math.max(0, (column ?? 1) - 1) } : undefined);
                    }}
                    failed={setProblem}
                    navigated={refreshNav}
                  />
                </div>
              </div>
            );
          })
          : state.page !== undefined
          ? <div className="center">Opening {state.page}…</div>
          : <div className="center">Type an address, or run a dev server in a terminal</div>}
      </div>
    </div>
  );
}
