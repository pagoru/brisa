import { plugin } from "@brisa/api";
import { AiCard } from "./AiCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "ai", title: "AI Completion", icon: "sparkle", render: ({ card }) => <AiCard {...card} /> });
});
