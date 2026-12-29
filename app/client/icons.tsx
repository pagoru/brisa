/** File and folder icons in the style of WebStorm's tree. Colors come from tokens.css. */
import type { ReactNode } from "react";
import mark from "../../assets/logo/brisa.svg?raw";
import { PHP_FILE } from "./php/files";

const svg = (color: string, children: ReactNode) => (
  <svg className="icon" viewBox="0 0 16 16" style={{ color: `var(--icon-${color})` }} aria-hidden>
    {children}
  </svg>
);

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" as const };

const text = (value: string, size: number, y: number, fill = "currentColor") => (
  <text x="8" y={y} fontSize={size} fontWeight="700" textAnchor="middle" fill={fill} fontFamily="var(--font-ui)">
    {value}
  </text>
);

const badge = (color: string, label: string, size = 8) =>
  svg(color, (
    <>
      <rect x="1" y="1" width="14" height="14" rx="3" fill="currentColor" />
      {text(label, size, 8 + size * 0.36, "#fff")}
    </>
  ));

const braces = svg("purple", (
  <path {...line} d="M6 2.5C4 2.5 5.5 7 3 8c2.5 1 1 5.5 3 5.5M10 2.5c2 0 .5 4.5 3 5.5-2.5 1-1 5.5-3 5.5" />
));
const react = svg("react", (
  <g {...line} strokeWidth={1}>
    {[0, 60, 120].map((angle) => <ellipse key={angle} cx="8" cy="8" rx="7" ry="2.8" transform={`rotate(${angle} 8 8)`} />)}
    <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
  </g>
));
const style = svg("blue", (
  <>
    <path d="M2 1h12l-1.2 12L8 15l-4.8-2z" fill="currentColor" />
    {text("3", 9, 11, "#fff")}
  </>
));
const markup = svg("green", <path {...line} d="M5.5 4 1.5 8l4 4M10.5 4l4 4-4 4" />);
const markdown = svg("blue", text("M↓", 9, 11.5));
const request = svg("teal", <path {...line} d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM2 8h12M8 2c-4 4-4 8 0 12M8 2c4 4 4 8 0 12" />);
const ignore = svg("gray", <path {...line} d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM3.8 12.2l8.4-8.4" />);
/** One drawing for every image, told apart by color. */
const image = (color: string) => svg(color, <path {...line} d="M2 3h12v10H2zM3 12l3.5-4 3 3 2-2 2 2.5" />);
const pdf = badge("red", "PDF", 6);
const archive = svg("yellow", <path {...line} d="M3 2h10v12H3zM8 2v2M8 6v2M7 10h2v2H7z" />);
const font = svg("pink", text("Aa", 10, 11.5));
const audio = svg("teal", <path {...line} d="M6 12V3.5l7-1.5v8.5M6 12a2 1.6 0 1 1-4 0 2 1.6 0 0 1 4 0ZM13 10.5a2 1.6 0 1 1-4 0 2 1.6 0 0 1 4 0Z" />);
const video = svg("red", <path {...line} d="M2 3.5h12v9H2zM6.5 6v4l3.5-2z" />);
const shell = svg("green", <path {...line} d="M3 4l4 4-4 4M8.5 12H13" />);
const plain = svg("gray", <path {...line} d="M2.5 3.5h11M2.5 6.5h8M2.5 9.5h11M2.5 12.5h8" />);

const byName: [RegExp, ReactNode][] = [
  [/^\.(git|docker|npm|prettier|eslint)ignore$/, ignore],
  [/\.(lock|lockb)$|-lock\.(json|yaml)$/, plain],
  [/\.d\.[mc]?ts$|\.[mc]?ts$/, badge("blue", "TS")],
  [/\.[tj]sx$/, react],
  [/\.[mc]?js$/, badge("yellow", "JS")],
  [/\.(css|scss|sass|less)$/, style],
  [/\.(html?|xml|vue|svelte)$/, markup],
  [/\.jsonc?$/, braces],
  [/\.(md|mdx)$/, markdown],
  [/\.png$/, image("teal")],
  [/\.jpe?g$/, image("orange")],
  [/\.gif$/, image("pink")],
  [/\.(webp|avif)$/, image("green")],
  [/\.svg$/, image("yellow")],
  [/\.(ico|icns)$/, image("purple")],
  [/\.(bmp|tiff?|heic)$/, image("blue")],
  [/\.pdf$/, pdf],
  [/\.(zip|tar|t?gz|bz2|xz|7z|rar|jar|war|ear|apk|aar|ipa|whl|vsix|xpi|nupkg|crate)$/, archive],
  [/\.(ttf|otf|woff2?)$/, font],
  [/\.(mp3|wav|ogg|flac|m4a)$/, audio],
  [/\.(mp4|mov|webm|mkv|avi)$/, video],
  [/\.(sh|zsh|bash)$/, shell],
  [/\.(http|rest)$/, request],
  [/\.rs$/, badge("orange", "RS")],
  [/\.lua$/, badge("blue", "LUA")],
  [/\.pyi?$/, badge("teal", "PY")],
  [PHP_FILE, badge("purple", "PHP", 6)],
  [/\.(toml|ya?ml)$/, svg("purple", text("⚙", 13, 12.5))],
];

/** The logo of each project template of core/src/templates.rs. */
const languageIcons: Record<string, ReactNode> = {
  deno: badge("gray", "DN"),
  "node-js": badge("green", "JS"),
  "node-ts": badge("blue", "TS"),
  rust: badge("orange", "RS"),
  php: badge("purple", "PHP", 6),
  lua: badge("blue", "LUA", 6),
  python: badge("teal", "PY"),
};
export const languageIcon = (id: string) => languageIcons[id] ?? svg("gray", <path {...line} d="M2.5 3.5h11v9h-11z" strokeDasharray="2 2" />);

/** Icons that plugins add for names of files. */
let added: { fits: (name: string) => boolean; icon: ReactNode }[] = [];
export const addIcons = (icons: typeof added) => void (added = icons);

export const fileIcon = (name: string) => added.find((it) => it.fits(name))?.icon ?? byName.find(([pattern]) => pattern.test(name.toLowerCase()))?.[1] ?? plain;

/** `excluded` marks installed or generated folders. */
export const folderIcon = (excluded: boolean) =>
  svg(excluded ? "orange" : "folder", <path {...line} d="M1.8 3.5h4l1.5 1.8h6.9v7.5H1.8z" strokeLinejoin="round" />);

export const chevron = (open: boolean) => svg("gray", <path {...line} d={open ? "M4 6l4 4 4-4" : "M6 4l4 4-4 4"} />);

/** Title bar icons, drawn in the current text color. */
const glyph = (d: string) => (
  <svg className="icon" viewBox="0 0 16 16" aria-hidden>
    <path {...line} strokeLinejoin="round" d={d} />
  </svg>
);

/** The Brisa mark, in the color of the text around it. */
export const logo = <span className="logo" title="Brisa" aria-hidden dangerouslySetInnerHTML={{ __html: mark }} />;

/** The GitHub mark, in the color of the text around it. */
export const githubMark = (
  <svg className="icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

export const icons = {
  star: glyph("M8 2.5 9.7 6l3.8.5-2.8 2.7.7 3.8L8 11.2 4.6 13l.7-3.8L2.5 6.5 6.3 6z"),
  /** Pinned: the star, filled. */
  starFilled: (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden>
      <path {...line} fill="currentColor" strokeLinejoin="round" d="M8 2.5 9.7 6l3.8.5-2.8 2.7.7 3.8L8 11.2 4.6 13l.7-3.8L2.5 6.5 6.3 6z" />
    </svg>
  ),
  check: glyph("M3.5 8.5l3 3 6-7"),
  panelLeft: glyph("M2.5 3h11v10h-11zM6.5 3v10"),
  panelRight: glyph("M2.5 3h11v10h-11zM9.5 3v10"),
  panelBottom: glyph("M2.5 3h11v10h-11zM2.5 9.5h11"),
  branch: glyph("M5 5.3v5.4M5 2.7a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6ZM5 10.7a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6ZM11 4.2a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6ZM11 6.8c0 2.6-6 1.4-6 3.9"),
  log: glyph("M3 4h10M3 8h10M3 12h6"),
  editor: glyph("M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"),
  keyboard: glyph("M1.8 4h12.4v8H1.8zM4.2 6.5h.01M6.7 6.5h.01M9.3 6.5h.01M11.8 6.5h.01M5 9.5h6"),
  inbox: glyph("M2.5 9.5l1.5-6h8l1.5 6v3.5h-11zM2.5 9.5h3.2l.8 1.5h3l.8-1.5h3.2"),
  /** A project shared between computers. */
  shared: glyph("M4.5 12a3 3 0 0 1-.3-6 4 4 0 0 1 7.6 1A2.6 2.6 0 0 1 11.5 12Z"),
  down: glyph("M5 6.5l3 3 3-3"),
  run: glyph("M5 3.5v9l7-4.5z"),
  /** A window with an arrow out of it: open somewhere new. */
  newWindow: glyph("M8.4 2.6h4v4M12.4 2.6 6.9 8.1M10.4 9.1V12.6H2.4V4.6h3.5"),
  plus: glyph("M8 3v10M3 8h10"),
  puzzle: glyph("M2.6 5.2h3a1.7 1.7 0 1 1 3.2 0h2.4v2.6a1.7 1.7 0 1 1 0 3.2v2.4H2.6v-2.9a1.6 1.6 0 1 0 0-2.6z"),
  folder: glyph("M1.8 3.5h4l1.5 1.8h6.9v7.5H1.8z"),
  issues: glyph("M8 5.5a3 3 0 0 0-3 3v2a3 3 0 0 0 6 0v-2a3 3 0 0 0-3-3ZM6.2 5.8a1.8 1.8 0 0 1 3.6 0M8 8v5M5 9.5H2.5M11 9.5h2.5M5.3 7.2 3.2 5.6M10.7 7.2l2.1-1.6M5.3 11.8l-2.1 1.6M10.7 11.8l2.1 1.6"),
  chat: glyph("M2.5 3.5h11v7.5H7.5L4.8 13.4V11H2.5z"),
  /** A box with a check. */
  todo: glyph("M4.3 2.8h7.4a1.5 1.5 0 0 1 1.5 1.5v7.4a1.5 1.5 0 0 1-1.5 1.5H4.3a1.5 1.5 0 0 1-1.5-1.5V4.3a1.5 1.5 0 0 1 1.5-1.5ZM5.4 8.2l1.9 1.9 3.4-4"),
  tasks: glyph("M3 4.5l1.2 1.2L6.2 3.5M3 10.5l1.2 1.2 2-2.2M8.5 4.5H13M8.5 10.5H13"),
  terminal: glyph("M3 4l4 4-4 4M8.5 12H13"),
  monitor: glyph("M2.5 3.5h11v7h-11zM6 13h4M8 10.5V13"),
  warning: glyph("M8 2.5l6 10.5H2zM8 6.5v3M8 11.2v.01"),
  chart: glyph("M3.5 13V8M8 13V3M12.5 13V6"),
  database: glyph("M3 4.2c0-1 2.2-1.8 5-1.8s5 .8 5 1.8v7.6c0 1-2.2 1.8-5 1.8s-5-.8-5-1.8zM3 4.2C3 5.2 5.2 6 8 6s5-.8 5-1.8M3 8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8"),
  /** A bucket, seen a little from above. */
  server: glyph("M2.5 3h11v4.2h-11zM2.5 8.8h11V13h-11zM5 5.1h.01M5 10.9h.01"),
  bucket: glyph("M2.5 4.4c0-1 2.5-1.8 5.5-1.8s5.5.8 5.5 1.8-2.5 1.8-5.5 1.8-5.5-.8-5.5-1.8ZM2.6 4.7l1.5 7.4c.2.8 1.8 1.4 3.9 1.4s3.7-.6 3.9-1.4l1.5-7.4"),
  list: glyph("M6 4h7.5M6 8h7.5M6 12h7.5M2.7 4h.01M2.7 8h.01M2.7 12h.01"),
  grid: glyph("M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z"),
  table: glyph("M2.5 3.5h11v9h-11zM2.5 6.5h11M6.5 6.5v6"),
  containers: glyph("M2.5 8.5h3v3h-3zM6.5 8.5h3v3h-3zM10.5 8.5h3v3h-3zM6.5 4.5h3v3h-3z"),
  sparkle: glyph("M7 2.5l1.3 3.7L12 7.5l-3.7 1.3L7 12.5 5.7 8.8 2 7.5l3.7-1.3zM12.5 10.5v3M11 12h3"),
  http: glyph("M3 5.5h9l-2-2M13 10.5H4l2 2"),
  /** Only the filtered folder. */
  funnel: glyph("M2.8 3.5h10.4L9.3 8.3v4.2l-2.6-1.3V8.3z"),
  target: glyph("M8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4"),
  search: glyph("M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM10.3 10.3l3.2 3.2"),
  settings: glyph("M12.88 6.93L14.55 7.22L14.55 8.78L12.88 9.07L12.21 10.70L13.18 12.09L12.09 13.18L10.70 12.21L9.07 12.88L8.78 14.55L7.22 14.55L6.93 12.88L5.30 12.21L3.91 13.18L2.82 12.09L3.79 10.70L3.12 9.07L1.45 8.78L1.45 7.22L3.12 6.93L3.79 5.30L2.82 3.91L3.91 2.82L5.30 3.79L6.93 3.12L7.22 1.45L8.78 1.45L9.07 3.12L10.70 3.79L12.09 2.82L13.18 3.91L12.21 5.30ZM10.1 8a2.1 2.1 0 1 0 -4.2 0a2.1 2.1 0 1 0 4.2 0"),
  /** The project's brisa.json: curly braces. */
  config: glyph("M6 3H5a1 1 0 0 0-1 1v2a1 1 0 0 1-1 1 1 1 0 0 1 1 1v2a1 1 0 0 0 1 1h1M10 3h1a1 1 0 0 1 1 1v2a1 1 0 0 0 1 1 1 1 0 0 0-1 1v2a1 1 0 0 1-1 1h-1"),
  /** Reset the card layout. */
  resetLayout: glyph("M2.5 3.5h11v9h-11zM2.5 7h11M7 7v5.5"),
  minimize: glyph("M3.5 8h9"),
  maximize: glyph("M4 4h8v8H4z"),
  expand: glyph("M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3"),
  shrink: glyph("M6 3v3H3M10 3v3h3M6 13v-3H3M10 13v-3h3"),
  close: glyph("M4 4l8 8M12 4l-8 8"),
  reload: glyph("M13 8a5 5 0 1 1-1.5-3.6M13 2.6v2.6h-2.6"),
  code: glyph("M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"),
  eye: glyph("M1.8 8S4 4 8 4s6.2 4 6.2 4S12 12 8 12 1.8 8 1.8 8ZM8 6.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z"),
  eyeOff: glyph("M1.8 8S4 4 8 4s6.2 4 6.2 4S12 12 8 12 1.8 8 1.8 8ZM8 6.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4ZM3 13 13 3"),
};

/** The themes of a Web Preview. */
export const themeIcons = {
  system: glyph("M2.5 3.5h11v7h-11zM6 13h4M8 10.5V13"),
  light: glyph("M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"),
  dark: glyph("M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5Z"),
};

/** The switch that pins the shown view. */
export const pinIcon = glyph("M5.5 2.5h5M6.5 2.5v4L4.5 9.5h7l-2-3v-4M8 9.5v4");

/** A step back and forward in a zip. */
export const undoIcon = glyph("M5.5 3 2.5 6l3 3M2.5 6h7a3.5 3.5 0 0 1 0 7H6");
export const redoIcon = glyph("M10.5 3l3 3-3 3M13.5 6h-7a3.5 3.5 0 0 0 0 7H10");

/** Run actions: again, stop, and a menu for the rest. */
export const rerunIcon = glyph("M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3");
export const stopIcon = glyph("M4.5 4.5h7v7h-7z");
export const moreIcon = glyph("M3.5 8h.01M8 8h.01M12.5 8h.01");

/** What a saved view can show in the title bar, as the groups of its dialog. The keys are saved: never rename one. */
export const viewIconGroups: Record<string, Record<string, ReactNode>> = {
  Layouts: {
    layout: glyph("M2.5 3h11v10h-11zM6.5 3v10M6.5 9h7"),
    single: glyph("M2.5 3h11v10h-11z"),
    columns: glyph("M2.5 3h11v10h-11zM8 3v10"),
    threeColumns: glyph("M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10"),
    rows: glyph("M2.5 3h11v10h-11zM2.5 8h11"),
    grid: glyph("M2.5 3h11v10h-11zM8 3v10M2.5 8h11"),
    leftSidebar: glyph("M2.5 3h11v10h-11zM5.8 3v10"),
    rightSidebar: glyph("M2.5 3h11v10h-11zM10.2 3v10"),
    bottomPanel: glyph("M2.5 3h11v10h-11zM2.5 10h11"),
    twoBelow: glyph("M2.5 3h11v10h-11zM2.5 8h11M8 8v5"),
  },
  Subjects: {
    code: glyph("M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"),
    git: icons.branch,
    terminal: glyph("M3 4.5 6.5 8 3 11.5M8 11.5h5"),
    run: icons.run,
    files: glyph("M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z"),
    search: icons.search,
    eye: icons.eye,
    star: icons.star,
    preview: icons.monitor,
    phone: glyph("M5.5 1.8h5a1 1 0 0 1 1 1v10.4a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1ZM7.3 12h1.4"),
    globe: glyph("M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2ZM2.2 8h11.6M8 2.2c3.2 3.4 3.2 8.2 0 11.6M8 2.2c-3.2 3.4-3.2 8.2 0 11.6"),
    requests: icons.http,
    server: glyph("M2.5 3h11v4.2h-11zM2.5 8.8h11V13h-11zM5 5.1h.01M5 10.9h.01"),
    database: icons.database,
    containers: icons.containers,
    chart: icons.chart,
    tasks: icons.tasks,
    log: icons.log,
    bug: icons.issues,
    warning: icons.warning,
    flask: glyph("M6 2.5h4M6.8 2.5v4L3.3 12a1 1 0 0 0 .9 1.5h7.6a1 1 0 0 0 .9-1.5L9.2 6.5v-4M5 9.8h6"),
    book: glyph("M8 4.3C6.5 3.2 4.5 2.9 2.2 3.1v9.2c2.3-.2 4.3.1 5.8 1.2 1.5-1.1 3.5-1.4 5.8-1.2V3.1C11.5 2.9 9.5 3.2 8 4.3ZM8 4.3v9.2"),
    pencil: glyph("M3 13l.7-3L10.8 2.9l2.3 2.3L6 12.3ZM9.3 4.4l2.3 2.3"),
    palette: glyph("M8 2.3a5.7 5.7 0 1 0 0 11.4c1.2 0 1.6-.8 1.2-1.7-.5-1.1.1-2.1 1.3-2.1h1.6c1 0 1.6-.8 1.6-1.9C13.7 4.8 11.2 2.3 8 2.3ZM5 8.6h.01M6.1 5.6h.01M9.6 5.2h.01"),
    rocket: glyph("M6 9.9C6.4 6 8.7 3 13.2 2.8 13 7.3 10 9.6 6.1 10ZM6.7 7H4L2.6 9.3l3 .3M9 9.3V12l-2.3 1.4-.3-3M4.5 11.5l-1.8 1.8M10 6h.01"),
    bolt: glyph("M9 2 3.5 9H8l-1 5 5.5-7H8z"),
    chat: glyph("M2.5 3.2h11v7.6H7.6L4.8 13.3v-2.5H2.5z"),
    lock: glyph("M3.5 7.3h9v6h-9zM5.3 7.3V5.2a2.7 2.7 0 0 1 5.4 0v2.1"),
    settings: icons.settings,
    home: glyph("M2.3 7.8 8 2.8l5.7 5M4 6.5v6.7h8V6.5M6.7 13.2V9.5h2.6v3.7"),
  },
};

/** Every view icon by its saved name. */
export const viewIcons: Record<string, ReactNode> = Object.assign({}, ...Object.values(viewIconGroups));

/** The button that saves a view. */
export const addViewIcon = glyph("M2.5 3h11v5M2.5 3v10H8M6.5 3v10M11.5 10v5M9 12.5h5");
