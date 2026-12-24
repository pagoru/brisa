/** Connects to the server of a database before anything asks it. One on this computer connects by itself, and any other when someone says so. */
import { useEffect, type ReactNode } from "react";
import { useProject } from "@brisa/parts/project";
import { Connect } from "../Connect";
import { refresh, useDatabases } from "../store";
import type { MyDatabase } from "./api";

type Props = { database: MyDatabase; /** To the list, where there is no room for both. */ onBack?: () => void; children: ReactNode };

export function Gate({ database: d, onBack, children }: Props) {
  const { root } = useProject();
  const { connections, open, lost } = useDatabases(root);
  const connection = connections?.find((c) => c.id === d.connection);
  // It was added a moment ago.
  useEffect(() => { if (connections && !connection) void refresh(root); }, [connection]);
  if (open.has(d.connection)) return children;
  if (!connection) return <div className="kp"><div className="db-note">Reading the connections…</div></div>;
  return (
    <div className="kp">
      {onBack && <div className="db-bar"><button className="kd-history" onClick={onBack}>Databases</button></div>}
      <div className="my-connect">
        <h3>{d.name}</h3>
        <p className="hint">{connection.user}@{connection.host}:{connection.port}{connection.ssh && `, through ${connection.ssh.host}`}</p>
        <Connect key={d.connection} root={root} connection={connection} lost={lost[d.connection]} auto={d.env === "local"} />
      </div>
    </div>
  );
}
