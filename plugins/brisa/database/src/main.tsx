import { plugin } from "@brisa/api";
import { DatabaseCard } from "./DatabaseCard";
import { DatabasesPage } from "./DatabasesPage";
import { krvClose } from "./krv/api";
import { QueryCard } from "./QueryCard";
import { TableCard } from "./TableCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "database", title: "Database", icon: "database", render: ({ card }) => <DatabaseCard {...card} /> });
  brisa.panels.add({ id: "dbtable", title: "Table", icon: "database", render: ({ card }) => <TableCard {...card} /> });
  brisa.panels.add({ id: "dbquery", title: "Query", icon: "database", render: ({ card }) => <QueryCard {...card} /> });
  brisa.slots.add("settings.databases", ({ data }) => <DatabasesPage {...data as Parameters<typeof DatabasesPage>[0]} />);
  brisa.onStop(() => krvClose(brisa.project.folder));
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
