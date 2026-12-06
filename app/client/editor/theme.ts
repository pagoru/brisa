import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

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
    ".cm-foldPlaceholder": { backgroundColor: "var(--raised)", border: "none", color: "var(--text-dim)" },
  },
);

export const syntax = HighlightStyle.define([
  { tag: [t.keyword, t.bool, t.null, t.self, t.atom], color: "var(--syn-keyword)" },
  { tag: [t.string, t.special(t.string), t.attributeValue], color: "var(--syn-string)" },
  { tag: [t.regexp, t.escape], color: "var(--syn-doc)" },
  { tag: t.number, color: "var(--syn-number)" },
  { tag: t.comment, color: "var(--syn-comment)" },
  { tag: t.docComment, color: "var(--syn-doc)", fontStyle: "italic" },
  { tag: [t.function(t.definition(t.variableName)), t.definition(t.function(t.variableName))], color: "var(--syn-function)" },
  { tag: t.function(t.propertyName), color: "var(--syn-function)" },
  { tag: [t.propertyName, t.definition(t.propertyName)], color: "var(--syn-property)" },
  { tag: [t.meta, t.annotation], color: "var(--syn-meta)" },
  { tag: [t.tagName, t.angleBracket], color: "var(--syn-tag)" },
  { tag: t.attributeName, color: "var(--editor-text)" },
  { tag: t.heading, color: "var(--syn-keyword)", fontWeight: "bold" },
  { tag: t.strong, fontWeight: "bold" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: [t.link, t.url], color: "var(--syn-link)", textDecoration: "underline" },
]);

export const darcula = [ui, syntaxHighlighting(syntax)];
