import { plugin } from "@brisa/api";
import { UsageCard } from "./UsageCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "usage", title: "System Usage", icon: "chart", render: ({ card }) => <UsageCard {...card} /> });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
