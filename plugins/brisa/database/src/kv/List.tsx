/** The calls and the entries of the Deno KV database that shows, in the list of the Database card. */
import { useEffect, useState } from "react";
import { icons } from "@brisa/parts/icons";
import { QueryRow, Row, type Menu, type SchemasProps } from "../DatabaseCard";
import { fail, useKrv } from "../krv/use";
import { refreshQueries, useDatabases } from "../store";
import { callsIn, kvTree, type KvNode } from "./api";

type Props = { root: string; id: string; filter: string; /** The one that shows. */ prefix: string; onMenu: Menu; onNode: (n: KvNode) => void; onAdd: (n: KvNode) => void } & Pick<SchemasProps, "onOpen" | "onRename" | "onDelete">;

export function KvList({ root, id, filter, prefix, onMenu, onNode, onAdd, ...actions }: Props) {
  const { queries } = useDatabases(root);
  const folder = callsIn(root);
  useEffect(() => void refreshQueries(folder).catch(fail), [folder]);
  const wanted = filter.trim().toLowerCase();
  return (
    <>
      {(queries[folder] ?? []).filter((q) => q.name.toLowerCase().includes(wanted)).map((q) => <QueryRow key={q.name} q={{ connection: folder, ...q }} what="call" depth={1} onMenu={onMenu} {...actions} />)}
      <Nodes id={id} at="[]" depth={1} filter={wanted} prefix={prefix} onMenu={onMenu} onNode={onNode} onAdd={onAdd} />
    </>
  );
}

/** By the parts of their keys. */
function Nodes({ id, at, depth, filter, prefix, onMenu, onNode, onAdd }: { at: string; depth: number } & Pick<Props, "id" | "filter" | "prefix" | "onMenu" | "onNode" | "onAdd">) {
  const { value } = useKrv(id, () => kvTree(id, at));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const press = (n: KvNode) => {
    // Pressed again, it closes. A press on another one only shows it.
    if (n.deeper) setOpen((now) => { const next = new Set(now); if (!next.delete(n.prefix) || prefix !== n.prefix) next.add(n.prefix); return next; });
    onNode(n);
  };
  return (
    <>
      {value?.nodes.filter((n) => n.name.toLowerCase().includes(filter)).map((n) => (
        <div key={n.prefix}>
          <Row
            depth={depth}
            open={n.deeper ? open.has(n.prefix) : undefined}
            on={n.prefix === prefix}
            title={n.prefix}
            onClick={() => press(n)}
            onMenu={(e) =>
              onMenu(e, [
                { label: "Show Entries", run: () => onNode(n) },
                { label: "New Entry Here", run: () => onAdd(n) },
                { label: "Copy Prefix", run: () => void navigator.clipboard.writeText(n.prefix) },
              ])}
          >
            {n.entry && n.count === 1 ? icons.code : icons.folder}
            <span className="kv-node">{n.name}</span>
            {(n.count > 1 || !n.entry) && <span className="hint">{n.count}</span>}
          </Row>
          {n.deeper && open.has(n.prefix) && <Nodes id={id} at={n.prefix} depth={depth + 1} filter="" prefix={prefix} onMenu={onMenu} onNode={onNode} onAdd={onAdd} />}
        </div>
      ))}
      {!!(value?.more || value?.cut) && <div className="db-note" style={{ paddingLeft: 26 + depth * 16 }}>{value.more ? `${value.more}${value.cut ? "+" : ""} more` : "Too many to count all of them"}</div>}
    </>
  );
}
