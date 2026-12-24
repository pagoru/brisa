import { plugin } from "@brisa/api";
import { DevtoolsCard } from "./DevtoolsCard";
import { PreviewCard } from "./PreviewCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "preview", title: "Preview", icon: "monitor", render: ({ card }) => <PreviewCard {...card} /> });
  brisa.panels.add({ id: "devtools", title: "Devtools", icon: "monitor", render: ({ card }) => <DevtoolsCard {...card} /> });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
