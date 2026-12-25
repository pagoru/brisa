/**
 * Mouse moves and scrolling, one at a time. A busy page answers each slowly: sent as they come, they would line up and
 * the page would trail behind the pointer. The next one waits for the answer, and newer ones are merged into it.
 */
type Event = { type: string; x: number; y: number; deltaX?: number; deltaY?: number; [more: string]: unknown };

/** An answer can be missing, such as while the page shows a dialog. */
const GIVE_UP_MS = 500;

export function pointer(send: (event: Event) => Promise<unknown>) {
  const waiting: Event[] = [];
  /** The event whose answer is waited for. */
  let turn: object | undefined;

  const next = () => {
    const event = waiting.shift();
    turn = undefined;
    if (!event) return;
    const mine = turn = {};
    const done = () => {
      clearTimeout(timer);
      if (turn === mine) next();
    };
    const timer = setTimeout(done, GIVE_UP_MS);
    send(event).then(done, done);
  };

  return {
    /** A move or a turn of the wheel. */
    follow(event: Event) {
      const last = waiting.at(-1);
      if (last?.type !== event.type) waiting.push(event);
      else {
        waiting[waiting.length - 1] = event.type === "mouseWheel"
          ? { ...event, deltaX: (last.deltaX ?? 0) + (event.deltaX ?? 0), deltaY: (last.deltaY ?? 0) + (event.deltaY ?? 0) }
          : event;
      }
      if (!turn) next();
    },
    /** A button: right away, after the moves that came before it. */
    press(event: Event) {
      for (const it of waiting.splice(0)) void send(it).catch(() => {});
      void send(event).catch(() => {});
    },
  };
}
