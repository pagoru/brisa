import { plugin } from "@brisa/api";
import { ChatCard } from "./ChatCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "chat", title: "Chat", icon: "chat", render: ({ card }) => <ChatCard {...card} /> });
});
