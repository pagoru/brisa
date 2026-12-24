/** Places commits in lanes. Commits must come children first, as `git log` gives them. */

/** A line across half a row, between two lanes. */
export type Line = { from: number; to: number; color: number };
export type GraphRow = { column: number; top: Line[]; bottom: Line[]; width: number };

export function layoutGraph(commits: { hash: string; parents: string[] }[]): GraphRow[] {
  /** The commit each lane is waiting for. */
  const lanes: (string | null)[] = [];
  const free = () => {
    const hole = lanes.indexOf(null);
    return hole < 0 ? lanes.length : hole;
  };

  return commits.map(({ hash, parents }) => {
    let column = lanes.indexOf(hash);
    /** No child above: a branch tip. */
    const tip = column < 0;
    if (tip) column = free();
    const top: Line[] = lanes.flatMap((waiting, i) =>
      waiting === null || waiting === undefined ? [] : [{ from: i, to: waiting === hash ? column : i, color: i }],
    );
    lanes.forEach((waiting, i) => waiting === hash && (lanes[i] = null));
    lanes[column] = null;

    const bottom: Line[] = lanes.flatMap((waiting, i) => (waiting ? [{ from: i, to: i, color: i }] : []));
    parents.forEach((parent, n) => {
      let at = lanes.indexOf(parent);
      if (at < 0) {
        at = n === 0 ? column : free();
        lanes[at] = parent;
      }
      bottom.push({ from: column, to: at, color: n === 0 ? column : at });
    });
    while (lanes.length && !lanes[lanes.length - 1]) lanes.pop();

    const width = 1 + Math.max(column, ...[...top, ...bottom].flatMap((l) => [l.from, l.to]));
    return { column, top, bottom, width };
  });
}
