/** The interactive rebase's rows, and what they add up to. */
import type { Action, Planned, Step } from "./api";

export type Row = {
  commit: Planned;
  action: Action;
  /** The message typed for the commit this row starts. */
  message?: string;
};

export type Group = {
  /** Missing when the list starts with a squash or fixup. */
  leader?: Row;
  squashed: number;
  needsMessage: boolean;
  message: string;
};

export const startSteps = (commits: Planned[]): Row[] => commits.map((commit) => ({ commit, action: "pick" }));

/** The commits that come out: each pick or reword with what is squashed into it. */
export function groups(rows: Row[]): Group[] {
  const found: { leader?: Row; followers: Row[] }[] = [];
  for (const row of rows) {
    if (row.action === "pick" || row.action === "reword") found.push({ leader: row, followers: [] });
    else if (row.action !== "drop") {
      if (!found.length) found.push({ followers: [] });
      found[found.length - 1].followers.push(row);
    }
  }
  return found.map(({ leader, followers }) => {
    const squashes = followers.filter((r) => r.action === "squash");
    const needsMessage = !!leader && (leader.action === "reword" || squashes.length > 0);
    const combined = [leader, ...squashes].map((r) => r?.commit.message).filter(Boolean).join("\n\n");
    return { leader, squashed: followers.length, needsMessage, message: leader?.message ?? combined };
  });
}

export function toSteps(rows: Row[]): Step[] {
  const messages = new Map(
    groups(rows).filter((g) => g.needsMessage).map((g) => [g.leader!.commit.hash, g.message]),
  );
  return rows.map(({ commit, action }) => ({ hash: commit.hash, action, message: messages.get(commit.hash) ?? null }));
}
