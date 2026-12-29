/** The picture of each plugin. */
import type { ReactNode } from "react";
import { kinds } from "../database/kinds";
import { fileIcon, githubMark, icons, viewIcons } from "../icons";
import { railEntries, railId } from "../railEntries";
import type { Plugin } from "./list";

const icon: Record<string, ReactNode> = {
  git: icons.branch,
  rail: icons.panelRight,
  appearance: viewIcons.palette,
  keymap: icons.keyboard,
  storage: viewIcons.server,
  "plugin-tools": icons.puzzle,
  views: icons.panelLeft,
  search: icons.search,
  background: icons.inbox,
  discord: icons.chat,
  packages: icons.shared,
  markdown: fileIcon("a.md"),
  archives: fileIcon("a.zip"),
  workflows: icons.run,
  typescript: fileIcon("a.ts"),
  "css-classes": fileIcon("a.css"),
  prettier: icons.list,
  github: githubMark,
  sync: icons.reload,
  rust: fileIcon("a.rs"),
  php: fileIcon("a.php"),
  lua: fileIcon("a.lua"),
  python: fileIcon("a.py"),
};
export const iconOf = (it: Plugin) =>
  icon[it.id] ?? railEntries.find((entry) => railId(entry) === it.rail)?.icon ?? kinds.find((kind) => kind.enabled === it.setting)?.icon;
