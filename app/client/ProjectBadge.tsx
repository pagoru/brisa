/** The project's badge: its first character on its hash color. In the title bar and on each project card. */
export function ProjectBadge({ name, shared }: { name: string; shared?: boolean }) {
  const first = Array.from(name.trim().replace(/^[^\p{L}\p{N}]+/u, ""))[0] ?? "?";
  return (
    <span className={shared ? "project-badge shared" : "project-badge"} title={shared ? "Shared between your computers" : undefined}>
      {first.toUpperCase()}
    </span>
  );
}
