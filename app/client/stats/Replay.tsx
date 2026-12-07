/** The history played back, in the spirit of Gource: files appear, light up when changed, and go. */
import { useEffect, useMemo, useRef, useState } from "react";
import { layout, type Folder } from "./forest";
import { color, count, date, formatOf, mainFormats, type History } from "./data";

/** A drawn file. `heat` is 1 right after a change; `fade` falls to 0 once removed. */
type Dot = { x: number; y: number; tx: number; ty: number; heat: number; fade: number; gone: boolean; color: string };

const SPEEDS = [0.25, 1, 4];

export function Replay({ history, visible }: { history: History; visible: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const last = history.commits.length - 1;
  // The whole history takes about half a minute at 1×.
  const rate = Math.min(60, Math.max(3, history.commits.length / 30)) * speed;
  const names = useMemo(() => mainFormats(history, "files"), [history]);

  // What the animation draws, kept outside React.
  const scene = useRef({ index: -1, dots: new Map<number, Dot>(), folders: [] as Folder[], radius: 1, zoom: 0 });
  const target = useRef(0);
  target.current = Math.min(at, last);

  useEffect(() => {
    if (!visible || !playing) return;
    if (at >= last) return setPlaying(false);
    const timer = setInterval(() => setAt((now) => Math.min(last, now + 1)), 1000 / rate);
    return () => clearInterval(timer);
  }, [visible, playing, rate, at >= last]);

  useEffect(() => {
    if (!visible) return;
    const element = canvas.current!;
    const context = element.getContext("2d")!;
    const colors = new Map<string, string>();
    const resolve = (value: string) => {
      let found = colors.get(value);
      if (!found) {
        const name = value.slice(4, -1);
        colors.set(value, (found = getComputedStyle(element).getPropertyValue(name).trim()));
      }
      return found;
    };

    /** Brings the scene to the wanted commit. Going back starts over. */
    const advance = () => {
      const state = scene.current;
      const wanted = target.current;
      if (state.index === wanted) return;
      if (wanted < state.index) {
        state.index = -1;
        state.dots.clear();
      }
      const born: number[] = [];
      for (; state.index < wanted; state.index++) {
        for (const [id, status] of history.commits[state.index + 1].changes) {
          const dot = state.dots.get(id);
          if (status === "D") {
            if (dot) dot.gone = true;
          } else if (dot) {
            Object.assign(dot, { heat: 1, fade: 1, gone: false });
          } else {
            const fill = color(names, formatOf(history.paths[id]));
            state.dots.set(id, { x: 0, y: 0, tx: 0, ty: 0, heat: 1, fade: 1, gone: false, color: fill });
            born.push(id);
          }
        }
      }
      const placed = layout(history.paths, [...state.dots].filter(([, dot]) => !dot.gone).map(([id]) => id));
      for (const [id, spot] of placed.files) {
        const dot = state.dots.get(id)!;
        dot.tx = spot.x;
        dot.ty = spot.y;
        // New files grow out of their folder.
        if (born.includes(id)) Object.assign(dot, { x: spot.folder.x, y: spot.folder.y });
      }
      state.folders = placed.folders;
      state.radius = placed.radius;
    };

    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      advance();
      const state = scene.current;
      const ratio = devicePixelRatio;
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (element.width !== width * ratio || element.height !== height * ratio) {
        element.width = width * ratio;
        element.height = height * ratio;
      }
      const fit = Math.min(4, Math.min(width, height) / 2 / (state.radius + 16));
      state.zoom += ((fit || 1) - state.zoom) * 0.08;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.translate(width / 2, height / 2);
      context.scale(state.zoom, state.zoom);

      const text = resolve("var(--text-dim)");
      context.strokeStyle = text;
      context.lineWidth = 1 / state.zoom;
      context.globalAlpha = 0.25;
      for (const folder of state.folders) {
        if (!folder.parent) continue;
        context.beginPath();
        context.moveTo(folder.parent.x, folder.parent.y);
        context.lineTo(folder.x, folder.y);
        context.stroke();
      }
      for (const [id, dot] of state.dots) {
        dot.x += (dot.tx - dot.x) * 0.15;
        dot.y += (dot.ty - dot.y) * 0.15;
        dot.heat *= 0.95;
        if (dot.gone && (dot.fade -= 0.04) <= 0) {
          state.dots.delete(id);
          continue;
        }
        context.fillStyle = resolve(dot.color);
        if (dot.heat > 0.05) {
          context.globalAlpha = dot.heat * 0.35 * dot.fade;
          context.beginPath();
          context.arc(dot.x, dot.y, 4 + dot.heat * 10, 0, Math.PI * 2);
          context.fill();
        }
        context.globalAlpha = dot.fade;
        context.beginPath();
        context.arc(dot.x, dot.y, 4, 0, Math.PI * 2);
        context.fill();
      }
      // Names of the top folders, at a size that does not depend on the zoom.
      context.globalAlpha = 1;
      context.fillStyle = resolve("var(--text)");
      context.font = `${11 / state.zoom}px system-ui`;
      context.textAlign = "center";
      for (const folder of state.folders) {
        if (folder.parent && !folder.parent.parent) {
          context.fillText(folder.path.slice(0, -1), folder.middle.x, folder.middle.y - folder.radius);
        }
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [visible, history, names]);

  // A refresh can bring a different history.
  useEffect(() => {
    scene.current.index = -1;
    scene.current.dots.clear();
  }, [history]);

  const commit = history.commits[Math.min(at, last)];

  return (
    <div className="stats-replay">
      <div className="stats-bar">
        <button
          onClick={() => {
            if (!playing && at >= last) setAt(0);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>
        <input
          type="range"
          aria-label="Commit"
          min={0}
          max={last}
          value={Math.min(at, last)}
          onChange={(e) => {
            setPlaying(false);
            setAt(Number(e.target.value));
          }}
        />
        {SPEEDS.map((value) => (
          <button key={value} className={speed === value ? "on" : ""} onClick={() => setSpeed(value)}>{value}×</button>
        ))}
      </div>
      <div className="stats-commit">
        <b>{date(commit.time)}</b> {commit.author}: {commit.subject}
        <span>{count(Math.min(at, last) + 1)} of {count(last + 1)}</span>
      </div>
      <canvas ref={canvas} />
      <div className="stats-legend">
        {names.map((format) => (
          <span key={format}>
            <i style={{ background: color(names, format) }} />
            {format === "none" ? "no extension" : `.${format}`}
          </span>
        ))}
        <span><i style={{ background: "var(--chart-other)" }} />other</span>
      </div>
    </div>
  );
}
