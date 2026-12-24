import { plugin } from "@brisa/api";
import { HttpCard } from "./HttpCard";
import { RequestsCard } from "./RequestsCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "requests", title: "HTTP Requests", icon: "http", render: ({ card }) => <RequestsCard {...card} /> });
  brisa.panels.add({ id: "http", title: "HTTP Responses", icon: "http", render: () => <HttpCard /> });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
