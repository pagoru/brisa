/** File and folder icons in the style of WebStorm's tree. Colors come from tokens.css. */
import type { ReactNode } from "react";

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

const badge = (color: string, label: string) =>
  svg(color, (
    <>
      <rect x="1" y="1" width="14" height="14" rx="3" fill="currentColor" />
      {text(label, 8, 11.5, "#fff")}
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
const ignore = svg("gray", <path {...line} d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM3.8 12.2l8.4-8.4" />);
const image = svg("gray", <path {...line} d="M2 3h12v10H2zM3 12l3.5-4 3 3 2-2 2 2.5" />);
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
  [/\.(png|jpe?g|gif|webp|svg|ico|icns)$/, image],
  [/\.(sh|zsh|bash)$/, shell],
  [/\.rs$/, badge("orange", "RS")],
  [/\.(toml|ya?ml)$/, svg("purple", text("⚙", 13, 12.5))],
];

export const fileIcon = (name: string) => byName.find(([pattern]) => pattern.test(name.toLowerCase()))?.[1] ?? plain;

/** `excluded` marks installed or generated folders. */
export const folderIcon = (excluded: boolean) =>
  svg(excluded ? "orange" : "folder", <path {...line} d="M1.8 3.5h4l1.5 1.8h6.9v7.5H1.8z" strokeLinejoin="round" />);

export const chevron = (open: boolean) => svg("gray", <path {...line} d={open ? "M4 6l4 4 4-4" : "M6 4l4 4-4 4"} />);
