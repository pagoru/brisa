import { invoke } from "@tauri-apps/api/core";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { addScreen, dimensions, fit, isThemeSplit, MOST, replaceScreen, screensFrom, shared, themeSplit, type Screen } from "../preview/screens";
import { chrome } from "../preview/cdp";
import { onServers, servers, toUrl } from "../preview/servers";
import { useProject } from "../project";
import "../preview/preview.css";
import { ChromeScreen, type Handle } from "./ChromeScreen";
import { ScreenControls } from "./PreviewScreen";
import { ThemeSwitch } from "./PreviewTheme";

/** What a screen takes besides its page, when there are several: matches preview.css. */
const GAP = 8;
const HEADER = 30;

/** `asked` changes each time a link is opened here. */
type Params = {
  url?: string;
  screens?: Screen[];
  /** The screens from before the Light | Dark split, to go back to. */
  unsplit?: Screen[];
  /** Whether scrolling one screen scrolls the others. On unless turned off. */
  sync?: boolean;
  /** What draws the pages. Chrome unless the system's web view was chosen. */
  engine?: "chrome" | "system";
  /** From layouts saved before there were several screens. */
  size?: Screen["size"];
  turned?: boolean;
  asked?: number;
};

/** A running web project, drawn by Chrome or in a frame. The design and its limits are in docs/preview.md. */
export function PreviewCard({ api, params }: IDockviewPanelProps<Params>) {
  const { root, persist } = useProject();
  const [state, setState] = useState<Params>(params ?? {});
  const [typed, setTyped] = useState(state.url ?? "");
  const [found, setFound] = useState(() => servers(root));
  /** Counts reloads: a new frame loads the address again. */
  const [load, setLoad] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const asked = useRef(params?.asked);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  /** The load that has arrived in each screen. Until then its frame is not shown, so nothing flashes white. */
  const [ready, setReady] = useState<Record<number, number>>({});
  const frames = useRef(new Map<number, HTMLIFrameElement>());
  /** Whether Chrome can be used, once known, and why not. */
  const [available, setChrome] = useState<boolean>();
  const [problem, setProblem] = useState("");
  const pages = useRef(new Map<number, Handle>());
  /** The Chrome screen last used: the others follow its scroll, and Devtools opens for it. */
  const used = useRef<number>(undefined);
  const wanted = state.engine !== "system";
  const engine = !wanted || available === false ? "system" : available ? "chrome" : undefined;

  const withoutChrome = (reason: string) => {
    setProblem(reason);
    setChrome(false);
  };
  useEffect(() => {
    if (wanted && available === undefined) {
      void chrome().then(
        (it) => it ? setChrome(true) : withoutChrome("No Chrome, Chromium or Edge found"),
        (error) => withoutChrome(String(error.message ?? error)),
      );
    }
  }, [wanted, available]);

  const change = (next: Params) => {
    const all = { ...state, ...next };
    setState(all);
    api.updateParameters(all);
    persist();
  };
  const go = (address: string) => {
    const url = toUrl(address);
    if (!url) return;
    setTyped(url);
    change({ url });
    setLoad((n) => n + 1);
  };

  // A link clicked while the card is open.
  useEffect(() => {
    const listener = api.onDidParametersChange((next: Params) => {
      if (!next.url || !next.asked || next.asked === asked.current) return;
      asked.current = next.asked;
      setState((before) => ({ ...before, url: next.url, asked: next.asked }));
      setTyped(next.url);
      setLoad((n) => n + 1);
      persist();
    });
    return () => listener.dispose();
  }, [api]);

  useEffect(() => onServers(() => setFound(servers(root))), [root]);
  // An empty card opens the first server it hears of.
  useEffect(() => {
    if (!state.url && found[0]) go(found[0]);
  }, [found]);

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
  const themes = screens.map((s) => s.theme ?? "system").join();
  const sync = state.sync !== false;
  const setScreen = (next: Screen) => change({ screens: replaceScreen(screens, next) });
  const devtools = () => {
    if (engine !== "chrome") return void invoke("open_devtools");
    const shown = pages.current.get(used.current ?? screens[0].id) ?? pages.current.get(screens[0].id);
    if (shown) void invoke("chrome_devtools", { page: shown.page });
  };
  const toggleSplit = () =>
    change(split
      ? { screens: state.unsplit ?? [{ ...screens[0], theme: undefined }], unsplit: undefined }
      : { screens: themeSplit(screens), unsplit: screens });

  const sendTheme = (id: number) =>
    frames.current.get(id)?.contentWindow?.postMessage({ brisaTheme: screens.find((s) => s.id === id)?.theme ?? "system" }, "*");

  // The script in each frame (preview_theme.js) shows its page in the theme it is sent. A page
  // that arrives by a link inside the frame asks for it.
  useEffect(() => {
    screens.forEach((s) => sendTheme(s.id));
    const answer = (event: MessageEvent) => {
      if (!event.data?.brisaHello) return;
      for (const [id, frame] of frames.current) if (frame.contentWindow === event.source) sendTheme(id);
    };
    window.addEventListener("message", answer);
    return () => window.removeEventListener("message", answer);
  }, [themes]);

  // The script in each frame (preview_scroll.js) reports its scroll; the others follow.
  useEffect(() => {
    if (!many || !sync) return;
    const follow = (event: MessageEvent) => {
      const to = event.data?.brisaScroll;
      const all = [...frames.current.values()];
      if (!to || !all.some((frame) => frame.contentWindow === event.source)) return;
      for (const frame of all) {
        if (frame.contentWindow !== event.source) frame.contentWindow?.postMessage({ brisaFollow: to }, "*");
      }
    };
    window.addEventListener("message", follow);
    return () => window.removeEventListener("message", follow);
  }, [many, sync]);

  return (
    <div className="preview">
      <form
        className="preview-bar"
        onSubmit={(e) => {
          e.preventDefault();
          go(typed);
        }}
      >
        <button type="button" title="Reload" disabled={!state.url} onClick={() => setLoad((n) => n + 1)}>↻</button>
        <input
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
        <select
          aria-label="Render engine"
          title={problem || "Render engine: the installed Chrome, or the system's web view"}
          value={engine ?? "chrome"}
          onChange={(e) => {
            // Choosing Chrome again looks for it again.
            setChrome(undefined);
            setProblem("");
            change({ engine: e.target.value as Params["engine"] });
          }}
        >
          <option value="chrome">Chrome</option>
          <option value="system">System</option>
        </select>
        <button type="button" title="Open the developer tools" onClick={devtools}>Devtools</button>
      </form>
      {found.some((url) => url !== state.url) && (
        <div className="preview-servers">
          Running:
          {found.map((url) => (
            <button key={url} className={url === state.url ? "on" : ""} onClick={() => go(url)}>{url}</button>
          ))}
        </div>
      )}
      <div ref={stage} className={`preview-stage${device ? " device" : ""}${many ? " many" : ""}${halves ? " halves" : ""}`}>
        {state.url
          ? engine && screens.map((screen, i) => {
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
                  {engine === "chrome"
                    ? (
                      <ChromeScreen
                        url={state.url!}
                        load={load}
                        width={width}
                        height={height}
                        scale={width ? scale : 1}
                        theme={screen.theme ?? "system"}
                        handle={(handle) => void (handle ? pages.current.set(screen.id, handle) : pages.current.delete(screen.id))}
                        touched={() => void (used.current = screen.id)}
                        scrolled={(to) => {
                          if (!sync || used.current !== screen.id) return;
                          for (const [id, other] of pages.current) if (id !== screen.id) other.follow(to);
                        }}
                        failed={withoutChrome}
                      />
                    )
                    : <iframe
                      key={load}
                      ref={(frame) => {
                        if (!frame) return;
                        frames.current.set(screen.id, frame);
                        return () => void frames.current.delete(screen.id);
                      }}
                      // Read by preview_theme.js before the page runs. Later changes are sent to it.
                      name={`brisa-theme:${screen.theme ?? "system"}`}
                      src={state.url}
                      className={ready[screen.id] === load ? "ready" : ""}
                      onLoad={() => {
                        sendTheme(screen.id);
                        setReady((before) => ({ ...before, [screen.id]: load }));
                      }}
                      title="Web preview"
                      // No top navigation: a page must never replace Brisa itself.
                      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
                      style={width ? { width, height, transform: `scale(${scale})` } : full}
                      />}
                </div>
              </div>
            );
          })
          : <div className="center">Type an address, or run a dev server in a terminal</div>}
      </div>
    </div>
  );
}
