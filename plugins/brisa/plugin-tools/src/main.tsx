import { plugin } from "@brisa/api";
import { ApiCard } from "./ApiCard";
import { ToolsCard } from "./ToolsCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "plugin-tools", title: "Plugin Tools", icon: "puzzle", render: ({ card }) => <ToolsCard {...card} /> });
  brisa.panels.add({ id: "plugin-api", title: "Plugin API", icon: "puzzle", render: ({ card }) => <ApiCard {...card} /> });
});
