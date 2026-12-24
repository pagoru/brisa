import { plugin } from "@brisa/api";
import { TasksCard } from "./TasksCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "tasks", title: "Tasks", icon: "tasks", render: () => <TasksCard /> });
});
