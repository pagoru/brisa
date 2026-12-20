/** The rows that are chosen after a click on one. */
export function rowsTo(ids: string[], chosen: ReadonlySet<string>, anchor: string | undefined, one: string, how: { range: boolean; add: boolean }): Set<string> {
  const next = new Set(how.add ? chosen : []);
  const from = ids.indexOf(anchor ?? one);
  if (how.range && from >= 0) {
    const to = ids.indexOf(one);
    for (const id of ids.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(id);
  } else if (!next.delete(one) || !how.add) next.add(one);
  return next;
}
