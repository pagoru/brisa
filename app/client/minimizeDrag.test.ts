import { edgeGrab } from "./minimizeDrag";

Deno.test("a press on an edge starts nothing of the browser, and one elsewhere is left alone", () => {
  const pressed = (on: string) => {
    let kept = false;
    const target = { closest: (selector: string) => (selector === on ? {} : null) } as unknown as EventTarget;
    edgeGrab({ target, preventDefault: () => (kept = true) });
    return kept;
  };
  if (!pressed(".dv-sash")) throw new Error("The browser would select text, and later drag it");
  if (pressed(".cm-editor")) throw new Error("The editor could not be clicked");
});
