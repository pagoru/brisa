/** Settings > Preview: forget the cookies and storage the preview browser kept. */
import { invoke } from "@tauri-apps/api/core";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { storageDebug } from "../preview/cdp";

type Debug = {
  profile: string;
  store: string;
  storeAge: number | null;
  storeExists: boolean;
  sites: [string, number][];
  browser: string | null;
  log: string[];
};

const ago = (seconds: number | null) => (seconds === null ? "never" : seconds < 90 ? `${seconds}s ago` : seconds < 5400 ? `${Math.round(seconds / 60)} min ago` : `${Math.round(seconds / 3600)} h ago`);

/** Where the preview's storage lives and what happened at the last start and quit. */
function StorageDebug() {
  const [lines, setLines] = useState<string[]>([]);
  const refresh = async () => {
    try {
      const info = await invoke<Debug>("preview_debug");
      const out = [
        `Browser: ${info.browser ?? "not running"}`,
        `Profile: ${info.profile}`,
        `Copy: ${info.store} (${info.storeExists ? `saved ${ago(info.storeAge)}` : "not written yet"})`,
        `Saved sites: ${info.sites.length ? info.sites.map(([key, count]) => `${key} (${count})`).join(", ") : "none"}`,
      ];
      if (info.browser) out.push(...(await storageDebug()));
      out.push("Log:", ...info.log.map((line) => line.replace(/^(\d+) /, (_, t) => `${new Date(Number(t) * 1000).toLocaleTimeString()} `)));
      setLines(out);
    } catch (error) {
      setLines([`Storage debug failed: ${String(error)}`]);
    }
  };
  useEffect(() => void refresh(), []);
  return (
    <div className="option">
      <div className="about">
        <div className="title">Storage debug</div>
        <pre style={{ whiteSpace: "pre-wrap", userSelect: "text", fontSize: "calc(11px * var(--ui-scale))", margin: "6px 0 0" }}>{lines.join("\n")}</pre>
      </div>
      <button className="action" onClick={() => void refresh()}>Refresh</button>
    </div>
  );
}

export function PreviewDataPanel() {
  const clear = async () => {
    const sure = await ask("Delete cookies, local storage and other site data of every previewed page? Open previews reload.", {
      title: "Clear preview data",
      okLabel: "Clear",
    });
    if (!sure) return;
    await invoke("chrome_clear").then(
      () => message("Preview data cleared.", { title: "Preview" }),
      (e) => message(String(e), { title: "Preview", kind: "error" }),
    );
  };
  return (
    <div className="group">
      <div className="option">
        <div className="about">
          <div className="title">Site data</div>
          <p>Cookies and local storage are kept between runs, per site (host and port). A dev server that comes back on another port gets its project's last copy for that host.</p>
        </div>
        <button className="action" onClick={() => void clear()}>Clear preview data</button>
      </div>
      <StorageDebug />
    </div>
  );
}
