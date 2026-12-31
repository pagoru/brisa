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
      maxWidth: "560px",
      maxHeight: "min(380px, 50vh)",
      overflow: "auto",
      padding: "0 0 8px",
      userSelect: "text",
      WebkitUserSelect: "text",
      font: "12.5px/1.45 var(--font-ui)",
    },
    ".cm-type-info code, .cm-type-info pre": { fontFamily: "var(--font-code)", fontSize: "12px" },
    ".cm-type-info .head": { display: "flex", alignItems: "center", gap: "8px", padding: "9px 12px 0" },
    ".cm-type-info .head .name": { font: "600 13.5px var(--font-code)", color: "var(--text-strong)" },
    ".cm-type-info .ic": {
      flex: "none", width: "20px", height: "20px", borderRadius: "6px", textAlign: "center",
      font: "700 11px/20px var(--font-code)",
      color: "var(--tone)",
      background: "color-mix(in srgb, var(--tone) 18%, transparent)",
    },
    ".cm-type-info .ic.fn": { "--tone": "var(--syn-function)" },
    ".cm-type-info .ic.type": { "--tone": "var(--syn-type)" },
    ".cm-type-info .ic.var": { "--tone": "var(--syn-keyword)" },
    ".cm-type-info .ic.prop": { "--tone": "var(--syn-property)" },
    ".cm-type-info .ic.mod": { "--tone": "var(--text-dim)" },
    ".cm-type-info .badge, .cm-diag-badge": {
      font: "600 9.5px var(--font-ui)", textTransform: "uppercase", letterSpacing: ".04em",
      padding: "1px 6px", borderRadius: "4px", background: "var(--hover)", color: "var(--text-dim)",
    },
    ".cm-type-info .badge.warn": { background: "color-mix(in srgb, var(--ansi-bright-yellow, #e5b95c) 22%, transparent)", color: "var(--ansi-bright-yellow, #e5b95c)" },
    ".cm-type-info .signature": {
      display: "block", whiteSpace: "pre-wrap", margin: "8px 12px 0", padding: "8px 10px",
      background: "var(--island)", borderRadius: "6px", lineHeight: "1.5",
    },
    ".cm-type-info .docs": { padding: "2px 12px 0", fontFamily: "var(--font-ui)" },
    ".cm-type-info p": { margin: "6px 0 0", whiteSpace: "pre-wrap" },
    ".cm-type-info pre": { margin: "6px 0 0", padding: "8px 10px", background: "var(--island)", borderRadius: "6px", whiteSpace: "pre-wrap" },
    ".cm-type-info p.heading": { fontWeight: "bold" },
    ".cm-type-info .sec h5": {
      margin: "10px 0 3px", font: "600 10px var(--font-ui)", color: "var(--text-dim)",
      textTransform: "uppercase", letterSpacing: ".07em",
    },
    ".cm-type-info .params": { display: "grid", gridTemplateColumns: "auto 1fr", gap: "3px 12px", alignItems: "baseline" },
    ".cm-type-info .params p": { margin: 0 },
    ".cm-type-info .deprecated": {
      margin: "8px 0 0", padding: "6px 10px", borderRadius: "6px", color: "var(--ansi-bright-yellow, #e5b95c)",
      background: "color-mix(in srgb, var(--ansi-bright-yellow, #e5b95c) 12%, transparent)",
      border: "1px solid color-mix(in srgb, var(--ansi-bright-yellow, #e5b95c) 40%, transparent)",
    },
    ".cm-type-info .deprecated p": { margin: 0 },
    ".cm-type-info table": { borderCollapse: "collapse", margin: "8px 0 0", fontSize: "12px", display: "block", overflowX: "auto" },
    ".cm-type-info th, .cm-type-info td": { border: "1px solid var(--border)", padding: "3px 8px", textAlign: "left", verticalAlign: "top" },
    ".cm-type-info th": { background: "var(--island)", fontWeight: "600" },
    ".cm-type-info ul": { margin: "6px 0 0", paddingLeft: "18px" },
    ".cm-type-info p.h1": { fontSize: "14px" },
    ".cm-type-info p.h2": { fontSize: "13px" },
    // A JSDoc block drawn in the file, in place of its comment.
    ".cm-jsdoc-space": { padding: "4px 0" },
    ".cm-jsdoc": {
      position: "relative", maxWidth: "min(760px, 100%)", maxHeight: "none", overflow: "visible",
      boxSizing: "border-box", background: "var(--raised)", border: "1px solid var(--border)", borderRadius: "var(--radius)",
      cursor: "default",
    },
    ".cm-jsdoc .edit": {
      position: "absolute", top: "6px", right: "8px", opacity: "0", font: "11px var(--font-ui)", padding: "1px 8px",
      color: "var(--text-dim)", background: "var(--island)", border: "1px solid var(--border)", borderRadius: "4px",
    },
    ".cm-jsdoc:hover .edit": { opacity: "1" },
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
      borderRadius: "4px",
      color: "var(--syn-number)",
      padding: "0 4px",
    },
    ".cm-type-info .active": { background: "var(--selection)", borderRadius: "4px", padding: "0 3px", color: "var(--text-strong)" },
    ".cm-type-info .counter": { marginLeft: "auto", color: "var(--text-dim)", fontSize: "11px" },
    // Errors and warnings: a stripe, the kind and rule as badges, quick fixes as rows.
    ".cm-tooltip-lint": { margin: 0, padding: 0, listStyle: "none", maxWidth: "520px" },
    ".cm-hover-stack > .cm-type-info:not(:first-child)": { borderTop: "1px solid var(--border)", paddingTop: "2px" },
    // CodeMirror sets the tooltip's height to the free space; the card scrolls inside it (docs/editor-popups.md).
    ".cm-tooltip.cm-tooltip-hover": {
      overflow: "auto", overscrollBehavior: "contain", maxHeight: "min(70vh, 640px)", boxShadow: "0 10px 30px #0007",
      scrollbarWidth: "thin", scrollbarColor: "var(--border) transparent",
    },
    ".cm-tooltip-hover .cm-type-info": { maxHeight: "none", overflow: "visible" },
    ".cm-diagnostic": {
      position: "relative", padding: "9px 12px 8px", marginLeft: "0", borderLeft: "none",
      font: "12.5px/1.45 var(--font-ui)", userSelect: "text", WebkitUserSelect: "text",
    },
    ".cm-diag-copy": {
      position: "absolute", top: "8px", right: "10px", opacity: "0", font: "11px var(--font-ui)", padding: "1px 8px",
      color: "var(--text-dim)", background: "var(--island)", border: "1px solid var(--border)", borderRadius: "4px",
    },
    ".cm-diagnostic:hover .cm-diag-copy, .cm-diag-copy:focus-visible": { opacity: "1" },
    ".cm-diagnostic + .cm-diagnostic": { borderTop: "1px solid var(--border)" },
    ".cm-diagnostic-error": { "--diag": "var(--error)", borderLeft: "none" },
    ".cm-diagnostic-warning": { "--diag": "var(--ansi-bright-yellow, #e5b95c)", borderLeft: "none" },
    ".cm-diagnostic-info": { "--diag": "var(--text-dim)", borderLeft: "none" },
    ".cm-diag-head": { display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" },
    ".cm-diag-head .cm-diag-sev": { color: "var(--diag)", background: "color-mix(in srgb, var(--diag) 20%, transparent)" },
    // Blocks inside an inline element: WebKit puts a click beside the text in the wrong line.
    ".cm-diagnosticText": { display: "block" },
    ".cm-diagnosticText code": { fontFamily: "var(--font-code)", fontSize: "12px", background: "var(--island)", borderRadius: "4px", padding: "0 4px" },
    ".cm-diagnosticAction": {
      display: "block", width: "calc(100% + 24px)", margin: "4px -12px 0", padding: "4px 12px", textAlign: "left",
      borderRadius: "0", background: "none", color: "var(--text)", font: "inherit",
    },
    ".cm-diagnosticAction:hover": { background: "var(--selection)" },
    ".cm-diagnosticAction + .cm-diagnosticAction": { marginTop: "0" },
    ".cm-diagnosticSource": { display: "none" },
    ".cm-tooltip.cm-webstorm": {
      padding: "0",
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
      width: "20px",
      height: "20px",
      marginRight: "8px",
      borderRadius: "6px",
      border: "none",
      background: "color-mix(in srgb, var(--kind) 20%, transparent)",
      color: "var(--kind)",
      font: "700 11px/20px var(--font-ui)",
      textAlign: "center",
    },
    // The list headings (library, search) as small captions, over CodeMirror's own bordered ones.
    ".cm-tooltip.cm-tooltip-autocomplete.cm-webstorm > ul > completion-section": {
      display: "block", padding: "8px 8px 3px", border: "none", opacity: 1,
      font: "600 10px var(--font-ui)", color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: ".06em",
    },
    ".cm-webstorm .cm-badge": {
      flex: "none", marginRight: "8px", padding: "1px 6px", borderRadius: "4px",
      font: "600 9px var(--font-ui)", textTransform: "uppercase", letterSpacing: ".04em",
      background: "color-mix(in srgb, var(--icon-yellow, #e0b34a) 20%, transparent)", color: "var(--icon-yellow, #e0b34a)",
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

/** The colors of another language, for text of it inside a file. */
export function syntaxOf(path: string) {
  const found = highlighters(path);
  return { highlighters: found, extension: found.flatMap((it) => (it instanceof HighlightStyle && it.module ? [EditorView.styleModule.of(it.module)] : [])) };
}

/** Where a scheme finds the language it may color apart. */
const marked = (path: string) => EditorView.editorAttributes.of({ "data-language": languageOf(path) ?? "" });

export const darcula = (path: string) => [ui, marked(path), highlighters(path).map((it) => syntaxHighlighting(it)), selectedTextMarks];
