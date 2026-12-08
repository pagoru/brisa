/** The right-click menu of a terminal. */
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { Terminal } from "@xterm/xterm";
import type { MenuItem } from "../git/popups";

const mac = navigator.platform.startsWith("Mac");

export function terminalMenu(term: Terminal): MenuItem[] {
  const selection = term.getSelection();
  const act = (run: () => unknown) => () => {
    term.focus();
    run();
  };
  return [
    {
      label: "Copy",
      hint: mac ? "⌘C" : undefined,
      disabled: !selection,
      run: act(() => writeText(selection).catch(console.error)),
    },
    {
      label: "Paste",
      hint: mac ? "⌘V" : undefined,
      // `paste` brackets the text when the program asks for it, so a shell does not run it line by line.
      // Reading fails when the clipboard holds no text: then there is nothing to paste.
      run: act(() => readText().then((text) => term.paste(text), () => {})),
    },
    "separator",
    { label: "Select All", run: act(() => term.selectAll()) },
    {
      label: "Clear",
      run: act(() => {
        term.clearSelection();
        term.clear();
      }),
    },
  ];
}
