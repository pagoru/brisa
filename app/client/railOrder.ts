/** The order of the rail's buttons: card names, and "|" for a space. Kept in the `rail.order` setting. */
export const SPACE = "|";

/** Unknown names and repeats go, cards the setting lacks (such as new ones) come at the end. */
export function railOrder(text: string, all: string[]): string[] {
  const seen = new Set<string>();
  const order = text.split(/\s+/).filter((name) => {
    if (name === SPACE) return true;
    if (!all.includes(name) || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  return [...order, ...all.filter((name) => !seen.has(name))];
}

export const railText = (order: string[]) => order.join(" ");

/** Moves the entry at `from` so it sits before the entry that was at `to` (`order.length` is the end). */
export function moveEntry(order: string[], from: number, to: number): string[] {
  const next = [...order];
  const [entry] = next.splice(from, 1);
  next.splice(to > from ? to - 1 : to, 0, entry);
  return next;
}

export const addSpace = (order: string[], at: number) => [...order.slice(0, at), SPACE, ...order.slice(at)];
export const removeEntry = (order: string[], at: number) => order.filter((_, i) => i !== at);
