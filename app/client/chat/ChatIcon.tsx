import { icons } from "../icons";
import { useChat } from "./store";
import "./chat.css";

/** The rail's button, with a dot while something is unread or somebody invites. */
export function ChatIcon() {
  const { view } = useChat();
  const news = view?.chats.some((c) => c.unread) || !!view?.invitations.length;
  return <>{icons.chat}{news && <span className="chat-dot" role="img" aria-label="New messages" />}</>;
}
