/** The marks of a global view in Settings > Views: a globe, a cloud that shows the state of its sync, or a spinner while it syncs. */
import type { SVGProps } from "react";

const line = { fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const cloud = "M4.5 12.5a3 3 0 0 1-.4-5.97A4 4 0 0 1 11.8 6.3a3.1 3.1 0 0 1-.3 6.2z";

export type SyncMark = "unsynced" | "ok" | "syncing" | "offline" | "conflict";

export function Mark({ kind, ...rest }: { kind: SyncMark } & SVGProps<SVGSVGElement>) {
  if (kind === "syncing") return <span className="spinner" aria-hidden />;
  return (
    <svg className={`mark ${kind}`} viewBox="0 0 16 16" aria-hidden {...rest}>
      {kind === "unsynced" ? (
        <>
          <circle {...line} cx="8" cy="8" r="5.5" />
          <path {...line} d="M2.5 8h11M8 2.5c-2.2 2.4-2.2 8.6 0 11M8 2.5c2.2 2.4 2.2 8.6 0 11" />
        </>
      ) : (
        <>
          <path {...line} d={cloud} />
          {kind === "offline" && <path {...line} d="M2.5 2.5l11 11" />}
          {kind === "conflict" && (
            <>
              <path {...line} d="M8 6.3v2.6" />
              <circle cx="8" cy="10.6" r=".8" fill="currentColor" />
            </>
          )}
        </>
      )}
    </svg>
  );
}
