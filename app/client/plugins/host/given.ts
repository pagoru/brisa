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
import { api } from "./kit";

const PACKAGES: Record<string, unknown> = {
  "@brisa/api": api,
  "@codemirror/autocomplete": autocomplete, "@codemirror/commands": commands, "@codemirror/language": language, "@codemirror/lint": lint,
  "@codemirror/search": search, "@codemirror/state": state, "@codemirror/view": view,
  "@lezer/common": common, "@lezer/highlight": highlight, "@lezer/lr": lr,
  "dockview-react": dockview, react, "react/jsx-runtime": jsx, "react-dom": dom,
};
export const isGiven = (name: string) => Object.hasOwn(PACKAGES, name);
export const give = (name: string) => PACKAGES[name];
