import { plugin } from "@brisa/api";
import { TerminalCard } from "./TerminalCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "terminal", title: "Terminal", icon: "terminal", render: ({ card }) => <TerminalCard {...card} /> });
});
