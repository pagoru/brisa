import { plugin, Slot } from "@brisa/api";
import { EditorCard } from "./EditorCard";

export default plugin((brisa) => {
  brisa.panels.add({ id: "editor", title: "Editor", icon: "editor", render: ({ card }) => <EditorCard {...card} /> });
  brisa.panels.add({ id: "empty", title: "Editor", icon: "editor", render: () => <div className="center">Pick a file in the Project card<Slot name="editor.empty" /></div> });
});
