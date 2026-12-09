import { useProblems } from "./store";

/** Error and warning totals of the project, for the corner of an editor. Clicking opens the Problems card. */
export function ProblemsBadge({ root, onOpen }: { root: string; onOpen: () => void }) {
  const { counts } = useProblems(root);
  return (
    <button className="problems-badge" title="Show problems" onClick={onOpen}>
      <span className={counts.errors ? "errors" : "none"}>{counts.errors}</span>
      <span className={counts.warnings ? "warnings" : "none"}>{counts.warnings}</span>
    </button>
  );
}
