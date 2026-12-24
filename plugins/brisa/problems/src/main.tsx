import { plugin } from "@brisa/api";
import { ProblemsCard } from "./ProblemsCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "problems", title: "Problems", icon: "warning", render: () => <ProblemsCard /> });
});
