import type { DockviewApi } from "dockview-react";
import { presenceSet } from "./backend";
import { activeCard, baseName } from "./project";
import { setting } from "./settings/store";

/** Tells Discord which project and card are in front: the card's own name, so an editor shows its file name. */
export function reportPresence(dock: DockviewApi | undefined, root: string) {
  const card = dock && activeCard(dock);
  if (!setting("discord.enabled") || !card) return void presenceSet(null);
  presenceSet({
    project: setting("discord.hideProject") ? null : baseName(root),
    card: card.title || "Brisa",
  });
}
