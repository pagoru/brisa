import { invoke } from "@tauri-apps/api/core";
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useRef, useState } from "react";
import { onServers, servers, toUrl } from "../preview/servers";
import { useProject } from "../project";
import "../preview/preview.css";

const SIZES = {
  fill: { label: "Fill", width: 0, height: 0 },
  se: { label: "iPhone SE 375 × 667", width: 375, height: 667 },
  phone: { label: "iPhone 393 × 852", width: 393, height: 852 },
  android: { label: "Android 412 × 915", width: 412, height: 915 },
  tablet: { label: "iPad 768 × 1024", width: 768, height: 1024 },
  laptop: { label: "Laptop 1280 × 800", width: 1280, height: 800 },
};

/** `asked` changes each time a link is opened here. */
type Params = { url?: string; size?: keyof typeof SIZES; turned?: boolean; asked?: number };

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
  /** The load that has arrived. Until then the frame is not shown, so nothing flashes white. */
  const [ready, setReady] = useState(-1);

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

  const size = SIZES[state.size ?? "fill"] ?? SIZES.fill;
  const [width, height] = state.turned ? [size.height, size.width] : [size.width, size.height];
  const scale = width ? Math.min(1, room.width / width, room.height / height) : 1;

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
        <select value={state.size ?? "fill"} onChange={(e) => change({ size: e.target.value as Params["size"] })}>
          {Object.entries(SIZES).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="button" title="Swap width and height" disabled={!width} onClick={() => change({ turned: !state.turned })}>Rotate</button>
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
      <div ref={stage} className={width ? "preview-stage device" : "preview-stage"}>
        {state.url
          ? (
            // The box takes the scaled size, so a large device still centers.
            <div style={width ? { width: width * scale, height: height * scale } : { width: "100%", height: "100%" }}>
              <iframe
                key={load}
                src={state.url}
                className={ready === load ? "ready" : ""}
                onLoad={() => setReady(load)}
                title="Web preview"
                // No top navigation: a page must never replace Brisa itself.
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
                style={width ? { width, height, transform: `scale(${scale})` } : { width: "100%", height: "100%" }}
              />
            </div>
          )
          : <div className="center">Type an address, or run a dev server in a terminal</div>}
      </div>
    </div>
  );
}
