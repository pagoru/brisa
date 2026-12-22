/** The shared project list: open it here, clone it here, or take it off the list. */
import { ask } from "../dialog";
import { shortPath } from "../project";
import { sorted } from "../settings/order";
import { unshare, useShared, type SharedProject } from "./shared";

export const OPEN_PROJECT = "brisa:open-project";
export const CLONE_PROJECT = "brisa:clone-project";

const open = (path: string) => window.dispatchEvent(new CustomEvent(OPEN_PROJECT, { detail: path }));
const clone = (project: SharedProject) => window.dispatchEvent(new CustomEvent(CLONE_PROJECT, { detail: project }));

async function remove(project: SharedProject) {
  const sure = await ask(
    `${project.name} leaves the list on all your computers. Its folders and its repository stay as they are.`,
    { title: "Remove from shared projects?", okLabel: "Remove" },
  );
  if (sure) await unshare(project.key);
}

/** `onlyMissing` is for the welcome screen: what this computer does not have yet. */
export function SharedProjects({ onlyMissing = false }: { onlyMissing?: boolean }) {
  const shared = useShared();
  const projects = onlyMissing ? shared.filter((p) => !p.path) : sorted(shared, (p) => p.name);
  if (projects.length === 0) return null;
  return (
    <div className="history" data-tauri-drag-region="false">
      {onlyMissing && <div className="hint">On your other computers</div>}
      {projects.map((project) => (
        <div key={project.key} className="row">
          <strong>{project.name}</strong>
          <span className="hint">{project.path ? shortPath(project.path) : project.key.replace("github.com/", "")}</span>
          {project.path
            ? <button onClick={() => open(project.path!)}>Open</button>
            : <button onClick={() => clone(project)}>Clone here…</button>}
          {!onlyMissing && <button title="Remove from shared projects" onClick={() => void remove(project)}>×</button>}
        </div>
      ))}
    </div>
  );
}
