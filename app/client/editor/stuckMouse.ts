import { ViewPlugin, type EditorView } from "@codemirror/view";

/**
 * A press that starts in the editor is a drag selection until the mouse is released. If the release never
 * reaches the page (it happened over a card that takes the mouse, such as the web preview), the editor keeps
 * extending the selection and scrolling when the pointer comes back. Any press somewhere else, or the window
 * losing focus, means the earlier press is over: the release is sent to the editor at the last known position.
 */
export const stuckMouse = ViewPlugin.define((view: EditorView) => {
  let down = false;
  let last = { x: 0, y: 0 };
  const press = () => (down = true);
  const track = (e: MouseEvent) => (last = { x: e.clientX, y: e.clientY });
  const release = () => {
    if (!down) return;
    down = false;
    (view.root as unknown as EventTarget).dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: last.x, clientY: last.y, button: 0, buttons: 0 }));
  };
  const ended = () => (down = false);
  const elsewhere = (e: Event) => {
    if (!view.dom.contains(e.target as Node)) release();
  };
  view.dom.addEventListener("mousedown", press);
  window.addEventListener("mousemove", track, true);
  window.addEventListener("mouseup", ended, true);
  window.addEventListener("pointerdown", elsewhere, true);
  window.addEventListener("blur", release);
  return {
    destroy() {
      view.dom.removeEventListener("mousedown", press);
      window.removeEventListener("mousemove", track, true);
      window.removeEventListener("mouseup", ended, true);
      window.removeEventListener("pointerdown", elsewhere, true);
      window.removeEventListener("blur", release);
    },
  };
});
