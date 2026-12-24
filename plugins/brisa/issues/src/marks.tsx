/** Small drawings of the Issues card. */
import type { ReactNode } from "react";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const mark = (name: string, children: ReactNode) => <svg className={`icon issue-mark ${name}`} viewBox="0 0 16 16" aria-hidden>{children}</svg>;

const types: Record<string, ReactNode> = {
  bug: mark("bug", <path {...line} d="M8 5.5a3 3 0 0 0-3 3v2a3 3 0 0 0 6 0v-2a3 3 0 0 0-3-3ZM6.2 5.8a1.8 1.8 0 0 1 3.6 0M8 8v5M5 9.5H2.5M11 9.5h2.5M5.3 7.2 3.2 5.6M10.7 7.2l2.1-1.6M5.3 11.8l-2.1 1.6M10.7 11.8l2.1 1.6" />),
  feature: mark("feature", <path {...line} d="M6.3 11.3V10A4 4 0 1 1 9.7 10v1.3zM6.6 13.6h2.8" />),
};
export const typeMark = (type: string) => types[type] ?? mark("", <circle {...line} cx="8" cy="8" r="4" />);

const ring = <circle {...line} cx="8" cy="8" r="5.2" />;
const statuses: Record<string, ReactNode> = {
  open: mark("open", ring),
  "in-progress": mark("in-progress", <>{ring}<path d="M8 4.8a3.2 3.2 0 0 1 0 6.4z" fill="currentColor" /></>),
  done: mark("done", <>{ring}<path {...line} d="M5.7 8.2 7.4 9.8l3-3.4" /></>),
  waiting: mark("waiting", <>{ring}<path {...line} d="M8 5v3.2l2 1.3" /></>),
};
export const statusMark = (status: string) => statuses[status] ?? mark("", <>{ring}<path {...line} d="M5.8 8h4.4" /></>);
