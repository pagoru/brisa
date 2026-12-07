/// <reference lib="dom" />
/**
 * WebStorm's double Shift: Shift tapped twice in a row, on its own.
 * Any other key, a click or the wheel in between cancels, so typing capitals never counts.
 */

/** Longest a tap holds Shift, and longest pause between the two, in milliseconds. */
const HOLD = 400;
const PAUSE = 400;

type Key = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; repeat: boolean; timeStamp: number };

export function doubleShift(fire: () => void) {
  /** When the Shift now held went down. */
  let down: number | undefined;
  /** When the first tap ended. */
  let tapped: number | undefined;
  const reset = () => void (down = tapped = undefined);
  return {
    reset,
    down(e: Key) {
      // A second Shift while one is held is not a tap either.
      if (e.key !== "Shift" || e.metaKey || e.ctrlKey || e.altKey || e.repeat || down !== undefined) return reset();
      if (tapped !== undefined && e.timeStamp - tapped > PAUSE) tapped = undefined;
      down = e.timeStamp;
    },
    up(e: Key) {
      if (e.key !== "Shift" || down === undefined || e.timeStamp - down > HOLD) return reset();
      down = undefined;
      if (tapped === undefined) tapped = e.timeStamp;
      else {
        tapped = undefined;
        fire();
      }
    },
  };
}

/** Listens to the whole window. Returns the way to stop. */
export function onDoubleShift(fire: () => void) {
  const shift = doubleShift(fire);
  const listeners: [string, (e: Event) => void][] = [
    ["keydown", (e) => shift.down(e as KeyboardEvent)],
    ["keyup", (e) => shift.up(e as KeyboardEvent)],
    ["mousedown", shift.reset],
    ["wheel", shift.reset],
    ["compositionstart", shift.reset],
    ["blur", (e) => e.target === window && shift.reset()],
  ];
  listeners.forEach(([name, run]) => window.addEventListener(name, run, true));
  return () => listeners.forEach(([name, run]) => window.removeEventListener(name, run, true));
}
