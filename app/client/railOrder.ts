/**
 * The order of the rail: card names, `background` for Background Tasks, "|" for a space, "-" for a line and
 * "~" for a flexible space, which takes the room that is left. Kept in the `rail.order` setting.
 */
export const SPACE = "|";
export const DIVIDER = "-";
export const FILL = "~";
export const TASKS = "background";
/** Its own place, unless it was moved: at the bottom, above the line of Background Tasks. */
export const CHAT = "chat";

const separators = [SPACE, DIVIDER, FILL];
export const isSeparator = (name: string) => separators.includes(name);

/** Unknown names and repeats go, except those of plugins, which may only be off. Cards the setting lacks (such as new ones) come last, above what a flexible space keeps at the bottom. Chat goes there too, right above Background Tasks. */
export function railOrder(text: string, all: string[]): string[] {
  const seen = new Set<string>();
  // The old Git button became Changes and Log.
  const order = text.replace(/(^|\s)git(?=\s|$)/, "$1changes log").split(/\s+/).filter((name) => {
    if (isSeparator(name)) return true;
    if ((name !== TASKS && !all.includes(name) && !name.startsWith("plugin:")) || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  // Older orders end where Background Tasks was fixed: at the bottom, below a line.
  if (!seen.has(TASKS)) order.push(FILL, DIVIDER, TASKS);
  const bottom = order.lastIndexOf(FILL);
  const tasks = order.indexOf(TASKS);
  if (all.includes(CHAT) && !seen.has(CHAT) && bottom >= 0 && tasks > bottom) {
    seen.add(CHAT);
    order.splice(order[tasks - 1] === DIVIDER ? tasks - 1 : tasks, 0, CHAT);
  }
  order.splice(bottom < 0 ? order.length : bottom, 0, ...all.filter((name) => !seen.has(name)));
  return order;
}

export const railText = (order: string[]) => order.join(" ");

/** The `rail.hidden` setting: names of buttons left out of the rail. They keep their place in the order. */
export const hiddenNames = (text: string) => new Set(text.split(/\s+/).filter(Boolean));

/** What the rail draws: the shown buttons and the separators, without lines and spaces that have nothing below them. */
export function railItems(order: string[], shown: (name: string) => boolean): string[] {
  const items = order.filter((name) => isSeparator(name) || shown(name));
  while (items.length > 0 && isSeparator(items[items.length - 1])) items.pop();
  return items;
}

/** Moves the entry at `from` so it sits before the entry that was at `to` (`order.length` is the end). */
export function moveEntry(order: string[], from: number, to: number): string[] {
  const next = [...order];
  const [entry] = next.splice(from, 1);
  next.splice(to > from ? to - 1 : to, 0, entry);
  return next;
}

export const addEntry = (order: string[], at: number, name: string) => [...order.slice(0, at), name, ...order.slice(at)];
export const removeEntry = (order: string[], at: number) => order.filter((_, i) => i !== at);
