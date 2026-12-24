import { plugin } from "@brisa/api";
import { ChangesCard, LogCard } from "./GitCard";
import { HistoryCard } from "./HistoryCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "changes", title: "Changes", icon: "branch", render: ({ card }) => <ChangesCard {...card} /> });
  brisa.panels.add({ id: "log", title: "Log", icon: "log", render: ({ card }) => <LogCard {...card} /> });
  brisa.panels.add({ id: "history", title: "History", icon: "log", render: ({ card }) => <HistoryCard {...card} /> });
});
