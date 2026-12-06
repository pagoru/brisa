import "dockview-react/dist/styles/dockview.css";
import "@xterm/xterm/css/xterm.css";
import "./tokens.css";
import "./app.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { initialProject } from "./backend";
import { loadSettings } from "./settings/store";
import { loadSync } from "./sync/store";

// Settings first, so nothing flashes in the default look. A failure there never blocks the app.
Promise.all([initialProject(), loadSettings().catch(console.error)]).then(([folder]) =>
  createRoot(document.getElementById("root")!).render(<App folder={folder} />),
);

// In the background: the network never delays startup.
loadSync().catch(console.error);
