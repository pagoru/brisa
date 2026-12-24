import { plugin } from "@brisa/api";
import { IssuesCard } from "./IssuesCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "issues", title: "Issues", icon: "issues", render: ({ card }) => <IssuesCard {...card} /> });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
