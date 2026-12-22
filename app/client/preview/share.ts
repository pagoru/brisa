/** Shares the servers this window's terminals run with the projects' preview windows, while the preview and `preview.ownWindow` are on. */
import { sharePreviewServers } from "../backend";
import { onSettings, setting } from "../settings/store";
import { allServers, onAnnounced } from "./servers";

/** A server's start prints several addresses: they are shared together. */
const TOGETHER = 200;

export function shareServers() {
  /** What each project's preview window was last told. */
  const told = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const share = () => {
    timer = undefined;
    if (!setting("preview.enabled") || !setting("preview.ownWindow")) return;
    for (const [root, servers] of allServers()) {
      const text = JSON.stringify(servers);
      if (told.get(root) === text) continue;
      told.set(root, text);
      sharePreviewServers(root, servers).catch((e) => {
        told.delete(root);
        console.error(e);
      });
    }
  };
  const soon = () => {
    timer ??= setTimeout(share, TOGETHER);
  };
  onAnnounced(soon);
  onSettings(soon);
}
