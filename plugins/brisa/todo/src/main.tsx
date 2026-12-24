import { plugin } from "@brisa/api";
import { todoMarks } from "./marks";
import { TodoCard } from "./TodoCard";
import { offerTo } from "./offer";

export default plugin((brisa) => {
  brisa.panels.add({ id: "todo", title: "TODO", icon: "todo", render: ({ card }) => <TodoCard {...card} /> });
  // The old side of a comparison only gets the colors.
  brisa.editor.extend(({ path }, { old }) => todoMarks(`${brisa.project.folder}/${path}`, !old), { old: true });
  brisa.plugins.offer(offerTo(brisa.project.folder));
});
