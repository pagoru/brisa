/** Stacked areas: lines or files of each format over time. */
import { useMemo, useState } from "react";
import { color, count, date, growth, mainFormats, OTHER, type History, type Measure } from "./data";

const WIDTH = 1000;
const HEIGHT = 400;

/** The next round number, so the scale reads well. */
function ceiling(value: number) {
  const step = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return Math.ceil(value / step) * step || 1;
}

export function Growth({ history }: { history: History }) {
  const [measure, setMeasure] = useState<Measure>("lines");
  const [hover, setHover] = useState<number>();
  const { names, series, points } = useMemo(() => {
    const names = mainFormats(history, measure);
    const points = growth(history, names, measure);
    // One commit still draws as an area.
    if (points.length === 1) points.push({ ...points[0], time: points[0].time + 1 });
    const series = [...names, OTHER].filter((_, i) => points.some((p) => p.values[i] > 0));
    return { names, series, points };
  }, [history, measure]);

  const index = (format: string) => (format === OTHER ? names.length : names.indexOf(format));
  const start = points[0].time;
  const span = points[points.length - 1].time - start || 1;
  const top = ceiling(Math.max(...points.map((p) => p.values.reduce((a, b) => a + b, 0))));
  const x = (time: number) => ((time - start) / span) * WIDTH;
  const y = (value: number) => HEIGHT - (value / top) * HEIGHT;

  const below = points.map(() => 0);
  const areas = series.map((format) => {
    const lower = [...below];
    points.forEach((p, i) => (below[i] += Math.max(0, p.values[index(format)])));
    const up = points.map((p, i) => `${x(p.time)},${y(below[i])}`);
    const down = points.map((p, i) => `${x(p.time)},${y(lower[i])}`).reverse();
    return { format, shape: `M${[...up, ...down].join("L")}Z` };
  });

  const pointed = points[hover ?? points.length - 1];

  return (
    <div className="stats-growth">
      <div className="stats-bar">
        <button className={measure === "lines" ? "on" : ""} onClick={() => setMeasure("lines")}>Lines</button>
        <button className={measure === "files" ? "on" : ""} onClick={() => setMeasure("files")}>Files</button>
        <span className="stats-gap" />
        {history.folded > 0 && <span className="stats-note">{count(history.folded)} older commits folded into the start</span>}
      </div>
      <div className="stats-chart">
        <div className="stats-scale">
          <span>{count(top)}</span>
          <span>{count(top / 2)}</span>
          <span>0</span>
        </div>
        <div
          className="stats-plot"
          onPointerLeave={() => setHover(undefined)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const time = start + ((e.clientX - box.left) / box.width) * span;
            let nearest = 0;
            points.forEach((p, i) => Math.abs(p.time - time) < Math.abs(points[nearest].time - time) && (nearest = i));
            setHover(nearest);
          }}
        >
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none">
            {[0, 0.5, 1].map((at) => <line key={at} className="stats-grid" x1={0} x2={WIDTH} y1={at * HEIGHT} y2={at * HEIGHT} />)}
            {areas.map((area) => <path key={area.format} d={area.shape} style={{ fill: color(names, area.format) }} />)}
            {hover !== undefined && <line className="stats-cursor" x1={x(pointed.time)} x2={x(pointed.time)} y1={0} y2={HEIGHT} />}
          </svg>
        </div>
      </div>
      <div className="stats-dates">
        <span>{date(start)}</span>
        <span>{date(start + span)}</span>
      </div>
      {/* The legend shows the values of the pointed date, or the latest ones. */}
      <div className="stats-legend">
        <b>{date(pointed.time)}</b>
        {[...series].reverse().map((format) => (
          <span key={format}>
            <i style={{ background: color(names, format) }} />
            {format === OTHER ? "other" : format === "none" ? "no extension" : `.${format}`}
            <em>{count(pointed.values[index(format)])}</em>
          </span>
        ))}
      </div>
    </div>
  );
}
