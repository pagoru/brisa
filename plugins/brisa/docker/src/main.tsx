import { plugin } from "@brisa/api";
import { DockerCard } from "./DockerCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "docker", title: "Docker", icon: "containers", render: ({ card }) => <DockerCard {...card} /> });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
