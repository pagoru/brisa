/** The commands of the encrypted chat (app/core/src/chat). */
import { invoke } from "../invoke";
import { withVault } from "../vault";

export type Quote = { path: string; from: number; to: number; code: string };
/** Times are in seconds since 1970, except where it says otherwise. */
export type Message = {
  id: string;
  by: string;
  name: string;
  me: boolean;
  at: number;
  text: string;
  quote: Quote | null;
  state: "sending" | "failed" | "sent" | null;
  note: "joined" | "gone" | "days" | "renamed" | "missing" | "changed" | null;
  days: number | null;
  /** When it disappears. */
  until: number | null;
};
export type Member = {
  id: string;
  name: string;
  /** Their GitHub account, confirmed by GitHub. */
  login: string;
  tone: number;
  picture: string;
  computers: string[];
  me: boolean;
  owner: boolean;
  online: boolean;
  seen: number | null;
};
export type Chat = {
  id: string;
  name: string;
  repo: string;
  /** 0 is for good. */
  days: number;
  owner: boolean;
  standing: "joining" | "in" | "out";
  by: string;
  members: Member[];
  messages: Message[];
  invited: string[];
  unread: number;
  /** The account that damaged the repository, or "" when GitHub does not say. */
  damage: string | null;
  problem: string;
  /** Milliseconds, as `used` and `next`. */
  checked: number;
  /** Pushes a minute that GitHub recommends for one repository. */
  limit: number;
  /** When each push of the last minute stops counting. */
  used: number[];
  /** When a message written now goes out. */
  next: number;
};
export type Profile = { name: string; tone: number; picture: string; computer: string; online: boolean; at: number };
export type Invitation = { id: number; repo: string; chat: string; by: string };
export type View = {
  login: string;
  profile: Profile | null;
  chats: Chat[];
  invitations: Invitation[];
  /** An invitation was accepted and its chat has not come yet. */
  joining: boolean;
  /** The chats of this account on its other computers: `found` until asked for, `asked` until one answers, `apart` when this one began its own. */
  elsewhere: "found" | "asked" | "refused" | "apart" | null;
  /** What both computers show while this one waits for its chats. */
  digits: string | null;
  /** Another computer of this account wants the chats. `refused` until dismissed. */
  asks: { computer: string; digits: string | null; refused: boolean } | null;
  /** Computers that got the chats from this one. */
  added: string[];
};

export type Action =
  | { do: "send"; chat: string; text: string; quote?: Quote }
  | { do: "retry" | "read" | "leave" | "dismiss"; chat: string }
  | { do: "suits"; repo: string }
  | { do: "create"; name: string; repo?: string; days: number }
  | { do: "invite" | "uninvite"; chat: string; login: string }
  | { do: "remove"; chat: string; id: string }
  | { do: "days"; chat: string; days: number }
  | { do: "answer"; invitation: Invitation; accept: boolean }
  | { do: "profile"; profile: Profile }
  | { do: "fetchMine" | "goApart" | "added" | "giveChats" | "refuseChats" | "refused" }
  | { do: "saveKeys" | "openKeys"; path: string; password: string };

type Failure = { kind: "message"; message: string } | { kind: "vault"; exists: boolean } | { kind: "cancelled" };

/** What to show of a failure. Closing the password popup is none. */
export function why(e: unknown) {
  const failure = e as Failure;
  if (failure?.kind === "message") return failure.message;
  return failure?.kind ? "" : String(e);
}
export const isLocked = (e: unknown) => (e as Failure)?.kind === "vault";

export const chatEnable = (on: boolean) => invoke<void>("chat_enable", { on });
/** Fails with `vault` while Brisa's file for secrets is closed, without asking for its password. */
export const chatView = () => invoke<View>("chat_view");
export const chatLook = () => invoke<void>("chat_look");
export const chatDo = (action: Action) => withVault(() => invoke<string | null>("chat_do", { action }));
export const chatUnlock = () => withVault(chatView);
