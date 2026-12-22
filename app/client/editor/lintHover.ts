/** Error and warning tooltips open below the text (CodeMirror's own opens above); the editor flips them near the bottom. */
import { forEachDiagnostic, type Diagnostic } from "@codemirror/lint";
import { closeHoverTooltips, hoverTooltip, type EditorView } from "@codemirror/view";

/** Hand to `linter(..., { tooltipFilter })` so the built-in tooltip, which can only open above, stays quiet. */
export const quietLintTooltip = () => null as never;

const el = (tag: string, className: string) => Object.assign(document.createElement(tag), { className });

function copyButton(message: string) {
  const button = el("button", "cm-diag-copy") as HTMLButtonElement;
  button.type = "button";
  button.textContent = "Copy";
  button.addEventListener("click", () => navigator.clipboard.writeText(message).then(() => (button.textContent = "Copied"), () => {}));
  return button;
}

function card(view: EditorView, found: { d: Diagnostic; from: number; to: number }[]) {
  const list = el("ul", "cm-tooltip-lint");
  for (const { d, from, to } of found) {
    const item = list.appendChild(el("li", `cm-diagnostic cm-diagnostic-${d.severity}`));
    const text = item.appendChild(el("span", "cm-diagnosticText"));
    if (d.renderMessage) text.append(d.renderMessage(view));
    else text.textContent = d.message;
    item.append(copyButton(d.message));
    for (const action of d.actions ?? []) {
      const button = item.appendChild(el("button", "cm-diagnosticAction"));
      (button as HTMLButtonElement).type = "button";
      button.textContent = action.name;
      button.addEventListener("mousedown", (e) => {
        e.preventDefault();
        action.apply(view, from, to);
        view.dispatch({ effects: closeHoverTooltips });
      });
    }
  }
  return list;
}

/** The diagnostics that cover a position, and the span they cover. */
export function lintAt(view: EditorView, pos: number, side: number) {
  const found: { d: Diagnostic; from: number; to: number }[] = [];
  forEachDiagnostic(view.state, (d, from, to) => {
    if (from <= pos && to >= pos && (from !== to || (side < 0 ? pos > from : pos < to)) && !(from === to && pos !== from)) found.push({ d, from, to });
  });
  if (!found.length) return null;
  return { found, from: Math.min(...found.map((f) => f.from)), to: Math.max(...found.map((f) => f.to)) };
}

export const lintCard = card;

/** For editors without a type hover of their own. */
export const lintHover = hoverTooltip((view, pos, side) => {
  const hit = lintAt(view, pos, side);
  return hit && { pos: hit.from, end: hit.to, above: false, create: (v) => ({ dom: card(v, hit.found) }) };
});
