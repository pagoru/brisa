/** Grouping by format, for the table, the growth chart and the replay. */

export type FileStat = { path: string; size: number; lines: number | null };
export type Change = [path: number, status: "A" | "M" | "D", lines: number];
export type Commit = { time: number; author: string; subject: string; changes: Change[] };
export type History = { paths: string[]; commits: Commit[]; folded: number };

/** `ts` for `a/b.ts`. Names like `Makefile` and `.gitignore` have none. */
export function formatOf(path: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "none";
}

export type Row = { format: string; files: number; lines: number; size: number; largest: number };

export function byFormat(files: FileStat[]): Row[] {
  const rows = new Map<string, Row>();
  for (const file of files) {
    const format = formatOf(file.path);
    const row = rows.get(format) ?? { format, files: 0, lines: 0, size: 0, largest: 0 };
    row.files += 1;
    row.size += file.size;
    row.lines += file.lines ?? 0;
    row.largest = Math.max(row.largest, file.lines ?? 0);
    rows.set(format, row);
  }
  return [...rows.values()].sort((a, b) => b.lines - a.lines || b.size - a.size);
}

export type Measure = "lines" | "files";
export const OTHER = "other";

/** The formats that get their own color: the ones that were largest at any time. */
export function mainFormats(history: History, measure: Measure, count = 7): string[] {
  const peaks = new Map<string, number>();
  walk(history, (totals) => {
    for (const [format, total] of totals) peaks.set(format, Math.max(peaks.get(format) ?? 0, total[measure]));
  });
  return [...peaks].filter(([, peak]) => peak > 0).sort((a, b) => b[1] - a[1]).slice(0, count).map(([format]) => format);
}

type Totals = Map<string, { lines: number; files: number }>;

/** Calls `visit` with the totals as they stood after each commit. */
function walk(history: History, visit: (totals: Totals, index: number) => void) {
  const totals: Totals = new Map();
  const lines = new Map<number, number>();
  history.commits.forEach((commit, index) => {
    for (const [id, status, delta] of commit.changes) {
      const format = formatOf(history.paths[id]);
      const total = totals.get(format) ?? { lines: 0, files: 0 };
      totals.set(format, total);
      const before = lines.get(id);
      if (status === "D") {
        if (before === undefined) continue;
        lines.delete(id);
        total.lines -= before;
        total.files -= 1;
      } else {
        lines.set(id, (before ?? 0) + delta);
        total.lines += delta;
        if (before === undefined) total.files += 1;
      }
    }
    visit(totals, index);
  });
}

/** `values` follows `names`, with everything else added up at the end. */
export type Point = { time: number; values: number[] };

/** At most `limit` points, evenly spread in time. */
export function growth(history: History, names: string[], measure: Measure, limit = 160): Point[] {
  const { commits } = history;
  if (!commits.length) return [];
  const start = commits[0].time;
  const span = Math.max(1, commits.reduce((latest, c) => Math.max(latest, c.time), start) - start);
  const points = new Map<number, Point>();
  let time = start;
  walk(history, (totals, index) => {
    // Commit dates can go backwards; the chart does not.
    time = Math.max(time, commits[index].time);
    const values = new Array(names.length + 1).fill(0);
    for (const [format, total] of totals) {
      const at = names.indexOf(format);
      values[at < 0 ? names.length : at] += total[measure];
    }
    points.set(Math.round(((time - start) / span) * (limit - 1)), { time, values });
  });
  return [...points.values()];
}

export const count = (n: number) => n.toLocaleString("en-US");

export function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let value = n / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export const date = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

export const color = (names: string[], format: string) => {
  const at = names.indexOf(format);
  return at < 0 ? "var(--chart-other)" : `var(--chart-${at + 1})`;
};
