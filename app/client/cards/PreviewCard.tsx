import { invoke } from "@tauri-apps/api/core";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { addScreen, dimensions, fit, MOST, screensFrom, type Screen } from "../preview/screens";
import { onServers, servers, toUrl } from "../preview/servers";
import { useProject } from "../project";
import "../preview/preview.css";
import { ScreenControls } from "./PreviewScreen";

/** What a screen takes besides its page, when there are several: matches preview.css. */
const GAP = 8;
const HEADER = 30;

/** `asked` changes each time a link is opened here. */
type Params = {
  url?: string;
  screens?: Screen[];
  /** Whether scrolling one screen scrolls the others. On unless turned off. */
  sync?: boolean;
  /** From layouts saved before there were several screens. */
  size?: Screen["size"];
  turned?: boolean;
  asked?: number;
};

/** A running web project in a frame. The design and its limits are in docs/preview.md. */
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
  const scale = fit(sizes, room, many ? { width: GAP * (screens.length - 1), height: HEADER } : undefined);
  const sync = state.sync !== false;
  const setScreen = (next: Screen) => change({ screens: screens.map((s) => (s.id === next.id ? next : s)) });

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
        {!many && <ScreenControls screen={screens[0]} many={false} change={setScreen} />}
        <button type="button" title="Show another screen size beside this one" disabled={screens.length >= MOST} onClick={() => change({ screens: addScreen(screens) })}>+ Screen</button>
        {many && (
          <button type="button" title="Scroll all screens together" aria-pressed={sync} className={sync ? "on" : ""} onClick={() => change({ sync: !sync })}>Sync scroll</button>
        )}
        <button type="button" title="Open the Web Inspector" onClick={() => void invoke("open_devtools")}>Devtools</button>
      </form>
      {found.some((url) => url !== state.url) && (
        <div className="preview-servers">
          Running:
          {found.map((url) => (
            <button key={url} className={url === state.url ? "on" : ""} onClick={() => go(url)}>{url}</button>
          ))}
        </div>
      )}
      <div ref={stage} className={`preview-stage${device ? " device" : ""}${many ? " many" : ""}`}>
        {state.url
          ? screens.map((screen, i) => {
            const [width, height] = sizes[i];
            const full = { width: "100%", height: "100%" };
            return (
              // Keyed by screen, and the same tree for one or many, so adding one reloads nothing.
              <div key={screen.id} className="preview-screen" style={width ? undefined : full}>
                {many && (
                  <div className="preview-screen-bar" style={{ width: width * scale }}>
                    <ScreenControls
                      screen={screen}
                      many
                      change={setScreen}
                      remove={() => change({ screens: screens.filter((s) => s.id !== screen.id) })}
                    />
                  </div>
                )}
                {/* The box takes the scaled size, so a large device still centers. */}
                <div style={width ? { width: width * scale, height: height * scale } : full}>
                  <iframe
                    key={load}
                    ref={(frame) => {
                      if (!frame) return;
                      frames.current.set(screen.id, frame);
                      return () => void frames.current.delete(screen.id);
                    }}
                    src={state.url}
                    className={ready[screen.id] === load ? "ready" : ""}
                    onLoad={() => setReady((before) => ({ ...before, [screen.id]: load }))}
                    title="Web preview"
                    // No top navigation: a page must never replace Brisa itself.
                    sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
                    style={width ? { width, height, transform: `scale(${scale})` } : full}
                  />
                </div>
              </div>
            );
          })
          : <div className="center">Type an address, or run a dev server in a terminal</div>}
      </div>
    </div>
  );
}
