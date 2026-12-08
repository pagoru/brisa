import type { Jobs } from "./jobs";

const name = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** The project button's tooltip: its own jobs first, then those of the other open projects. */
export function runningTooltip(title: string, root: string, open: string[], jobs: Jobs) {
  const here = jobs.get(root) ?? [];
  const others = open
    .filter((p) => p !== root)
    .flatMap((p) => (jobs.get(p) ?? []).map((command) => `${name(p)}: ${command}`));
  return [
    title,
    ...(here.length ? ["", "Running:", ...here] : []),
    ...(others.length ? ["", "Running in other projects:", ...others] : []),
  ].join("\n");
}
