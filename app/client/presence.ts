import type { DockviewApi } from "dockview";
import { presenceSet } from "./backend";
import { activeCard, baseName } from "./project";
import { setting } from "./settings/store";

/** Name of a small image in the Discord app, by the kind of card in front. */
const KINDS: Record<string, string> = { editor: "code", changes: "git", log: "git", history: "git", preview: "preview", devtools: "preview", terminal: "terminal", tasks: "terminal" };

/** Tells Discord which project and card are in front: the card's own name, so an editor shows its file name. */
export function reportPresence(dock: DockviewApi | undefined, root: string) {
  const card = dock && activeCard(dock);
  if (!setting("discord.enabled") || !card) return void presenceSet(null);
  presenceSet({
    project: setting("discord.hideProject") ? null : baseName(root),
    card: card.title || "Brisa",
    kind: KINDS[card.view.contentComponent ?? ""] ?? "",
  });
}
