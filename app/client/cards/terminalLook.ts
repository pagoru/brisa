/** What every terminal has: its look, from the settings and the color scheme, its links and its menu. */
import type { ITheme, Terminal } from "@xterm/xterm";
import type { MenuAt } from "../git/popups";
import { linksIn } from "../preview/servers";
import { fontStack } from "../settings/apply";
import { setting } from "../settings/store";
import { terminalMenu } from "./terminalMenu";

function theme(): ITheme {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(`--${name}`).trim();
  const colors = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
  const bright = (c: string) => "bright" + c[0].toUpperCase() + c.slice(1);
  return {
    background: token("island"),
    foreground: token("editor-text"),
    cursor: token("caret"),
    selectionBackground: token("selection"),
    ...Object.fromEntries(colors.map((c) => [c, token(`ansi-${c}`)])),
    ...Object.fromEntries(colors.map((c) => [bright(c), token(`ansi-bright-${c}`)])),
  };
}

/** xterm draws on its own, so it needs the font names and not a CSS variable. */
export function preferences() {
  const css = getComputedStyle(document.documentElement);
  const fallback = css.getPropertyValue("--font-code-default").trim();
  return {
    fontFamily: fontStack(setting("terminal.fontFamily")).replace("var(--font-code-default)", fallback),
    fontSize: setting("terminal.fontSize"),
    lineHeight: setting("terminal.lineHeight"),
    cursorStyle: setting("terminal.cursorStyle"),
    cursorBlink: setting("terminal.cursorBlink"),
    scrollback: setting("terminal.scrollback"),
    theme: theme(),
  };
}

/** Local addresses are links, with a click or ⌘/Ctrl + click, into the Web Preview card. */
export const linkServers = (term: Terminal, openPreview: (url: string) => void) =>
  term.registerLinkProvider({
    provideLinks(y, done) {
      const line = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? "";
      done(linksIn(line).map(({ start, text, url }) => ({
        text,
        range: { start: { x: start + 1, y }, end: { x: start + text.length, y } },
        activate: () => openPreview(url),
      })));
    },
  });

/**
 * Right-click menu. Taken before xterm and the web view see it. A program that uses the mouse keeps the right
 * button, unless Shift is held or text is selected.
 */
export function followMenu(element: HTMLElement, term: Terminal, show: (menu: MenuAt) => void) {
  const open = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (term.modes.mouseTrackingMode !== "none" && !e.shiftKey && !term.hasSelection()) return;
    show({ x: e.clientX, y: e.clientY, items: terminalMenu(term) });
  };
  element.addEventListener("contextmenu", open, true);
  return () => element.removeEventListener("contextmenu", open, true);
}
