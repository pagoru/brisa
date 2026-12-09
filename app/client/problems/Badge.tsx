import { useProblems } from "./store";

const icon = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

const errorIcon = (
  <svg viewBox="0 0 16 16" aria-hidden>
    <circle cx="8" cy="8" r="6" {...icon} />
    <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" {...icon} />
  </svg>
);

const warningIcon = (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M8 2.2l6.2 11H1.8z" {...icon} />
    <path d="M8 6.6v3M8 11.6v.1" {...icon} />
  </svg>
);

/** Error and warning totals of the project, for the corner of the Project card. Clicking opens the Problems card. */
export function ProblemsBadge({ root, onOpen }: { root: string; onOpen: () => void }) {
  const { counts } = useProblems(root);
  return (
    <button className="problems-badge" title="Show problems" onClick={onOpen}>
      <span className={counts.errors ? "errors" : "none"} title="Errors">{errorIcon}{counts.errors}</span>
      <span className={counts.warnings ? "warnings" : "none"} title="Warnings">{warningIcon}{counts.warnings}</span>
    </button>
  );
}
