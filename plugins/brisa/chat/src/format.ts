/** The words of the chat card that depend on times and people. */
import type { Chat, Member, Message, Quote } from "@brisa/parts/chat/api";

export const DAYS = [1, 3, 7, 30, 0];
export const lasts = (days: number) => (days === 0 ? "Never" : days === 1 ? "1 day" : `${days} days`);

/** Rounded down: "2 days", "14 h", "5 min". */
export function span(seconds: number) {
  if (seconds < 60) return "less than a minute";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h`;
  return lasts(Math.floor(seconds / 86_400));
}

export function ago(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 2 ? "just now" : seconds < 60 ? `${seconds} s ago` : `${span(seconds)} ago`;
}

const date = (at: number) => new Date(at * 1000);
export const time = (at: number) => `${date(at).getHours()}:${String(date(at).getMinutes()).padStart(2, "0")}`;

export function day(at: number, now = Date.now()) {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(new Date(now)) - midnight(date(at))) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", ...(days > 300 && { year: "numeric" }) });
}

/** When someone was last here. */
export const lastHere = (at: number, now = Date.now()) => (day(at, now) === "Today" ? `at ${time(at)}` : `${day(at, now)}, ${time(at)}`);

export function note(m: Message) {
  switch (m.note) {
    case "joined":
      return m.me ? "You joined. You can read from here on." : `${m.name} joined. New key: ${m.name} can read from here on.`;
    case "gone":
      return `${m.name} is not in the chat anymore. New key: ${m.name} cannot read from here on.`;
    case "days":
      return m.days ? `Messages now disappear after ${lasts(m.days)}.` : "New messages no longer disappear.";
    case "renamed":
      return m.me ? `You changed your name to ${m.text}.` : `This person changed their name to ${m.text}.`;
    case "missing":
      return `Messages from ${m.name} are missing here.`;
    default:
      return `A message from ${m.name} was changed on the way, so it is not shown.`;
  }
}

/** How much of GitHub's limit is left, and when more comes back. */
export function limit(chat: Pick<Chat, "limit" | "used" | "next">, waiting: boolean, now = Date.now()) {
  const used = chat.used.filter((free) => free > now).sort((a, b) => a - b);
  const left = Math.max(0, chat.limit - used.length);
  const seconds = (until: number) => Math.max(1, Math.ceil((until - now) / 1000));
  const text = waiting && chat.next > now
    ? `Goes out in ${seconds(chat.next)} s`
    : `${left} of ${chat.limit} sends left${used.length ? `, next in ${seconds(used[0]!)} s` : ""}`;
  // Each one fills again while its minute passes. The one that is free first is at the front.
  const bars = Array.from({ length: chat.limit }, (_, i) => (i < left ? 1 : Math.min(1, Math.max(0, 1 - (used[i - left + Math.max(0, used.length - chat.limit)]! - now) / 60_000))));
  return { left, text, bars };
}

/** Why an account cannot be invited, if so. */
export function refused(login: string, chat: Pick<Chat, "invited" | "members">) {
  if (!login) return "";
  if (!/^[a-z\d](-?[a-z\d])*(_[a-z\d]+)?$/i.test(login) || login.length > 39) return "This is not a GitHub username.";
  const same = (other: string) => other.toLowerCase() === login.toLowerCase();
  return chat.invited.some(same) || chat.members.some((m) => same(m.login)) ? "Already in the chat or invited." : "";
}

/** The place in the project, or nothing for a path that would leave it: it comes from somebody else. */
export function inside(root: string, quote: Quote) {
  const parts = quote.path.split(/[\\/]/);
  return !quote.path || /^([\\/]|[a-z]:)/i.test(quote.path) || parts.includes("..") ? undefined : `${root}/${parts.join("/")}`;
}

export const others = (members: Member[]) => members.filter((m) => !m.me);
