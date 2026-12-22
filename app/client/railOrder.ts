/** The order of the rail's buttons: card names, "|" for a space and "-" for a divider. Kept in the `rail.order` setting. */
export const SPACE = "|";
export const DIVIDER = "-";

/** Unknown names and repeats go, cards the setting lacks (such as new ones) come at the end. */
export function railOrder(text: string, all: string[]): string[] {
  const seen = new Set<string>();
  // The old Git button became Changes and Log.
  const order = text.replace(/(^|\s)git(?=\s|$)/, "$1changes log").split(/\s+/).filter((name) => {
    if (name === SPACE || name === DIVIDER) return true;
    if (!all.includes(name) || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  return [...order, ...all.filter((name) => !seen.has(name))];
}

/** The `rail.hidden` setting: names of buttons left out of the rail. They keep their place in the order. */
export const hiddenNames = (text: string) => new Set(text.split(/\s+/).filter(Boolean));

export const railText = (order: string[]) => order.join(" ");

/** Moves the entry at `from` so it sits before the entry that was at `to` (`order.length` is the end). */
export function moveEntry(order: string[], from: number, to: number): string[] {
  const next = [...order];
  const [entry] = next.splice(from, 1);
  next.splice(to > from ? to - 1 : to, 0, entry);
  return next;
}

export const addSpace = (order: string[], at: number) => [...order.slice(0, at), SPACE, ...order.slice(at)];
export const addDivider = (order: string[], at: number) => [...order.slice(0, at), DIVIDER, ...order.slice(at)];
export const removeEntry = (order: string[], at: number) => order.filter((_, i) => i !== at);
