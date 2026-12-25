/** The selected commit: its message, the files it changed and their diffs. */
import { useMemo, useState } from "react";
import * as git from "@brisa/parts/git/api";
import { DiffView } from "@brisa/parts/git/DiffView";
import { FileRow } from "./FileRow";
import { useGitData } from "@brisa/parts/git/repo";
import { SlotOf } from "@brisa/parts/plugins/host/kit";

export function Details({ root, hash, active }: { root: string; hash: string; active: boolean }) {
  const { data: details, error } = useGitData(root, active, () => git.commitDetails(root, hash), [hash]);
  const [path, setPath] = useState("");
  const about = useMemo(() => ({ commit: hash }), [hash]);

  const shown = details?.hash === hash ? details : undefined;
  const file = shown?.files.find((f) => f.path === path) ?? shown?.files[0];
  const diff = useGitData(
    root,
    active && !!file,
    async () => ({ id: `${hash}:${file!.path}`, diff: await git.commitDiff(root, hash, file!.path, file!.old) }),
    [hash, file?.path],
  );

  if (!shown) return <div className="git-details center error">{error}</div>;

  return (
    <div className="git-details">
      <div className="git-files">
        <div className="git-about">
          <strong>{shown.message}</strong>
          <span className="hint">
            {shown.hash.slice(0, 8)} by {shown.author} &lt;{shown.email}&gt;
            {shown.committer !== shown.author && `, committed by ${shown.committer}`}
            , {new Date(shown.time * 1000).toLocaleString()}
            {shown.parents.length > 1 && ". Merge: files compared with the first parent"}
          </span>
          <SlotOf root={root} name="log.details" data={about} />
        </div>
        <div className="tree">
          {shown.files.map((change) => (
            <FileRow
              key={change.path}
              change={change}
              selected={change.path === file?.path}
              onSelect={() => setPath(change.path)}
            />
          ))}
        </div>
      </div>
      {file && (
        <DiffView
          title={file.path}
          diff={diff.data?.id === `${hash}:${file.path}` ? diff.data.diff : undefined}
          text={() => git.textAt(root, hash, file.path)}
        />
      )}
    </div>
  );
}
