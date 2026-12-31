/** Inline completion: asks a local Ollama model when the typing pauses, and shows the answer in gray. */
import { completionStatus } from "@codemirror/autocomplete";
import { Prec } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { cancelAi, completeAi } from "../backend";
import { startTask } from "../background";
import { editorActions } from "../editor/actions";
import { onSettings, setting } from "../settings/store";
import { begin, type Followed } from "./activity";
import { acceptGhost, dismissGhost, gap, ghostField, showGhost, worthShowing } from "./ghost";

/** How long the typing has to pause before the model is asked. */
const PAUSE = 350;

/** Said once, not at every pause, until it works again or a setting changes. */
let told = false;
onSettings(() => (told = false));
function tell(error: unknown) {
  if (told) return;
  told = true;
  startTask("AI completion", { key: "ai" }).fail(error);
}

let editors = 0;

const asking = (path: string) => ViewPlugin.fromClass(
  class {
    readonly key = `editor-${++editors}`;
    timer = 0;
    /** Only the latest request may show its answer. */
    turn = 0;
    waiting = false;
    /** The question asked last, for the AI card. */
    followed?: Followed;

    constructor(readonly view: EditorView) {}

    update(update: ViewUpdate) {
      if (update.startState.field(ghostField) && !update.state.field(ghostField)) {
        const done = (tr: (typeof update.transactions)[number]) => tr.isUserEvent("input.complete") && tr.effects.some((e) => e.is(showGhost));
        this.followed?.used(update.transactions.some(done));
      }
      if (!update.docChanged && !update.selectionSet) return;
      this.cancel();
      if (!setting("ai.completion.enabled")) return;
      const typed = update.docChanged && update.transactions.some((tr) => tr.isUserEvent("input") || tr.isUserEvent("delete"));
      // The answer on screen still holds for what was typed.
      if (typed && !update.state.field(ghostField)) this.timer = window.setTimeout(() => this.ask(), PAUSE);
    }

    async ask() {
      const { state } = this.view;
      const around = gap(state);
      if (!around || !this.view.hasFocus || completionStatus(state) === "active") return;
      const turn = ++this.turn;
      this.waiting = true;
      const followed = begin(path, setting("ai.completion.model"));
      try {
        const answer = await completeAi(this.key, setting("ai.completion.endpoint"), setting("ai.completion.model"), around.prefix, around.suffix, setting("ai.completion.length"));
        if (answer === null || turn !== this.turn) return followed.cancelled();
        told = false;
        const text = worthShowing(answer, { ...around, markdown: /\.(md|markdown|mdx)$/i.test(path) });
        followed.answered(text);
        this.followed = followed;
        if (text) this.view.dispatch({ effects: showGhost.of({ pos: state.selection.main.head, text }) });
      } catch (error) {
        if (turn !== this.turn) return followed.cancelled();
        followed.failed(error);
        tell(error);
      } finally {
        if (turn === this.turn) this.waiting = false;
      }
    }

    cancel() {
      clearTimeout(this.timer);
      this.turn++;
      if (!this.waiting) return;
      this.waiting = false;
      void cancelAi(this.key);
    }

    destroy() {
      this.cancel();
    }
  },
);

export const inlineCompletion = (path: string) => [
  ghostField,
  asking(path),
  editorActions.of({ InsertInlineCompletionAction: acceptGhost }),
  Prec.highest(keymap.of([{ key: "Escape", run: dismissGhost }])),
  EditorView.theme({ ".cm-ghost": { color: "var(--text-dim)", opacity: 0.75, whiteSpace: "pre" } }),
];
