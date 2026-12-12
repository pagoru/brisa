import type { DockviewApi, IDockviewPanel } from "dockview-react";

/**
 * Dockview hides the layer of the tab that goes away at once, but shows the one that comes to the front only in the
 * next animation frame. For that one frame neither is drawn, and switching tabs flickers. A layer that has been laid
 * out before already has its box, so show it in the same task.
 */
export function showLayersAtOnce(dock: DockviewApi) {
  const seen = new WeakSet<IDockviewPanel>();
  const watch = (panel: IDockviewPanel) => {
    if (seen.has(panel)) return;
    seen.add(panel);
    panel.api.onDidVisibilityChange(({ isVisible }) => {
      if (!isVisible) return;
      const layer = panel.view.content.element.closest<HTMLElement>(".dv-render-overlay");
      // No box yet: showing it would cover the whole dock.
      if (layer && layer.style.width && layer.style.height) {
        layer.style.visibility = "";
        layer.style.pointerEvents = "";
      }
    });
  };
  dock.panels.forEach(watch);
  dock.onDidAddPanel(watch);
}
