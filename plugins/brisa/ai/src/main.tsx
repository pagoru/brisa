import { plugin } from "@brisa/api";
import { keepModelLoaded } from "@brisa/parts/ai/keep";
import { AiCard } from "./AiCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "ai", title: "AI Completion", icon: "sparkle", render: ({ card }) => <AiCard {...card} /> });
  brisa.onStop(keepModelLoaded());
});
