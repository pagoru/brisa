/** The packages that plugins import and Brisa has: always the copies that Brisa runs, as two of them do not work together. */
import * as autocomplete from "@codemirror/autocomplete";
import * as commands from "@codemirror/commands";
import * as language from "@codemirror/language";
import * as lint from "@codemirror/lint";
import * as search from "@codemirror/search";
import * as state from "@codemirror/state";
import * as view from "@codemirror/view";
import * as common from "@lezer/common";
import * as highlight from "@lezer/highlight";
import * as lr from "@lezer/lr";
import * as dockview from "dockview-react";
import * as react from "react";
import * as jsx from "react/jsx-runtime";
import * as dom from "react-dom";
import * as langJavascript from "@codemirror/lang-javascript";
import * as langJson from "@codemirror/lang-json";
import * as langSql from "@codemirror/lang-sql";
import * as languageData from "@codemirror/language-data";
import * as merge from "@codemirror/merge";
import * as event from "@tauri-apps/api/event";
import * as webview from "@tauri-apps/api/webview";
import * as clipboard from "@tauri-apps/plugin-clipboard-manager";
import * as dialog from "@tauri-apps/plugin-dialog";
import * as fit from "@xterm/addon-fit";
import * as xterm from "@xterm/xterm";
import * as codemirror from "codemirror";
import * as jsonc from "jsonc-parser";
import { api } from "./kit";

const PACKAGES: Record<string, unknown> = {
  "@brisa/api": api,
  "@codemirror/autocomplete": autocomplete, "@codemirror/commands": commands, "@codemirror/language": language, "@codemirror/lint": lint,
  "@codemirror/search": search, "@codemirror/state": state, "@codemirror/view": view,
  "@lezer/common": common, "@lezer/highlight": highlight, "@lezer/lr": lr,
  "@codemirror/lang-javascript": langJavascript, "@codemirror/lang-json": langJson, "@codemirror/lang-sql": langSql, "@codemirror/language-data": languageData, "@codemirror/merge": merge, "@tauri-apps/api/event": event, "@tauri-apps/api/webview": webview, "@tauri-apps/plugin-clipboard-manager": clipboard, "@tauri-apps/plugin-dialog": dialog, "@xterm/addon-fit": fit, "@xterm/xterm": xterm, codemirror, "jsonc-parser": jsonc,
  "dockview-react": dockview, react, "react/jsx-runtime": jsx, "react-dom": dom,
};
/** The modules of Brisa itself. They are there for copies of its panels, and change with any version. */
const PART = /^@brisa\/(parts|core)\//;
let parts: Record<string, unknown> = {};
/** Before a plugin that imports some of them runs. */
export const needParts = async (code: string) => {
  if (/["']@brisa\/(parts|core)\//.test(code)) ({ parts } = await import("./parts"));
};
// The styles of Brisa are in the window already.
const isStyle = (name: string) => name.endsWith(".css");
export const isGiven = (name: string) => Object.hasOwn(PACKAGES, name) || PART.test(name);
export function give(name: string) {
  if (!PART.test(name)) return PACKAGES[name];
  if (isStyle(name)) return {};
  if (!Object.hasOwn(parts, name)) throw new Error(`“${name}” is not among the parts that Brisa gives`);
  return parts[name];
}
