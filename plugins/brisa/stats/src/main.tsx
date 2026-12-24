import { plugin } from "@brisa/api";
import { StatsCard } from "./StatsCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "stats", title: "Statistics", icon: "chart", render: ({ card }) => <StatsCard {...card} /> });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
