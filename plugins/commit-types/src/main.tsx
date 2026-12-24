import { plugin, Segmented, useValue } from "@brisa/api";

const types = ["feat", "fix", "docs", "refactor", "test", "chore"];

export default plugin((brisa) => {
  const { message } = brisa.plugins.use("changes");

  const Types = () => {
    const text = useValue(message);
    const type = types.find((it) => text.startsWith(`${it}: `));
    const rest = type ? text.slice(type.length + 2) : text;
    return <Segmented value={type} options={types} onChange={(next) => message.set(next === type ? rest : `${next}: ${rest}`)} />;
  };

  // The place above the commit message of the Changes panel.
  brisa.slots.add("changes.message.before", () => <Types />);
});
