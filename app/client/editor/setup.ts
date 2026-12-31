import { isZip } from "../archive/zip";
import { indentUnit } from "@codemirror/language";
import { Compartment, EditorState, Transaction, type Extension } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, tooltips } from "@codemirror/view";
import { historyField, indentWithTab } from "@codemirror/commands";
import { MergeView } from "@codemirror/merge";
import { basicSetup } from "codemirror";
import { pair, pairing } from "./pair";
import { pairQuotes } from "./pairQuotes";
import { backticks } from "./backticks";
import { selfCloseTags } from "./selfClose";
import { attrValues } from "./attrEquals";
import { isJsonFile, jsonKeys } from "./jsonKeys";
import { lineEndings } from "./lineEndings";
import { blockComments } from "./blockComments";
import { changeMarkers } from "./changes";
import { colorHighlight } from "./colors";
import { extractVariable } from "./extract/command";
import { findInFile } from "./find";
import { gotoLineCard } from "./gotoLine";
import { isOn } from "../plugins/store";
import { onRegistry } from "../plugins/host/registry";
import { envValues, isEnvFile } from "./envValues";
import { httpEditor, type RequestActions } from "../http/editor";
import { isHttpFile } from "../http/parse";
import { classLinks } from "./classLinks";
import { tailwindCss } from "./tailwindCss";
import { followLinks } from "./follow";
import { languageFor } from "./language";
import { oldParts, pluginParts } from "../plugins/host/editor";
import { languageParts } from "../plugins/host/providers";
import { nameColors } from "./roles";
import { baseActions } from "./keymap";
import { actionKeymap, editorActions } from "./actions";
import { activeBindings } from "../keymap";
import { MAC } from "../keys";
import { indentGuides } from "./guides";
import { widthLine } from "./widthLine";
import { reindentPaste } from "./paste";
import { commentActions } from "./comments";
import { localLinks } from "./links";
import { tagMarks, tagsInStrings } from "./tagMarks";
import { tagInfo } from "./tagInfo";
import { componentInfo, deprecatedStrike, isTypeScript, typeScript, type Location, type SymbolPopup } from "./typescript";
import { darcula } from "./theme";
import { isLibraryFile, jsdocBlocks, type JsdocMode } from "./jsdoc";
import { problemMarks } from "./problemMarks";
import { yamlColors } from "./yamlColors";
import { htmlStrings } from "./html";
import { hostOf } from "./hostStrings";
import { sqlStrings } from "./sql";
import { zoomGestures } from "./zoom";
import { guardHovers } from "./hoverGuard";
import { stuckMouse } from "./stuckMouse";
import { isSettingsFile, settingsLint } from "../settings/lint";
import { isJson, jsonLint } from "./jsonProblems";
import { onSettings, setting } from "../settings/store";
import { languageServer } from "../lsp/editor";
import { serverFor } from "../lsp/servers";
import { inlineCompletion } from "../ai/inline";

/**
 * Popups are drawn outside their card. Dockview transforms and clips the card's layer, where a popup
 * gets narrower the further right it is, so it crept toward the cursor a few pixels at a time.
 */
const popups = document.body.appendChild(Object.assign(document.createElement("div"), { className: "editor-popups" }));

type Options = {
  root: string;
  path: string;
  content: string;
  cursor?: number;
  onSave: () => void;
  onFormat: () => void;
  onChange: () => void;
  onBlur: () => void;
  onCursor: (line: number, column: number, offset: number, selected: number) => void;
  onNavigate: (location: Location) => void;
  onLink: (url: string) => void;
  onEnvironment: (env: string) => void;
  onSymbol: (popup?: SymbolPopup) => void;
  /** For `.http` files. */
  requests: RequestActions;
  /** The text this one is compared with: shown side by side, the editor being the right-hand side. */
  original?: string;
  /** The editor of the same file that this one is the second pane of. It keeps the undo history. */
  owner?: EditorView;
};

/** Only the part that differs, so the caret and the scroll position stay where they are. */
function difference(view: EditorView, content: string) {
  const before = view.state.doc.toString();
  const after = view.state.toText(content).toString();
  const shortest = Math.min(before.length, after.length);
  let from = 0;
  while (from < shortest && before[from] === after[from]) from++;
  let end = 0;
  while (end < shortest - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from, to: before.length - end, insert: view.state.toText(after.slice(from, after.length - end).replace(/\n/g, view.state.lineBreak)) };
}

