import { isMod } from "../keys";
/** What the card's mouse and keyboard events are in the DevTools protocol. */

type Modifiers = { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };

export const modifiers = (e: Modifiers) => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

export const BUTTONS = ["left", "middle", "right"];

/** Editing shortcuts of macOS, which Chrome does not take from the key alone. */
const COMMANDS: Record<string, string> = { a: "selectAll", z: "undo", Z: "redo" };

type Key = Modifiers & { key: string; code: string; keyCode: number; repeat: boolean };

/** `altGraph` is a key typed with AltGr, which some systems report as Ctrl + Alt. */
export function keyEvent(type: "keyDown" | "keyUp", e: Key, altGraph = false) {
  const typed = type === "keyDown" && (altGraph || (!e.ctrlKey && !e.metaKey));
  const text = !typed ? undefined : e.key === "Enter" ? "\r" : [...e.key].length === 1 ? e.key : undefined;
  const command = type === "keyDown" && isMod(e) ? COMMANDS[e.key] : undefined;
  return {
    type: type === "keyDown" && !text ? "rawKeyDown" : type,
    key: e.key,
    code: e.code,
    windowsVirtualKeyCode: e.keyCode,
    modifiers: altGraph ? modifiers(e) & ~3 : modifiers(e),
    autoRepeat: e.repeat,
    text,
    commands: command ? [command] : undefined,
  };
}
