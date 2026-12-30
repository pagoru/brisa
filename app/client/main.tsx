import "dockview-react/dist/styles/dockview.css";
import "@xterm/xterm/css/xterm.css";
import "./tokens.css";
import "./app.css";
import "./scrollbars.css";
import "./editor/registry.css";
import "./editor/completionPanel.css";
import "./glass.css";
import { listen } from "@tauri-apps/api/event";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { initialProject, previewWindowMode, quit } from "./backend";
import { PreviewWindow } from "./PreviewWindow";
import { shareServers } from "./preview/share";
import { loadSchemes } from "./schemes/store";
import { loadSettings } from "./settings/store";
import { loadShared } from "./sync/shared";
import { flushAll } from "./temp";
import { watchTyping } from "./typing";
import { loadSync } from "./sync/store";
import { watchUse } from "./inUse";
import { keepPace } from "./pace";
import { migrateViews } from "./views/store";
import { watchRoundedWindow } from "./roundedWindow";

// The web view's own menu offers Reload, which restarts the whole app. It stays only where it is
// about text: in fields and editors (cut, copy, paste) and over selected text.
window.addEventListener("contextmenu", (e) => {
  const target = e.target as HTMLElement;
  const text = target.isContentEditable || target.matches("input, textarea");
  const selection = getSelection();
  if (!text && !(selection && !selection.isCollapsed && selection.containsNode(target, true))) e.preventDefault();
});

// Middle-click must never paste the selection (Linux) or autoscroll. Handlers still see the click.
for (const type of ["mousedown", "mouseup", "auxclick"])
  window.addEventListener(type, (e) => (e as MouseEvent).button === 1 && e.preventDefault(), true);

watchRoundedWindow();

// Brisa is being stopped (app/core/src/quit.rs): the last words typed go to disk first.
void listen("quit-asked", () => void flushAll().catch(console.error).finally(quit));

// Background work reads this to stay out of the way of typing.
watchTyping();
// What moves on its own gives way to the mouse and the keyboard.
watchUse();
keepPace();

// Settings first, so nothing flashes in the default look. A failure there never blocks the app.
const settled = loadSettings().then(loadSchemes).then(migrateViews).catch(console.error)
  // On Linux the window shows from here on (app.css).
  .then(() => document.documentElement.classList.add("ready"));
Promise.all([initialProject(), previewWindowMode(), settled]).then(([folder, preview]) =>
  createRoot(document.getElementById("root")!).render(
    preview !== null && folder && folder !== "--temp"
      ? <PreviewWindow root={folder} url={preview} />
      : <App folder={folder === "--temp" ? null : folder} chooseTemp={folder === "--temp"} />,
  ),
);

// In the background: the network never delays startup.
// A preview window shows no projects, so it syncs nothing.
previewWindowMode().then((preview) => {
  if (preview !== null) return;
  shareServers();
  loadSync().catch(console.error);
  loadShared().catch(console.error);
});