/** Undo history per file, kept when the card is rebuilt (moved, restored, shown again). */
const histories = new Map<string, { doc: string; history: unknown }>();

/** Whether the Render JSDoc setting asks for formatted docs in this file. */
const renderJsdoc = (path: string) => {
  const mode = setting("editor.renderJsdoc") as JsdocMode;
  return mode === "all" || (mode === "libraries" && isLibraryFile(path));
};

export function createEditor(parent: HTMLElement, options: Options) {
  // No type service runs inside a zip.
  const typed = isTypeScript(options.path) && !isZip(options.root) && isOn("typescript");
  const language = new Compartment();
  // The file's own line endings, swapped when another program changes them.
  const endings = new Compartment();
  const found = /^(\t| {2,8})\S/m.exec(options.content)?.[1];

  const preferences = new Compartment();
  const preferred = () => {
    const size = setting("editor.tabSize");
    const own = setting("editor.detectIndentation") ? found : undefined;
    return [
      indentUnit.of(own ?? (setting("editor.insertSpaces") ? " ".repeat(size) : "\t")),
      EditorState.tabSize.of(size),
      setting("editor.wordWrap") ? EditorView.lineWrapping : [],
      setting("editor.indentGuides") ? indentGuides : [],
      setting("editor.widthLine") ? widthLine(options) : [],
      typed && setting("editor.strikeDeprecated") ? deprecatedStrike(options) : [],
      isTypeScript(options.path) && renderJsdoc(options.path) ? jsdocBlocks() : [],
      setting("editor.colorHighlight") ? colorHighlight(options.path, setting("editor.colorPicker")) : [],
      setting("editor.sqlInStrings") ? sqlStrings(options.path) : [],
      setting("editor.htmlInStrings") ? htmlStrings(options.path) : [],
      EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
    ];
  };
  // Its own compartment: it has to stay ahead of basicSetup.
  const quotes = new Compartment();
  // The keymap chosen in Settings, swapped when it changes.
  const keys = new Compartment();
  const preferredQuotes = () => (isTypeScript(options.path) && setting("editor.autoBackticks") ? backticks : []);

  const merging = options.original !== undefined;
  const server = serverFor(options.path);
  const changes = changeMarkers();
  const selection = { anchor: Math.min(options.cursor ?? 0, options.content.replace(/\r\n/g, "\n").length) };
  const config = {
      extensions: [
        editorActions.of({
          SaveAll: () => (options.onSave(), true),
          ReformatCode: { run: () => (options.onFormat(), true), preventDefault: true },
        }),
        merging ? [] : pairing,
        baseActions,
        commentActions,
        extractVariable(options.path, options.onSymbol),
        keys.of(actionKeymap(activeBindings(), MAC)),
        keymap.of([indentWithTab]),
        // Before basicSetup, so it sees `{` ahead of the bracket closer.
        quotes.of(preferredQuotes()),
        isJsonFile(options.path) ? jsonKeys : [],
        blockComments(options.path),
        pairQuotes,
        selfCloseTags,
        attrValues,
        basicSetup,
        // After the line numbers, next to the text. A side by side diff already shows the changes.
        merging ? [] : changes.extension,
        findInFile,
        gotoLineCard,
        reindentPaste(() => setting("editor.reindentPaste")),
        darcula(options.path),
        nameColors(options.path),
          tailwindCss(options.path),
        /\.ya?ml$/i.test(options.path) ? yamlColors : [],
        // Secrets are not for a model to read.
        isEnvFile(options.path) ? envValues : merging ? [] : inlineCompletion(options.path),
        zoomGestures,
        stuckMouse,
        // The position badge sits over the bottom right corner: keep the caret clear of it.
        EditorView.scrollMargins.of(() => ({ right: 110, bottom: 36 })),
        localLinks(options.onLink),
        followLinks(options),
        isOn("css-classes") ? classLinks(options) : [],
        /\.(html?|[jt]sx|vue|svelte|xml|svg)$/i.test(options.path) ? [tagMarks, tagInfo(typed ? componentInfo(options) : undefined)] : [],
        // Files with no tags but those in strings.
        /\.[jt]sx$/i.test(options.path) || !hostOf(options.path) ? [] : [tagsInStrings.of(true), tagMarks, tagInfo()],
        tooltips({ parent: popups }),
        typed ? [typeScript(options), problemMarks] : [],
        server ? [languageServer(server, options), problemMarks] : [],
        // Settings files have their own linter.
        isJson(options.path) && !isSettingsFile(options.path) ? [jsonLint(options.root, options.path), problemMarks] : [],
        language.of([]),
        isHttpFile(options.path) && isOn("http") ? httpEditor(options.requests) : [],
        preferences.of(preferred()),
        settingsLint(options.path),
        endings.of(lineEndings(options.content)),
        isZip(options.root) ? [] : pluginParts(options.root, options.path),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !update.transactions.some((t) => t.annotation(Transaction.remote))) {
            options.onChange();
          }
          if (update.focusChanged && !update.view.hasFocus) options.onBlur();
          if (update.selectionSet || update.docChanged || (update.focusChanged && update.view.hasFocus)) {
            const { head, from, to } = update.state.selection.main;
            const line = update.state.doc.lineAt(head);
            options.onCursor(line.number, head - line.from + 1, head, to - from);
          }
        }),
      ],
  };
  // Same text as when the last card closed: bring its undo history back.
  const kept = histories.get(options.path);
  const state =
    kept && !merging && !options.owner && kept.doc === options.content
      ? EditorState.fromJSON({ doc: options.content, selection: { main: 0, ranges: [{ anchor: selection.anchor, head: selection.anchor }] }, history: kept.history }, config, { history: historyField })
      : EditorState.create({ doc: options.content, selection, ...config });
  // The left side only reads, but looks like the editor: same grammar, colors and font.
  const side = new Compartment();
  const sideSettings = () => [
    EditorState.tabSize.of(setting("editor.tabSize")),
    setting("editor.wordWrap") ? EditorView.lineWrapping : [],
    setting("editor.widthLine") ? widthLine(options) : [],
    setting("editor.sqlInStrings") ? sqlStrings(options.path) : [],
    setting("editor.htmlInStrings") ? htmlStrings(options.path) : [],
    EditorView.darkTheme.of(setting("appearance.theme") !== "light"),
  ];
  const merge = merging
    ? new MergeView({
      parent,
      a: {
        doc: options.original,
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          lineNumbers(),
          darcula(options.path),
          nameColors(options.path),
          tailwindCss(options.path),
          /\.ya?ml$/i.test(options.path) ? yamlColors : [],
          language.of([]),
          side.of(sideSettings()),
          isZip(options.root) ? [] : oldParts(options.root, options.path),
          lineEndings(options.content),
        ],
      },
      b: { doc: options.content, selection, extensions: config.extensions },
      highlightChanges: false,
      gutter: true,
      collapseUnchanged: { margin: 3, minSize: 6 },
    })
    : undefined;
  const view = merge ? merge.b : new EditorView({ parent, state });
  const part = options.owner && pair(options.owner, view);
  const unguard = guardHovers(view);
  view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
  // A hidden card (display: none) loses its scroll offset, and the scroll event that reports the reset must not
  // overwrite the offset kept here. So nothing is recorded from the moment the card is seen at zero size until
  // it has been put back.
  let scrolled = { top: 0, left: 0 };
  let hidden = false;
  const restoreScroll = () => {
    const el = view.scrollDOM;
    if (el.clientHeight === 0) return;
    hidden = false;
    if (el.scrollTop !== scrolled.top) el.scrollTop = scrolled.top;
    if (el.scrollLeft !== scrolled.left) el.scrollLeft = scrolled.left;
  };
  const remember = () => {
    if (!hidden && view.scrollDOM.clientHeight > 0) scrolled = { top: view.scrollDOM.scrollTop, left: view.scrollDOM.scrollLeft };
  };
  view.scrollDOM.addEventListener("scroll", remember, { passive: true });
  const resized = new ResizeObserver(() => (view.scrollDOM.clientHeight === 0 ? (hidden = true) : hidden && restoreScroll()));
  resized.observe(view.scrollDOM);
  const unfollow = onSettings(() => {
    view.dispatch({ effects: [preferences.reconfigure(preferred()), quotes.reconfigure(preferredQuotes()), keys.reconfigure(actionKeymap(activeBindings(), MAC))] });
    merge?.a.dispatch({ effects: side.reconfigure(sideSettings()) });
    // Font and line height changes move every line.
    view.requestMeasure();
  });

  const colored = (support: Extension) => {
    view.dispatch({ effects: language.reconfigure(support) });
    merge?.a.dispatch({ effects: language.reconfigure(support) });
  };
  // A plugin can come, or go, with the language of an open file.
  let added = languageParts(options.path);
  if (added) colored(added);
  else languageFor(options.path.split("/").pop()!)?.then((support) => !added && colored(support));
  const unlisten = onRegistry(() => {
    const now = languageParts(options.path);
    if (!now === !added) return;
    added = now;
    if (now) colored(now);
    else (languageFor(options.path.split("/").pop()!) ?? Promise.resolve([])).then((support) => !added && !gone && colored(support));
  });
  let gone = false;

  const setEndings = (content: string) => view.dispatch({ effects: endings.reconfigure(lineEndings(content)) });

  return {
    view,
    /** Takes the line endings of `content`, the text that the other pane of a split view got from disk. */
    setEndings,
    text: () => view.state.sliceDoc(),
    /** The selected part, as offsets in `text()`, where a line break may be two characters. */
    selection: () => {
      const { from, to, empty } = view.state.selection.main;
      if (empty) return undefined;
      const start = view.state.sliceDoc(0, from).length;
      return { from: start, to: start + view.state.sliceDoc(from, to).length };
    },
    /** How this file is indented, for formatters that ask. */
    indent: () => {
      const unit = view.state.facet(indentUnit);
      return { tabSize: unit === "\t" ? view.state.tabSize : unit.length, insertSpaces: unit !== "\t" };
    },
    /** The file as git HEAD has it (null: unknown), for the change markers. */
    setBase: (text: string | null) => changes.setBase(view, text),
    focus: () => view.focus(),
    /** Put the scroll position back after the card was hidden and shown again. */
    restoreScroll,
    /** Move the caret to a 1-based line and 0-based column, selecting `length` characters from there. */
    goTo: (line: number, column: number, length = 0) => {
      const at = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
      const anchor = Math.min(at.from + column, at.to);
      const head = Math.min(anchor + length, at.to);
      // Seen again: the jump sets the scroll position, not what was kept.
      if (view.scrollDOM.clientHeight > 0) hidden = false;
      view.dispatch({ selection: { anchor, head }, effects: EditorView.scrollIntoView(anchor, { y: "center" }) });
      view.focus();
    },
    /** Replace the text as the user's own edit, so it can be undone and counts as unsaved. */
    edit: (content: string, keepSelection = false) => {
      const changes = view.state.changes(difference(view, content));
      const { anchor, head, from } = view.state.selection.main;
      // Outward at both ends: what replaced the selected text stays selected.
      const map = (at: number) => changes.mapPos(at, at === from ? -1 : 1);
      view.dispatch({ changes, selection: keepSelection ? { anchor: map(anchor), head: map(head) } : undefined });
    },
    /** Content changed on disk: swap it in without marking the file as edited. */
    replace: (content: string) => {
      setEndings(content);
      // Not a step of its own, so Undo still walks back through the user's edits.
      view.dispatch({ changes: difference(view, content), annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)] });
    },
    destroy: () => {
      view.scrollDOM.removeEventListener("scroll", remember);
      resized.disconnect();
      unfollow();
      unlisten();
      gone = true;
      // Closing must never throw: an error here unmounts the whole UI (black screen).
      part?.();
      // A diff and a second pane leave no history: the file's own editor has it.
      if (!merge && !options.owner) {
        try {
          const saved = view.state.toJSON({ history: historyField });
          histories.set(options.path, { doc: view.state.sliceDoc(), history: saved.history });
        } catch (e) {
          console.error(e);
          histories.delete(options.path);
        }
      }
      unguard();
      try {
        if (merge) merge.destroy();
        else view.destroy();
      } catch (e) {
        console.error(e);
      }
    },
  };
}
