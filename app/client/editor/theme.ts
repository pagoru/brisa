import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tagHighlighter } from "@lezer/highlight";
import { selectedTextMarks } from "./selectedText";
import { classOf, languageOf, syntaxSpecs } from "./syntax";

const ui = EditorView.theme(
  {
    "&": { height: "100%", color: "var(--editor-text)", backgroundColor: "var(--island)", fontSize: "var(--editor-font-size)" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: "var(--font-code)",
      lineHeight: "var(--editor-line-height)",
      fontVariantLigatures: "var(--editor-ligatures)",
    },
    ".cm-content": { caretColor: "var(--caret)" },
    ".cm-cursor": { borderLeftColor: "var(--caret)", borderLeftWidth: "2px" },
    ".cm-gutters": { backgroundColor: "var(--island)", color: "var(--editor-gutter)", border: "none" },
    ".cm-activeLine": { backgroundColor: "var(--active-line)" },
    ".cm-activeLineGutter": { backgroundColor: "var(--editor-line)" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "var(--selection)",
    },
    ".cm-selectionMatch, .cm-searchMatch": { backgroundColor: "var(--match)" },
    ".cm-panels": { backgroundColor: "var(--raised)", color: "var(--text)", border: "none" },
    ".cm-tooltip": { backgroundColor: "var(--raised)", border: "1px solid var(--border)", borderRadius: "var(--radius)" },
    ".cm-type-info": {
      maxWidth: "640px",
      maxHeight: "360px",
      overflow: "auto",
      padding: "6px 10px",
      userSelect: "text",
      WebkitUserSelect: "text",
    },
    ".cm-type-info code, .cm-type-info pre": { fontFamily: "var(--font-code)", fontSize: "12px" },
    ".cm-type-info .signature": { display: "block", whiteSpace: "pre-wrap" },
    ".cm-type-info .docs": { borderTop: "1px solid var(--hover)", marginTop: "6px", fontFamily: "var(--font-ui)" },
    ".cm-type-info p": { margin: "6px 0 0", whiteSpace: "pre-wrap" },
    ".cm-type-info pre": { margin: "6px 0 0", whiteSpace: "pre-wrap" },
    ".cm-type-info p.heading": { fontWeight: "bold" },
    ".cm-type-info .tag": { marginTop: "6px" },
    ".cm-type-info .tag b": { color: "var(--syn-doc)" },
    ".cm-type-info .hl-keyword": { color: "var(--syn-keyword)" },
    ".cm-type-info .hl-string": { color: "var(--syn-string)" },
    ".cm-type-info .hl-number": { color: "var(--syn-number)" },
    ".cm-type-info .hl-function": { color: "var(--syn-function)" },
    ".cm-type-info .hl-property": { color: "var(--syn-property)" },
    ".cm-type-info .hl-parameter": { color: "var(--syn-tag)" },
    ".cm-type-info .hl-type": { color: "var(--syn-type)" },
    ".cm-type-info .hl-label": { color: "var(--text-dim)" },
    ".cm-type-info .hl-link": { color: "var(--syn-link)", textDecoration: "underline" },
    ".cm-type-info .heading": { color: "var(--syn-keyword)" },
    ".cm-type-info code.inline": {
      backgroundColor: "var(--island)",
      borderRadius: "var(--radius)",
      color: "var(--syn-number)",
      padding: "0 4px",
    },
    ".cm-type-info .tag p:first-of-type": { display: "inline", marginLeft: "6px" },
    ".cm-tooltip.cm-webstorm": {
      padding: "4px",
      boxShadow: "0 10px 30px #0007",
      overflow: "visible",
    },
    ".cm-tooltip.cm-webstorm > ul": {
      fontFamily: "var(--font-code)",
      minWidth: "420px",
      maxWidth: "min(640px, 90vw)",
      maxHeight: "290px",
    },
    ".cm-tooltip.cm-webstorm > ul > li": {
      display: "flex",
      alignItems: "center",
      height: "24px",
      lineHeight: "24px",
      padding: "0 8px",
      borderRadius: "6px",
      color: "var(--editor-text)",
    },
    ".cm-tooltip.cm-webstorm > ul > li[aria-selected]": { background: "var(--selection)", color: "var(--text-strong)" },
    ".cm-webstorm .cm-kind": {
      flex: "none",
      width: "15px",
      height: "15px",
      marginRight: "8px",
      borderRadius: "50%",
      border: "1px solid var(--kind)",
      background: "color-mix(in srgb, var(--kind) 18%, transparent)",
      color: "var(--kind)",
      font: "700 9px/15px var(--font-ui)",
      textAlign: "center",
    },
    ".cm-webstorm .cm-kind.none": { border: "1px solid transparent", background: "none" },
    ".cm-webstorm .cm-completionLabel": { flex: "none" },
    ".cm-class-css": {
      margin: 0,
      padding: "6px 10px",
      maxWidth: "380px",
      overflow: "auto",
      font: "12px/1.5 var(--font-code)",
      color: "var(--editor-text)",
      whiteSpace: "pre",
    },
    ".cm-webstorm .cm-completionMatchedText": {
      textDecoration: "none",
      fontWeight: "bold",
      color: "var(--syn-link)",
    },
    ".cm-webstorm .cm-completionDetail": {
      fontStyle: "normal",
      marginLeft: "1px",
      color: "var(--text-dim)",
      overflow: "hidden",
      textOverflow: "ellipsis",
    },
    ".cm-webstorm .cm-returns": { marginLeft: "auto", paddingLeft: "16px", color: "var(--text-dim)" },
    ".cm-tooltip.cm-completionInfo": {
      padding: "0",
      width: "max-content",
      maxWidth: "420px",
      boxShadow: "0 10px 30px #0007",
    },
    "&.cm-focused .cm-matchingBracket, .cm-matchingBracket": {
      backgroundColor: "var(--brace-match)",
      color: "var(--brace-match-text)",
      fontWeight: "bold",
    },
    // The bracket's own highlight span would otherwise keep its color.
    ".cm-matchingBracket *": { color: "inherit" },
    ".cm-foldPlaceholder": { backgroundColor: "var(--raised)", border: "none", color: "var(--text-dim)" },
  },
);

/** The colors, and a class per kind of token that color schemes use (schemes/scheme.ts). */
function highlighters(path: string) {
  const specs = syntaxSpecs(path);
  return [
    HighlightStyle.define(specs.filter((it) => it.color || !it.extra).map(({ kind: _, extra: __, ...style }) => style)),
    tagHighlighter(specs.flatMap((it) => (classOf(it) ? [{ tag: it.tag, class: classOf(it) }] : []))),
  ];
}

export const syntax = highlighters("");

/** Where a scheme finds the language it may color apart. */
const marked = (path: string) => EditorView.editorAttributes.of({ "data-language": languageOf(path) ?? "" });

export const darcula = (path: string) => [ui, marked(path), highlighters(path).map((it) => syntaxHighlighting(it)), selectedTextMarks];
