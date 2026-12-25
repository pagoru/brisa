/** The commits that changed one file, and what each did to it. */
import type { IDockviewPanelProps } from "dockview-react";
import { useEffect, useState } from "react";
import { useProject } from "@brisa/parts/project";
import * as git from "@brisa/parts/git/api";
import { DiffView } from "@brisa/parts/git/DiffView";
import { useGitData } from "@brisa/parts/git/repo";
import { GitOff } from "@brisa/parts/trust/GitOff";
import { useTrust } from "@brisa/parts/trust/trust";
import "@brisa/parts/git/git.css";

const LIMIT = 500;

export function HistoryCard({ api, params }: IDockviewPanelProps<{ file: string }>) {
  const { root } = useProject();
  const [visible, setVisible] = useState(api.isVisible);
  useEffect(() => {
    const listener = api.onDidVisibilityChange((e) => setVisible(e.isVisible));
    return () => listener.dispose();
  }, [api]);

  const { data: revisions, error } = useGitData(root, visible, () => git.fileLog(params.file, LIMIT), [params.file]);
  const { question } = useTrust(root);
  const [selected, setSelected] = useState("");
  const shown = revisions?.find((r) => r.hash === selected) ?? revisions?.[0];
  const diff = useGitData(
    root,
    visible && !!shown,
    async () => ({ id: shown!.hash, diff: await git.commitDiff(root, shown!.hash, shown!.path, shown!.old) }),
    [shown?.hash],
  );

  if (question) return <GitOff root={root} />;
  if (!revisions) return <div className="center error">{error}</div>;
  if (!shown) return <div className="center">No commit has this file yet</div>;

  return (
    <div className="git file-history">
      <div className="tree">
        {revisions.map((revision) => (
          <div
            key={revision.hash}
            className={revision.hash === shown.hash ? "revision selected" : "revision"}
            onClick={() => setSelected(revision.hash)}
          >
            <span className="subject" title={revision.subject}>{revision.subject}</span>
            <span className="hint">
              {revision.hash.slice(0, 8)} · {revision.author} · {new Date(revision.time * 1000).toLocaleString()}
              {revision.old && ` · renamed from ${revision.old}`}
            </span>
          </div>
        ))}
      </div>
      <DiffView title={shown.path} diff={diff.data?.id === shown.hash ? diff.data.diff : undefined} text={() => git.textAt(root, shown.hash, shown.path)} />
    </div>
  );
}
