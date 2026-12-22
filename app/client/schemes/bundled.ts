/**
 * The schemes that come with Brisa. The first three are the themes' own colors, kept equal to tokens.css by a
 * test. "Cout's theme" is by cout970, who works on Brisa. The rest are by others, under the MIT license;
 * docs/color-schemes.md names them.
 */
import type { Scheme } from "./scheme";

export const bundled: Record<string, Scheme> = {
  darcula: {
    name: "Darcula",
    editor: {
      background: "#2b2b2b", text: "#a9b7c6", selection: "#214283", cursor: "#bbbbbb", activeLine: "#323232",
      lineNumbers: "#606366", searchMatch: "#32593d", bracket: "#3b514d", bracketText: "#ffef28",
    },
    tokens: {
      keyword: { color: "#cc7832" }, string: { color: "#6a8759" }, number: { color: "#6897bb" },
      comment: { color: "#808080" }, doc: { color: "#629755" }, function: { color: "#ffc66d" },
      property: { color: "#9876aa" }, type: { color: "#6fafbd" }, typeParameter: { color: "#507874" },
      tag: { color: "#e8bf6a" }, attribute: { color: "#bababa" }, value: { color: "#a5c261" },
      punctuation: { color: "#cc7832" }, global: { color: "#9876aa", bold: true, italic: true },
      meta: { color: "#bbb529" }, special: { color: "#6d9cbe" }, link: { color: "#287bde" }, heading: { color: "#bbbbbb" },
    },
  },
  dark: {
    name: "Islands Dark",
    editor: {
      background: "#1e1f22", text: "#bcbec4", selection: "#214283", cursor: "#bbbbbb", activeLine: "#26282e",
      lineNumbers: "#4b5059", searchMatch: "#32593d", bracket: "#43454a", bracketText: "#dfe1e5",
    },
    tokens: {
      keyword: { color: "#cf8e6d" }, string: { color: "#6aab73" }, number: { color: "#2aacb8" },
      comment: { color: "#7a7e85" }, doc: { color: "#5f826b" }, function: { color: "#56a8f5" },
      property: { color: "#c77dbb" }, type: { color: "#6fafbd" }, typeParameter: { color: "#16baac" },
      tag: { color: "#d5b778" }, attribute: { color: "#bcbec4" }, value: { color: "#6aab73" },
      punctuation: { color: "#bcbec4" }, global: { color: "#bcbec4" },
      meta: { color: "#b3ae60" }, special: { color: "#56a8f5" }, link: { color: "#287bde" }, heading: { color: "#bcbec4" },
    },
  },
  light: {
    name: "Islands Light",
    editor: {
      background: "#ffffff", text: "#080808", selection: "#a6d2ff", cursor: "#000000", activeLine: "#f0f3f9",
      lineNumbers: "#a8adbd", searchMatch: "#c4e8c4", bracket: "#93d9d9", bracketText: "#000000",
    },
    tokens: {
      keyword: { color: "#0033b3" }, string: { color: "#067d17" }, number: { color: "#1750eb" },
      comment: { color: "#8c8c8c" }, doc: { color: "#3d7a47" }, function: { color: "#00627a" },
      property: { color: "#871094" }, type: { color: "#00627a" }, typeParameter: { color: "#007e8a" },
      tag: { color: "#0033b3" }, attribute: { color: "#174ad4" }, value: { color: "#067d17" },
      punctuation: { color: "#080808" }, global: { color: "#080808" },
      meta: { color: "#9e880d" }, special: { color: "#0037a6" }, link: { color: "#006dcc" }, heading: { color: "#080808" },
    },
  },

  dracula: {
    name: "Dracula",
    base: "dark",
    editor: {
      background: "#282a36", text: "#f8f8f2", selection: "#44475a", cursor: "#f8f8f2", activeLine: "#44475a75",
      lineNumbers: "#6272a4", searchMatch: "#6b5a44", bracket: "#44475a", bracketText: "#50fa7b",
    },
    tokens: {
      keyword: { color: "#ff79c6" }, string: { color: "#f1fa8c" }, number: { color: "#bd93f9" },
      comment: { color: "#6272a4" }, doc: { color: "#6272a4", italic: false }, function: { color: "#50fa7b" },
      property: { color: "#f8f8f2" }, type: { color: "#8be9fd", italic: true }, typeParameter: { color: "#ffb86c", italic: true },
      tag: { color: "#ff79c6" }, attribute: { color: "#50fa7b", italic: true }, value: { color: "#f1fa8c" },
      punctuation: { color: "#f8f8f2" }, global: { color: "#bd93f9" },
      meta: { color: "#50fa7b" }, special: { color: "#ff79c6" }, link: { color: "#8be9fd" }, heading: { color: "#bd93f9" },
    },
  },
  nord: {
    name: "Nord",
    base: "dark",
    editor: {
      background: "#2e3440", text: "#d8dee9", selection: "#434c5e", cursor: "#d8dee9", activeLine: "#3b4252",
      lineNumbers: "#4c566a", searchMatch: "#405262", bracket: "#4c566a", bracketText: "#88c0d0",
    },
    tokens: {
      keyword: { color: "#81a1c1" }, string: { color: "#a3be8c" }, number: { color: "#b48ead" },
      comment: { color: "#616e88" }, doc: { color: "#616e88", italic: false }, function: { color: "#88c0d0" },
      property: { color: "#d8dee9" }, type: { color: "#8fbcbb" }, typeParameter: { color: "#8fbcbb" },
      tag: { color: "#81a1c1" }, attribute: { color: "#8fbcbb" }, value: { color: "#a3be8c" },
      punctuation: { color: "#eceff4" }, global: { color: "#d8dee9" },
      meta: { color: "#d08770" }, special: { color: "#ebcb8b" }, link: { color: "#88c0d0" }, heading: { color: "#88c0d0" },
    },
  },
  "one-dark": {
    name: "One Dark",
    base: "dark",
    editor: {
      background: "#282c34", text: "#abb2bf", selection: "#3e4451", cursor: "#528bff", activeLine: "#2c323c",
      lineNumbers: "#636d83", searchMatch: "#314365", bracket: "#3e4451", bracketText: "#528bff",
    },
    tokens: {
      keyword: { color: "#c678dd" }, string: { color: "#98c379" }, number: { color: "#d19a66" },
      comment: { color: "#5c6370", italic: true }, doc: { color: "#5c6370" }, function: { color: "#61afef" },
      property: { color: "#e06c75" }, type: { color: "#e5c07b" }, typeParameter: { color: "#e5c07b" },
      tag: { color: "#e06c75" }, attribute: { color: "#d19a66" }, value: { color: "#98c379" },
      punctuation: { color: "#abb2bf" }, global: { color: "#e5c07b" },
      meta: { color: "#61afef" }, special: { color: "#56b6c2" }, link: { color: "#61afef" }, heading: { color: "#e06c75" },
    },
  },
  "solarized-dark": {
    name: "Solarized Dark",
    base: "dark",
    editor: {
      background: "#002b36", text: "#839496", selection: "#0d4a5a", cursor: "#93a1a1", activeLine: "#073642",
      lineNumbers: "#586e75", searchMatch: "#4b5210", bracket: "#0d4a5a", bracketText: "#93a1a1",
    },
    tokens: {
      keyword: { color: "#859900" }, string: { color: "#2aa198" }, number: { color: "#d33682" },
      comment: { color: "#586e75", italic: true }, doc: { color: "#586e75" }, function: { color: "#268bd2" },
      property: { color: "#839496" }, type: { color: "#b58900" }, typeParameter: { color: "#b58900" },
      tag: { color: "#268bd2" }, attribute: { color: "#93a1a1" }, value: { color: "#2aa198" },
      punctuation: { color: "#839496" }, global: { color: "#268bd2" },
      meta: { color: "#cb4b16" }, special: { color: "#dc322f" }, link: { color: "#6c71c4" }, heading: { color: "#cb4b16" },
    },
  },
  "solarized-light": {
    name: "Solarized Light",
    base: "light",
    editor: {
      background: "#fdf6e3", text: "#657b83", selection: "#d9d4c0", cursor: "#586e75", activeLine: "#eee8d5",
      lineNumbers: "#93a1a1", searchMatch: "#f0dca0", bracket: "#d9d4c0", bracketText: "#586e75",
    },
    tokens: {
      keyword: { color: "#859900" }, string: { color: "#2aa198" }, number: { color: "#d33682" },
      comment: { color: "#93a1a1", italic: true }, doc: { color: "#93a1a1" }, function: { color: "#268bd2" },
      property: { color: "#657b83" }, type: { color: "#b58900" }, typeParameter: { color: "#b58900" },
      tag: { color: "#268bd2" }, attribute: { color: "#586e75" }, value: { color: "#2aa198" },
      punctuation: { color: "#657b83" }, global: { color: "#268bd2" },
      meta: { color: "#cb4b16" }, special: { color: "#dc322f" }, link: { color: "#6c71c4" }, heading: { color: "#cb4b16" },
    },
  },
  "github-light": {
    name: "GitHub Light",
    base: "light",
    editor: {
      background: "#ffffff", text: "#24292e", selection: "#0366d625", cursor: "#044289", activeLine: "#f6f8fa",
      lineNumbers: "#babbbc", searchMatch: "#ffdf5d66", bracket: "#34d05840", bracketText: "#24292e",
    },
    tokens: {
      keyword: { color: "#d73a49" }, string: { color: "#032f62" }, number: { color: "#005cc5" },
      comment: { color: "#6a737d" }, doc: { color: "#6a737d", italic: false }, function: { color: "#6f42c1" },
      property: { color: "#005cc5" }, type: { color: "#6f42c1" }, typeParameter: { color: "#6f42c1" },
      tag: { color: "#22863a" }, attribute: { color: "#6f42c1" }, value: { color: "#032f62" },
      punctuation: { color: "#24292e" }, global: { color: "#005cc5" },
      meta: { color: "#6f42c1" }, special: { color: "#22863a" }, link: { color: "#032f62" }, heading: { color: "#005cc5" },
    },
  },
  cout: {
    name: "Cout's theme",
    editor: {
      background: "#191919", text: "#a9b7c6", selection: "#214283", cursor: "#bbbbbb", activeLine: "#424242",
      lineNumbers: "#888888", searchMatch: "#425f44", bracket: "#3b514d", bracketText: "#a9b7c6",
    },
    tokens: {
      keyword: { color: "#f29340" }, string: { color: "#4bc134" }, number: { color: "#6897bb" },
      comment: { color: "#4bc134" }, doc: { color: "#4cc000", italic: true }, function: { color: "#ffcb33" },
      property: { color: "#78d7fb" }, type: { color: "#1f88f3" }, typeParameter: { color: "#f9e070" },
      tag: { color: "#ffd966" }, attribute: { color: "#2f94c7", bold: true }, value: { color: "#4bc134" },
      punctuation: { color: "#cc7832" }, global: { color: "#78d7fb", bold: false, italic: true }, meta: { color: "#d9e9ef" },
      special: { color: "#2f94c7", bold: true }, link: { color: "#287bde" }, className: { color: "#1f88f3" },
      variable: { color: "#2f94c7" }, parameter: { color: "#2f94c7" }, constant: { color: "#78d7fb", italic: true },
      call: { color: "#ffcb33" }, escape: { color: "#cc7832" }, regexp: { color: "#4dbf36" },
      docTag: { color: "#aeb6c0", bold: true, italic: true },
      abstractClass: { color: "#3399ff" }, interface: { color: "#527d5d" }, trait: { color: "#527d5d" }, enum: { color: "#ff80ff" },
      method: { color: "#ffcb33", italic: false }, staticMethod: { color: "#ffcb33", italic: false },
      staticField: { color: "#78d7fb", italic: true }, enumMember: { color: "#4aadad", italic: false },
      reassignedVariable: { color: "#2f94c7", underline: true }, reassignedParameter: { color: "#2f94c7", underline: true },
    },
    languages: {
      php: {
        variable: { color: "#9876aa" }, parameter: { color: "#9876aa" }, constant: { color: "#9876aa", italic: true },
      },
      css: {
        tag: { color: "#297c1a", bold: true }, attribute: { color: "#9876aa", bold: false },
        value: { color: "#a9b7c6" }, string: { color: "#a5c261" }, comment: { color: "#808080" },
        call: { color: "#ffc66d" },
      },
      html: { comment: { color: "#808080", italic: true } },
      json: { property: { color: "#66ff34" }, keyword: { color: "#cc7832", bold: true } },
      yaml: { property: { color: "#e8bf6a" }, string: { color: "#a5c261" }, doc: { color: "#bc9458", italic: true } },
      // As RustRover shows it, where variables have another blue than those that change.
      rust: {
        special: { color: "#ffcb33", bold: false }, typeParameter: { color: "#ffcb33" }, lifetime: { color: "#2f94c7", italic: true },
        variable: { color: "#629bc4" }, global: { color: "#629bc4", italic: false }, namespace: { color: "#629bc4" },
        enum: { color: "#1f88f3" }, enumMember: { color: "#0e7fc5", italic: true },
        reassignedVariable: { color: "#2f94c7", underline: false }, reassignedParameter: { color: "#2f94c7", underline: false },
      },
      lua: {
        function: { color: "#ffcb33", italic: true }, global: { color: "#4ac7cb", italic: false }, property: { color: "#4ac7cb" },
      },
    },
  },
};
