import { plugin } from "@brisa/api";
import { FilesCard } from "./FilesCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "files", title: "Project", icon: "folder", render: ({ card }) => <FilesCard {...card} /> });
});
